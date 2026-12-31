const { get, post, managers, fail, positive, amount, txt } = require('./work');
const { lock, move } = require('./stock');
get('/purchasing', managers, async ({ rows, store }) => {
  const params = [store()];
  return {
    suppliers: await rows('SELECT * FROM suppliers ORDER BY name'),
    offers: await rows(
      'SELECT o.*,s.name supplier,p.name product FROM offers o JOIN suppliers s ON s.id=o.supplier_id JOIN products p ON p.id=o.product_id ORDER BY s.name',
    ),
    purchases: await rows(
      'SELECT a.*,s.name supplier,t.name branch FROM purchases a JOIN suppliers s ON s.id=a.supplier_id JOIN stores t ON t.id=a.store_id WHERE $1::int IS NULL OR a.store_id=$1 ORDER BY a.id DESC',
      params,
    ),
    lines: await rows(
      'SELECT l.*,p.name product,a.state FROM purchase_lines l JOIN purchases a ON a.id=l.purchase_id JOIN products p ON p.id=l.product_id WHERE $1::int IS NULL OR a.store_id=$1 ORDER BY l.id DESC',
      params,
    ),
    receipts: await rows(
      'SELECT r.*,l.purchase_id,p.name product,t.name branch,s.name supplier,o.code,o.expiry::text FROM receipts r JOIN lots o ON o.id=r.lot_id JOIN products p ON p.id=o.product_id JOIN purchase_lines l ON l.id=r.line_id JOIN purchases a ON a.id=l.purchase_id JOIN suppliers s ON s.id=a.supplier_id JOIN stores t ON t.id=a.store_id WHERE $1::int IS NULL OR a.store_id=$1 ORDER BY r.id DESC LIMIT 300',
      params,
    ),
  };
});
post('/suppliers', 'admin', async ({ b, one, log }) => {
  const params = [
    txt(b.name),
    txt(b.contact),
    b.address,
    b.tax_code || null,
    amount(b.lead_days),
    b.active !== false,
  ];
  const supplier = await one(
    b.id
      ? 'UPDATE suppliers SET name=$1,contact=$2,address=$3,tax_code=$4,lead_days=$5,active=$6 WHERE id=$7 RETURNING id'
      : 'INSERT INTO suppliers(name,contact,address,tax_code,lead_days,active) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',
    b.id ? [...params, b.id] : params,
  );
  await log('supplier.saved', supplier);
  return supplier;
});
post('/offers', 'admin', async ({ b, one, log }) => {
  const offer = await one(
    'INSERT INTO offers(supplier_id,product_id,cost) VALUES($1,$2,$3) ON CONFLICT(supplier_id,product_id) DO UPDATE SET cost=excluded.cost RETURNING *',
    [positive(b.supplier_id), positive(b.product_id), positive(b.cost)],
  );
  await log('offer.saved', offer);
  return offer;
});
post('/purchasing', managers, async ({ b, one, branch, u, log, c, rows }) => {
  const action = b.action || 'draft';
  const order = b.id
    ? await one('SELECT * FROM purchases WHERE id=$1 FOR UPDATE', [positive(b.id)])
    : await one(
        'INSERT INTO purchases(store_id,supplier_id,created_by) SELECT $1,id,$3 FROM suppliers WHERE id=$2 AND active RETURNING *',
        [branch(b.store_id), positive(b.supplier_id), u.id],
      );
  const s = branch(order.store_id),
    id = order.id;
  if (action === 'draft' && !b.id) {
    await log('purchase.created', { id }, s);
    return order;
  }
  if (action === 'add' && order.state === 'draft') {
    const line = await one(
      'INSERT INTO purchase_lines(purchase_id,product_id,quantity,unit_cost,discount) SELECT $1,o.product_id,$2,o.cost,$3 FROM offers o JOIN products p ON p.id=o.product_id WHERE o.id=$4 AND o.supplier_id=$5 AND p.base_id IS NULL RETURNING *',
      [id, positive(b.quantity), amount(b.discount ?? 0), positive(b.offer_id), order.supplier_id],
    );
    await log('purchase.item', line, s);
    return line;
  }
  let state;
  if (action === 'receive' && ['ordered', 'partial'].includes(order.state)) {
    const line = await one('SELECT * FROM purchase_lines WHERE id=$1 AND purchase_id=$2 FOR UPDATE', [
      positive(b.line_id),
      id,
    ]);
    const n = amount(b.accepted),
      bad = amount(b.damaged ?? 0),
      p = line.product_id;
    if ((!n && !bad) || line.received + n + bad > line.quantity)
      fail(400, 'Check accepted and damaged quantities');
    const product = await one('SELECT cost FROM products WHERE id=$1 AND base_id IS NULL FOR UPDATE', [p]);
    await lock(c, s, p);
    const lot = await one(
      'INSERT INTO lots(store_id,product_id,remaining,code,made,expiry) SELECT $1,$2,$3,$4,$5,$6 WHERE $6::date>=current_date AND $5::date<=current_date RETURNING id',
      [s, p, n, txt(b.code), b.made, b.expiry],
    );
    await rows(
      'INSERT INTO receipts(line_id,lot_id,received_by,accepted,damaged,notes) VALUES($1,$2,$3,$4,$5,$6)',
      [line.id, lot.id, u.id, n, bad, b.notes],
    );
    if (n) {
      const { qty } = await one('SELECT sum(current_stock)::int qty FROM inventory WHERE product_id=$1', [
        p,
      ]);
      const cost = Math.round(
        (qty * product.cost + n * line.unit_cost * (1 - line.discount / 100)) / (qty + n),
      );
      await rows('UPDATE products SET cost=$1 WHERE id=$2', [cost, p]);
      await move(c, s, p, n, u.id, 'receipt');
      await rows('UPDATE purchase_lines SET received=received+$1 WHERE id=$2', [n, line.id]);
    }
    state = (await rows('SELECT id FROM purchase_lines WHERE purchase_id=$1 AND received<quantity', [id]))
      .length
      ? 'partial'
      : 'completed';
  } else {
    const transitions = { draft: ['pending'], pending: ['approved', 'rejected'], approved: ['ordered'] };
    if (!transitions[order.state]?.includes(action)) fail(409, 'Invalid purchase status');
    if (order.state === 'pending' && u.role !== 'admin') fail(403, 'Admin approval required');
    await one('SELECT id FROM purchase_lines WHERE purchase_id=$1 LIMIT 1', [id]);
    state = action;
  }
  await rows('UPDATE purchases SET state=$1 WHERE id=$2', [state, id]);
  await log('purchase.' + state, { id, from: order.state }, s);
  return { id, state };
});
