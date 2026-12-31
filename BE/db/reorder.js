// One default per SKU, shared by all stores. Run only during initial data generation.
// Estimate demand at the busiest branch over the last 28 calendar days in the sample.
async function setInitialThresholds(client, skus) {
  await client.query(
    `WITH window_end AS (
       SELECT max(created_at)::date AS day,
              least(28, max(created_at)::date - min(created_at)::date + 1) AS days
       FROM orders WHERE status='completed'
     ), units AS (
       SELECT i.product_id, o.store_id, sum(i.quantity)::numeric / w.days AS per_day
       FROM orders o JOIN order_items i ON i.order_id=o.id CROSS JOIN window_end w
       WHERE o.status='completed' AND o.created_at >= w.day-(w.days-1)
       GROUP BY i.product_id,o.store_id,w.days
     ), demand AS (
       SELECT product_id, max(per_day) peak FROM units GROUP BY product_id
     ), policy AS (
       SELECT p.id, coalesce(d.peak,0) peak,
         CASE WHEN p.image_cell>=40 THEN 1
              WHEN p.image_cell BETWEEN 35 AND 39 THEN 7
              WHEN p.image_cell BETWEEN 10 AND 14 OR p.image_cell IN (30,31) THEN 2
              ELSE 4 END AS coverage,
         CASE WHEN p.name LIKE '%×%' OR p.image_cell>=35 THEN 1
              WHEN p.image_cell<10 THEN 3 ELSE 2 END AS reserve
       FROM products p LEFT JOIN demand d ON d.product_id=p.id
       WHERE p.sku=ANY($1::text[]) AND p.image_cell IS NOT NULL
     )
     UPDATE products p SET stock_threshold=ceil(r.peak*r.coverage)::int+r.reserve
     FROM policy r WHERE r.id=p.id`,
    [skus],
  );
}
module.exports = setInitialThresholds;
