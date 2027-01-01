const router = require('express').Router();
const { pool, transaction } = require('../data/supabase');
const { positive, scope, fail, audit } = require('../middleware/auth');
router.get('/', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT o.id,o.store_id,o.created_at,o.status,o.payment,o.total_amount-o.refunded AS total_amount,json_build_object('name',s.name) stores,
 (SELECT json_agg(to_jsonb(i)||jsonb_build_object('products',jsonb_build_object('name',p.name)))
 FROM order_items i JOIN products p ON p.id=i.product_id WHERE i.order_id=o.id) order_items
 FROM orders o JOIN stores s ON s.id=o.store_id WHERE o.status='completed' AND o.payment='paid' AND o.refunded<o.total_amount AND ($1::int IS NULL OR o.store_id=$1)
 AND ($2::int IS NULL OR o.created_by=$2) ORDER BY o.created_at DESC LIMIT 50`,
    [scope(req, req.query.store_id), req.user.role === 'staff' ? req.user.id : null],
  );
  res.json(rows);
});
const { quote, paymentUrl, points } = require('./billing');
const { createHash } = require('node:crypto');
const { amount, txt } = require('./work');
router.post(['/', '/quote'], async (req, res) => {
  const b = req.body || {},
    store = scope(req, b.store_id),
    user = req.user.id,
    preview = req.path === '/quote';
  const method = b.method || 'cash';
  if (!['cash', 'transfer', 'vnpay'].includes(method)) fail(400, 'Unknown payment method');
  const hash = createHash('sha256').update(JSON.stringify(b)).digest('hex');
  const result = await transaction(async (c) => {
    if (!preview) await c.query("SELECT set_config('retail.actor',$1,true)", [String(user)]);
    if (!preview && b.request_id) {
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [b.request_id]);
      const {
        rows: [previous],
      } = await c.query('SELECT * FROM orders WHERE created_by=$1 AND request_id=$2', [user, b.request_id]);
      if (previous) {
        if (previous.payload_hash !== hash) fail(409, 'Use a new checkout reference');
        return previous;
      }
    }
    if (preview) await c.query('SAVEPOINT preview');
    const { lines, total, deductions } = await require('./stock').sale(c, store, b.items);
    const { discount, due, customer, promotion, redeemed } = await quote(c, b, store, lines, total);
    if (preview) {
      await c.query('ROLLBACK TO SAVEPOINT preview');
      return { discount, due, total };
    }
    if (b.expected != null && Number(b.expected) !== due)
      fail(409, 'Price changed. Review the total again.');
    const cash = method === 'cash' ? amount(b.cash == null || b.cash === '' ? due : b.cash) : null;
    if (method === 'cash' && cash < due) fail(400, 'Not enough cash');
    const ref = method === 'transfer' ? txt(b.reference) : null;
    const {
      rows: [shift],
    } = await c.query(
      'SELECT id FROM shifts WHERE user_id=$1 AND store_id=$2 AND opened_at IS NOT NULL AND closed_at IS NULL FOR UPDATE',
      [user, store],
    );
    const {
      rows: [o],
    } = await c.query(
      `INSERT INTO orders(store_id,created_by,total_amount,discount,customer_id,promotion_id,redeemed,method,payment,tendered,notes,shift_id,request_id,payload_hash,payment_ref,paid_at)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,CASE WHEN $9='paid' THEN now() END) RETURNING *`,
      [
        store,
        user,
        due,
        discount,
        customer,
        promotion,
        redeemed,
        method,
        method === 'vnpay' ? 'pending' : 'paid',
        cash,
        b.notes || null,
        shift?.id,
        b.request_id,
        hash,
        ref,
      ],
    );
    if (method === 'vnpay') paymentUrl(o, req.ip);
    for (const l of lines)
      await c.query(
        'INSERT INTO order_items(order_id,product_id,quantity,unit_price,allocation,net) VALUES($1,$2,$3,$4,$5,$6)',
        [o.id, l.id, l.qty, l.price, l, l.net],
      );
    for (const [id, qty] of deductions)
      await require('./stock').move(c, store, id, -qty, user, 'sale', o.id);
    await points(c, o, -redeemed, 'redeem');
    if (o.payment === 'paid') await points(c, o, Math.floor(due / 10000), 'sale');
    await audit(c, user, 'order:' + o.id);
    return o;
  });
  if (!preview) {
    result.total_amount = Number(result.total_amount);
    if (method === 'vnpay' && result.payment === 'pending') result.url = paymentUrl(result, req.ip);
  }
  res.status(preview ? 200 : 201).json(result);
});
module.exports = router;
