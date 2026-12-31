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
  if (!store || !Array.isArray(items) || !items.length) fail(400, 'Store and items required');
  const quantities = new Map();
  for (const item of items) {
    const id = positive(item?.product_id);
    quantities.set(id, positive((quantities.get(id) || 0) + positive(item.quantity)));
  }
  const order = await transaction(async (client) => {
    const lines = [];
    let total = 0;
    // Acquire inventory locks in product order for concurrent multi-item sales.
    for (const id of [...quantities.keys()].sort((a, b) => a - b)) {
      const qty = quantities.get(id);
      const {
        rows: [row],
      } = await client.query(
        `UPDATE inventory i SET current_stock=i.current_stock-$1,updated_at=now()
     FROM products p,stores s WHERE i.product_id=p.id AND i.store_id=s.id AND s.is_active
     AND p.id=$2 AND s.id=$3 AND i.current_stock>=$1 RETURNING p.price`,
        [qty, id, store],
      );
      if (!row) fail(409, 'Insufficient stock or unavailable item');
      total += qty * row.price;
      lines.push({ id, qty, price: row.price });
    }
    if (!Number.isSafeInteger(total)) fail(400, 'Invalid total');
    const {
      rows: [created],
    } = await client.query(
      'INSERT INTO orders(store_id,created_by,total_amount) VALUES ($1,$2,$3) RETURNING *',
      [store, req.user.id, total],
    );
    for (const line of lines) {
      await client.query(
        'INSERT INTO order_items(order_id,product_id,quantity,unit_price) VALUES ($1,$2,$3,$4)',
        [created.id, line.id, line.qty, line.price],
      );
      await client.query(
        `INSERT INTO stock_movements(store_id,product_id,order_id,created_by,kind,quantity)
       VALUES ($1,$2,$3,$4,'sale',$5)`,
        [store, line.id, created.id, req.user.id, -line.qty],
      );
    }
    await audit(client, req.user.id, 'order:' + created.id);
    return { ...created, total_amount: total };
  });
  res.status(201).json(order);
});
module.exports = router;
