const router = require('express').Router();
const { pool, transaction } = require('../data/supabase');
const { positive, scope, fail, audit } = require('../middleware/auth');
router.get('/', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT o.*,json_build_object('name',s.name) stores,
 (SELECT json_agg(to_jsonb(i)||jsonb_build_object('products',jsonb_build_object('name',p.name)))
 FROM order_items i JOIN products p ON p.id=i.product_id WHERE i.order_id=o.id) order_items
 FROM orders o JOIN stores s ON s.id=o.store_id WHERE ($1::int IS NULL OR o.store_id=$1)
 AND ($2::int IS NULL OR o.created_by=$2) ORDER BY o.created_at DESC LIMIT 50`,
    [scope(req, req.query.store_id), req.user.role === 'staff' ? req.user.id : null],
  );
  res.json(rows);
});
router.post('/', async (req, res) => {
  const store = scope(req, req.body?.store_id);
  const items = req.body?.items;
  const order = await transaction(async (client) => {
    const { lines, total, deductions } = await require('./stock').sale(client, store, items);
    const {
      rows: [created],
    } = await client.query(
      'INSERT INTO orders(store_id,created_by,total_amount) VALUES ($1,$2,$3) RETURNING *',
      [store, req.user.id, total],
    );
    for (const line of lines) {
      await client.query(
        'INSERT INTO order_items(order_id,product_id,quantity,unit_price,allocation) VALUES ($1,$2,$3,$4,$5)',
        [created.id, line.id, line.qty, line.price, line],
      );
    }
    for (const [id, qty] of deductions)
      await require('./stock').move(client, store, id, -qty, req.user.id, 'sale', created.id);
    await audit(client, req.user.id, 'order:' + created.id);
    return { ...created, total_amount: total };
  });
  res.status(201).json(order);
});
module.exports = router;
