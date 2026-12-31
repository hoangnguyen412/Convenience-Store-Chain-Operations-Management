const { get, post, all, managers, positive, txt, fail } = require('./work');
const { restore, move } = require('./stock');
const { points } = require('./billing');
get('/orders', all, async ({ q, rows, u, store }) => {
  const params = [store(q.store_id), u.role === 'staff' ? u.id : null];
  return {
    orders: await rows(
      `SELECT o.id,o.token,o.created_at,o.status,o.payment,o.method,o.notes,o.total_amount,o.refunded,o.discount,s.name branch,a.full_name cashier,
 (SELECT json_agg(json_build_object('id',i.id,'name',coalesce(i.allocation->>'name',p.name),'quantity',i.quantity,'returned',i.returned,'price',i.unit_price)) FROM order_items i JOIN products p ON p.id=i.product_id WHERE i.order_id=o.id) items
 FROM orders o JOIN stores s ON s.id=o.store_id JOIN users a ON a.id=o.created_by WHERE ($1::int IS NULL OR o.store_id=$1) AND ($2::int IS NULL OR o.created_by=$2)
 AND ($3::int IS NULL OR o.id=$3) AND ($4::date IS NULL OR o.created_at>=$4) AND ($5::date IS NULL OR o.created_at<$5::date+1)
 AND ($6::text IS NULL OR payment=$6) AND ($7::text IS NULL OR a.full_name ILIKE '%'||$7||'%')
 ORDER BY o.id DESC LIMIT 50 OFFSET $8`,
      [
        ...params,
        q.id || null,
        q.from || null,
        q.to || null,
        q.payment || null,
        q.cashier || null,
        (positive(q.page || 1) - 1) * 50,
      ],
    ),
    requests: await rows(
      'SELECT r.* FROM returns r JOIN orders o ON o.id=r.order_id WHERE ($1::int IS NULL OR o.store_id=$1) AND ($2::int IS NULL OR o.created_by=$2) ORDER BY r.id DESC LIMIT 100',
      params,
    ),
  };
});
post('/returns', all, async ({ b, one, u, branch, log }) => {
  const o = await one(
    "SELECT * FROM orders WHERE id=$1 AND status='completed' AND refunded<total_amount FOR UPDATE",
    [positive(b.order_id)],
  );
  branch(o.store_id);
  if (u.role === 'staff' && o.created_by !== u.id) fail(403, 'Outside assigned orders');
  const cancel = b.kind === 'cancel';
  if (!cancel && o.payment !== 'paid') fail(409, 'Only paid orders can be returned');
  if (cancel && +o.refunded) fail(409, 'Use a return for remaining items');
  if (b.item_id)
    await one('SELECT id FROM order_items WHERE order_id=$1 AND id=$2 AND quantity-returned>=$3', [
      o.id,
      positive(b.item_id),
      positive(b.quantity),
    ]);
  const result = await one(
    'INSERT INTO returns(order_id,item_id,quantity,kind,reason,resell,created_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id',
    [
      o.id,
      cancel ? null : b.item_id || null,
      cancel || !b.item_id ? null : positive(b.quantity),
      cancel ? 'cancel' : 'return',
      txt(b.reason),
      cancel || b.resell === true,
      u.id,
    ],
  );
  await log('return.requested', result, o.store_id);
  return result;
});
post('/returns/review', managers, async ({ b, c, one, rows, u, branch, log }) => {
  const r = await one("SELECT * FROM returns WHERE id=$1 AND state='pending' FOR UPDATE", [positive(b.id)]);
  const o = await one("SELECT * FROM orders WHERE id=$1 AND status='completed' FOR UPDATE", [r.order_id]);
  const s = branch(o.store_id);
  const approve = b.action === 'approve';
  let refund = 0,
    shift = null;
  if (approve) {
    if (
      o.method === 'vnpay' &&
      o.payment === 'pending' &&
      Date.now() - new Date(o.created_at).getTime() < 900000
    )
      fail(409, 'Payment window still open');
    if (o.method !== 'cash' && o.payment === 'paid' && !b.reference)
      fail(400, 'Confirm the external reversal and enter its reference');
    const lines = await rows(
      'SELECT * FROM order_items WHERE order_id=$1 AND ($2::int IS NULL OR id=$2) AND returned<quantity ORDER BY product_id FOR UPDATE',
      [o.id, r.item_id],
    );
    if (!lines.length) fail(409, 'Already returned');
    for (const l of lines) {
      const n = r.quantity ?? l.quantity - l.returned;
      if (n + l.returned > l.quantity) fail(409, 'Return exceeds sold quantity');
      const share = (k) =>
        Number((BigInt(l.net ?? l.quantity * l.unit_price) * BigInt(k)) / BigInt(l.quantity));
      refund += share(n + l.returned) - share(l.returned);
      if (r.resell) {
        const a = l.allocation || { base: l.product_id, factor: 1, parts: [{ qty: l.quantity }] };
        const product = await one('SELECT base_id,factor FROM products WHERE id=$1', [a.base]);
        const multiplier = product.base_id ? product.factor : 1;
        const base = product.base_id || a.base,
          units = n * a.factor * multiplier;
        await restore(
          c,
          s,
          base,
          product.base_id ? [{ qty: units }] : a.parts,
          units,
          product.base_id ? 0 : l.returned * a.factor,
        );
        await move(c, s, base, units, u.id);
      }
      await rows('UPDATE order_items SET returned=returned+$1 WHERE id=$2', [n, l.id]);
    }
    const paid = o.payment === 'paid',
      remaining = +o.total_amount - o.refunded;
    if (refund > remaining) fail(409, 'Refund exceeds payment');
    if (paid)
      await points(
        c,
        o,
        Math.floor((remaining - refund) / 10000) - Math.floor(remaining / 10000),
        'refund',
      );
    const returnedPoints = (amount) =>
      Number((BigInt(o.redeemed) * BigInt(amount)) / BigInt(o.total_amount));
    await points(
      c,
      o,
      returnedPoints(+o.refunded + refund) - returnedPoints(+o.refunded),
      'reverse redemption',
    );
    if (o.method === 'cash')
      shift = (
        await rows(
          'SELECT id FROM shifts WHERE user_id=$1 AND store_id=$2 AND opened_at IS NOT NULL AND closed_at IS NULL FOR UPDATE',
          [u.id, s],
        )
      )[0]?.id;
    if (!paid) refund = 0;
    await rows(
      "UPDATE orders SET refunded=refunded+$1,status=CASE WHEN $2 THEN 'cancelled' ELSE status END,payment=CASE WHEN NOT $3 THEN 'void' WHEN refunded+$1=total_amount THEN 'refunded' ELSE payment END WHERE id=$4",
      [refund, r.kind === 'cancel', paid, o.id],
    );
  }
  const result = await one(
    'UPDATE returns SET state=$1,amount=$2,approved_by=$3,processed_at=now(),shift_id=$4 WHERE id=$5 RETURNING id,state,amount',
    [approve ? 'approved' : 'rejected', refund, u.id, shift, r.id],
  );
  await log('return.' + result.state, { ...result, order: o.id, reference: b.reference }, s);
  return result;
});
