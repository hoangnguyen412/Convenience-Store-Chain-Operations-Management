const { get, post, managers, positive, amount, txt, fail } = require('./work');
const { lock, move, take, restore } = require('./stock');
get('/warehouse', managers, async ({ rows, store, u }) => {
  const params = [store()];
  return {
    destinations: await rows('SELECT id,name FROM stores WHERE is_active'),
    lots: await rows(
      'SELECT l.id,l.code,p.name product,s.name branch,l.remaining,l.made::text,l.expiry::text,l.expiry-current_date days_left FROM lots l JOIN products p ON p.id=l.product_id JOIN stores s ON s.id=l.store_id WHERE l.remaining>0 AND ($1::int IS NULL OR l.store_id=$1) ORDER BY expiry',
      params,
    ),
    transfers: await rows(
      'SELECT t.id,t.store_id,t.destination,t.state,p.name product,s.name source,d.name target,t.quantity,t.received,t.reason,t.created_at FROM transfers t JOIN products p ON p.id=t.product_id JOIN stores s ON s.id=t.store_id JOIN stores d ON d.id=t.destination WHERE $1::int IS NULL OR $1 IN(t.store_id,t.destination) ORDER BY t.id DESC',
      params,
    ),
    counts: await rows(
      'SELECT t.*,p.name product,s.name branch,t.actual-t.expected variance,(t.actual-t.expected)::bigint*p.cost variance_value FROM counts t JOIN products p ON p.id=t.product_id JOIN stores s ON s.id=t.store_id WHERE $1::int IS NULL OR t.store_id=$1 ORDER BY t.id DESC',
      params,
    ),
    levels: await rows(
      'SELECT p.name product,s.name branch,i.available,i.current_stock,' +
        (u.role === 'admin' ? 'i.minimum,i.maximum,i.safety,i.lead_days,i.threshold,' : '') +
        "CASE WHEN i.available<=i.threshold THEN 'Reorder' ELSE 'Excess' END status, greatest(coalesce(i.maximum,i.threshold*2)-i.available,0) suggested FROM stock_levels i JOIN products p ON p.id=i.product_id JOIN stores s ON s.id=i.store_id WHERE p.base_id IS NULL AND p.active AND (i.available<=i.threshold OR i.available>i.maximum) AND ($1::int IS NULL OR i.store_id=$1) ORDER BY available",
      params,
    ),
  };
});
post('/packs', 'admin', async ({ c, one, rows, u, b, log }) => {
  const p = positive(b.id),
    base = positive(b.base_id),
    factor = positive(b.factor);
  if (p === base || factor < 2) fail(400, 'Choose a separate base unit and a factor of at least 2');
  const products = await rows('SELECT * FROM products WHERE id=ANY($1) ORDER BY id FOR UPDATE', [
    [p, base],
  ]);
  if (
    products.length !== 2 ||
    products.some((x) => x.base_id) ||
    (
      await rows(
        'SELECT id FROM products WHERE base_id=$1 UNION ALL SELECT id FROM lots WHERE product_id=$1 UNION ALL SELECT id FROM order_items WHERE product_id=$1 AND allocation IS NOT NULL UNION ALL SELECT id FROM transfers WHERE product_id=$1 UNION ALL SELECT id FROM purchase_lines WHERE product_id=$1',
        [p],
      )
    ).length
  )
    fail(409, 'Pack has dependent records or is already linked');
  for (const row of await rows('SELECT * FROM inventory WHERE product_id=$1 ORDER BY store_id FOR UPDATE', [
    p,
  ])) {
    if (row.current_stock) {
      await lock(c, row.store_id, base);
      await move(c, row.store_id, p, -row.current_stock, u.id);
      await move(c, row.store_id, base, positive(row.current_stock * factor), u.id);
    }
  }
  await one('UPDATE products SET base_id=$2,factor=$3 WHERE id=$1 RETURNING id', [p, base, factor]);
  await log('pack.linked', { p, base, factor });
});
post('/policies', 'admin', async ({ b, branch, rows, log }) => {
  const s = branch(b.store_id);
  await rows(
    'INSERT INTO policies VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(store_id,product_id) DO UPDATE SET minimum=$3,maximum=$4,safety=$5,lead_days=$6',
    [
      s,
      positive(b.product_id),
      amount(b.minimum),
      positive(b.maximum),
      amount(b.safety),
      amount(b.lead_days),
    ],
  );
  await log('policy.updated', { product: b.product_id }, s);
});
post('/waste', managers, async ({ b, branch, one, log, c, u }) => {
  const lot = await one('SELECT * FROM lots WHERE id=$1', [positive(b.id)]);
  const s = branch(lot.store_id),
    qty = positive(b.quantity);
  await lock(c, s, lot.product_id);
  await one('UPDATE lots SET remaining=remaining-$1 WHERE id=$2 AND remaining>=$1 RETURNING id', [
    qty,
    lot.id,
  ]);
  await move(c, s, lot.product_id, -qty, u.id);
  await log('lot.discarded', { lot: lot.id, qty, reason: txt(b.reason) }, s);
});
post('/transfers', managers, async ({ b, branch, one, log, c, u }) => {
  if (!b.id) {
    const s = branch(b.store_id);
    const r = await one(
      'INSERT INTO transfers(store_id,destination,product_id,quantity,created_by) VALUES($1,$2,$3,$4,$5) RETURNING id',
      [s, positive(b.destination), positive(b.product_id), positive(b.quantity), u.id],
    );
    await log('transfer.requested', r, s);
    return r;
  }
  const t = await one('SELECT * FROM transfers WHERE id=$1 FOR UPDATE', [positive(b.id)]);
  const s = branch(b.action === 'receive' ? t.destination : t.store_id),
    p = t.product_id;
  let state,
    parts = t.lots,
    received = null,
    reason = null;
  if (t.state === 'requested' && ['approve', 'reject'].includes(b.action)) {
    if (u.role !== 'admin') fail(403, 'Admin approval required');
    state = b.action === 'approve' ? 'approved' : 'rejected';
  } else if (t.state === 'approved' && b.action === 'ship') {
    parts = await take(c, s, p, t.quantity);
    await move(c, s, p, -t.quantity, u.id);
    state = 'in transit';
  } else if (t.state === 'in transit' && b.action === 'receive') {
    received = amount(b.received);
    if (received > t.quantity) fail(400, 'Quantity exceeds shipment');
    if (received < t.quantity) reason = txt(b.reason);
    await restore(c, s, p, parts, received);
    await move(c, s, p, received, u.id);
    state = 'received';
  } else fail(409, 'Invalid transfer status');
  await log('transfer.' + state, { id: t.id, received, reason }, s);
  return one('UPDATE transfers SET state=$1,lots=$2,received=$3,reason=$4 WHERE id=$5 RETURNING id,state', [
    state,
    JSON.stringify(parts),
    received,
    reason,
    t.id,
  ]);
});
post('/counts', managers, async ({ b, c, branch, one, log, u }) => {
  if (!b.id) {
    const s = branch(b.store_id),
      p = positive(b.product_id);
    const expected = await lock(c, s, p);
    return one(
      'INSERT INTO counts(store_id,product_id,expected,created_by) VALUES($1,$2,$3,$4) RETURNING id',
      [s, p, expected, u.id],
    );
  }
  const t = await one('SELECT * FROM counts WHERE id=$1 FOR UPDATE', [positive(b.id)]);
  const s = branch(t.store_id),
    p = t.product_id;
  if (t.state === 'open')
    return one("UPDATE counts SET state='pending',actual=$1,reason=$2 WHERE id=$3 RETURNING id", [
      amount(b.actual),
      txt(b.reason),
      t.id,
    ]);
  if (t.state !== 'pending' || u.role !== 'admin') fail(403, 'Pending admin review required');
  if (b.action === 'approve') {
    if ((await lock(c, s, p)) !== t.expected) fail(409, 'Stock changed. Reject and recount.');
    const variance = t.actual - t.expected;
    if (variance < 0) await take(c, s, p, -variance);
    await move(c, s, p, variance, u.id);
  }
  const state = b.action === 'approve' ? 'approved' : 'rejected';
  await log('count.' + state, t, s);
  return one('UPDATE counts SET state=$1 WHERE id=$2 RETURNING state', [state, t.id]);
});
