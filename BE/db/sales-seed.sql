-- Stable ordinals avoid assumptions about sequence values on a retried seed.
CREATE TEMP TABLE catalog ON COMMIT DROP AS
SELECT id, price, row_number() OVER (ORDER BY sku)-1 AS idx FROM products;
CREATE TEMP TABLE baskets ON COMMIT DROP AS
WITH branches AS (
  SELECT id,store_id,row_number() OVER (ORDER BY email)::int AS traffic
  FROM users WHERE role='manager'
)
SELECT nextval(pg_get_serial_sequence('orders','id'))::int AS id,
  b.store_id,b.id AS seller,
  (d.day + time '07:00' + ((n*23+b.traffic*7)%840)*interval '1 minute') AS sold_at,
  (d.day-date '2020-01-01')*41+n*29+b.traffic*13 AS pattern
FROM branches b CROSS JOIN sample_days d
CROSS JOIN LATERAL generate_series(1,16+b.traffic*3+
  CASE WHEN extract(isodow FROM d.day)>5 THEN 9 ELSE 0 END) n;

-- Three distinct lines, with a smaller group of popular products.
CREATE TEMP TABLE lines ON COMMIT DROP AS
WITH sizes AS (SELECT count(*)::int AS total FROM catalog)
SELECT b.id AS order_id,p.id AS product_id,p.price,
  1+abs((b.pattern+j)%3) AS quantity
FROM baskets b CROSS JOIN sizes CROSS JOIN generate_series(0,2) j
JOIN catalog p ON true
WHERE p.idx = CASE WHEN j=0 THEN abs(b.pattern)%(total/5)
  ELSE total/5+(abs(b.pattern)+j*7)%(total-total/5) END;
INSERT INTO orders(id,store_id,created_by,total_amount,created_at)
SELECT b.id,b.store_id,b.seller,sum(l.price*l.quantity),b.sold_at
FROM baskets b JOIN lines l ON l.order_id=b.id GROUP BY b.id,b.store_id,b.seller,b.sold_at;
INSERT INTO order_items(order_id,product_id,unit_price,quantity)
SELECT order_id,product_id,price,quantity FROM lines;

INSERT INTO inventory(store_id,product_id,current_stock)
SELECT s.id,p.id,((p.idx*17 + row_number() OVER (PARTITION BY p.id ORDER BY s.name)*11)%85)
FROM stores s CROSS JOIN catalog p;
INSERT INTO stock_movements(store_id,product_id,quantity,kind,created_by,created_at)
SELECT i.store_id,i.product_id,i.current_stock,'opening',u.id,(SELECT min(day) FROM sample_days)
FROM inventory i JOIN users u ON u.store_id=i.store_id AND u.role='manager'
WHERE current_stock>0;
-- Receive each week's sold units before the first sale of the week.
INSERT INTO stock_movements(store_id,product_id,quantity,kind,created_by,created_at)
SELECT b.store_id,l.product_id,sum(l.quantity),'receipt',b.seller,date_trunc('week',b.sold_at)
FROM baskets b JOIN lines l ON b.id=l.order_id
GROUP BY b.store_id,l.product_id,b.seller,date_trunc('week',b.sold_at);
INSERT INTO stock_movements(store_id,product_id,quantity,kind,created_by,created_at,order_id)
SELECT b.store_id,l.product_id,-l.quantity,'sale',b.seller,b.sold_at,b.id
FROM baskets b JOIN lines l ON b.id=l.order_id;
