const router = require('express').Router();
const { pool } = require('../data/supabase');
const { scope, allow } = require('../middleware/auth');
const { sales } = require('./sales');
router.get('/stores', async (req, res) => {
  const { rows } = await pool.query(
    'SELECT id,name FROM stores WHERE is_active AND ($1::int IS NULL OR id=$1) ORDER BY id',
    [scope(req, req.query.store_id)],
  );
  res.json({ stores: rows });
});
router.get('/dashboard', allow('admin', 'manager'), async (req, res) => {
  const store = scope(req, req.query.store_id);
  const {
    rows: [counts],
  } = await pool.query(
    `SELECT
 (SELECT count(*)::int FROM stores WHERE is_active AND ($1::int IS NULL OR id=$1)) AS "totalStores",
 (SELECT count(*)::int FROM products) AS "totalProducts",
 (SELECT count(*)::int FROM stock_levels i JOIN products p ON p.id=i.product_id JOIN stores s ON s.id=i.store_id
 WHERE s.is_active AND p.active AND p.base_id IS NULL AND i.available<=i.threshold AND ($1::int IS NULL OR i.store_id=$1)) AS "lowStockCount"`,
    [store],
  );
  const weekly_sales = await sales('daily', store);
  res.json({ ...counts, weekly_sales, today_orders_count: weekly_sales.at(-1).order_count });
});
router.get('/me', (req, res) => res.json({ user: req.user }));
module.exports = router;
