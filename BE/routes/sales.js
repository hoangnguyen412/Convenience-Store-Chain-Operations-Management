const router = require('express').Router();
const { pool } = require('../data/supabase');
const { scope, fail } = require('../middleware/auth');
function periods(period = 'daily') {
  switch (period) {
    case 'daily':
      return 'SELECT current_date-i AS start,current_date-i AS finish FROM generate_series(0,6) i';
    case 'weekly':
      return 'SELECT current_date-i*7-6 AS start,current_date-i*7 AS finish FROM generate_series(0,3) i';
    case 'monthly':
      return `SELECT d::date AS start,(d+interval '1 month - 1 day')::date AS finish
 FROM generate_series(date_trunc('month',now())-interval '2 months',date_trunc('month',now()),interval '1 month') d`;
    default:
      fail(400, 'Invalid period');
  }
}
async function sales(period, store) {
  const { rows } = await pool.query(
    `WITH periods AS (` +
      periods(period) +
      `)
 SELECT to_char(start,'YYYY-MM-DD') AS date,start::text AS start,finish::text AS end,
 coalesce(sum(o.total_amount-o.refunded),0)::float8 revenue,count(o.id)::int order_count FROM periods
 LEFT JOIN orders o ON o.created_at>=start AND o.created_at<finish+1 AND o.status='completed' AND o.payment='paid' AND o.refunded<o.total_amount
 AND ($1::int IS NULL OR o.store_id=$1) GROUP BY start,finish ORDER BY start`,
    [store],
  );
  if (period === 'monthly')
    return rows.map((row) => ({ ...row, date: row.date.slice(0, 7), month: row.date.slice(0, 7) }));
  return rows;
}
router.get('/', async (req, res) =>
  res.json(await sales(req.query.period, scope(req, req.query.store_id))),
);
router.get('/by-branch', async (req, res) => {
  const { rows } = await pool.query(
    `WITH periods AS (` +
      periods(req.query.period) +
      `)
 SELECT s.id store_id,s.name store_name,sum(o.total_amount-o.refunded)::float8 revenue,count(*)::int order_count
 FROM orders o JOIN stores s ON o.store_id=s.id WHERE o.status='completed' AND o.payment='paid' AND o.refunded<o.total_amount
 AND o.created_at>=(SELECT min(start) FROM periods) AND o.created_at<(SELECT max(finish)+1 FROM periods)
 AND ($1::int IS NULL OR s.id=$1) GROUP BY s.id ORDER BY revenue DESC`,
    [scope(req, req.query.store_id)],
  );
  res.json(rows);
});
module.exports = router;
module.exports.sales = sales;
