-- Stable ordinals avoid assumptions about sequence values on a retried seed.
CREATE TEMP TABLE catalog ON COMMIT DROP AS
SELECT id, price, image_cell, stock_threshold, row_number() OVER (ORDER BY sku)-1 AS idx FROM products;
CREATE TEMP TABLE baskets ON COMMIT DROP AS
WITH branches AS (
  SELECT id,store_id,row_number() OVER (ORDER BY email)::int AS traffic
  FROM users WHERE role='manager'
)
SELECT nextval(pg_get_serial_sequence('orders','id'))::int AS id,
  b.store_id,b.id AS seller,
  (d.day + time '06:00' + slot.minute*interval '1 minute') AS sold_at,
  seed.pattern,slot.minute,
  extract(month FROM d.day) BETWEEN 3 AND 5 AS hot
FROM branches b CROSS JOIN sample_days d
CROSS JOIN LATERAL generate_series(1,20+b.traffic*3+
  (d.day-date '2020-01-01'+b.traffic)%7+
  CASE WHEN extract(isodow FROM d.day)>5 THEN 8 ELSE 0 END) n
CROSS JOIN LATERAL (SELECT abs(hashtext(d.day::text||':'||b.traffic||':'||n)::bigint) pattern) seed
CROSS JOIN LATERAL (SELECT CASE seed.pattern%10
 WHEN 0 THEN 50+seed.pattern/10%130
 WHEN 1 THEN 300+seed.pattern/10%150
 WHEN 2 THEN 690+seed.pattern/10%200
 ELSE seed.pattern/10%960 END AS minute) slot;

-- One to four distinct items. The first pick reflects time of day and weather.
CREATE TEMP TABLE lines ON COMMIT DROP AS
WITH sizes AS (SELECT count(*)::int AS total FROM catalog),
picks AS (
 SELECT b.*,total,CASE
 WHEN total<400 THEN pattern%total
 WHEN hot AND pattern/100%4=0 THEN (pattern/1000%10)*8
 WHEN pattern/100%10<6 AND minute<210 THEN 336+pattern/1000%32
 WHEN pattern/100%10<6 AND minute BETWEEN 300 AND 449 THEN 320+pattern/1000%16
 WHEN pattern/100%10<5 AND minute>=660 THEN 160+pattern/1000%40
 ELSE pattern/1000%400 END AS first_pick
 FROM baskets b CROSS JOIN sizes
)
SELECT b.id AS order_id,p.id AS product_id,p.price,
 CASE WHEN p.idx%2=0 AND (b.pattern+j)%9=0 THEN 2 ELSE 1 END AS quantity
FROM picks b CROSS JOIN LATERAL generate_series(0,
 CASE WHEN b.pattern/10000%10<4 THEN 0 WHEN b.pattern/10000%10<7 THEN 1
 WHEN b.pattern/10000%10<9 THEN 2 ELSE 3 END) j
JOIN catalog p ON p.idx=((b.first_pick/2+j*37)% (b.total/2))*2+
 CASE WHEN (b.pattern/100000+j)%10=0 THEN 1 ELSE 0 END;
INSERT INTO orders(id,store_id,created_by,total_amount,created_at)
SELECT b.id,b.store_id,b.seller,sum(l.price*l.quantity),b.sold_at
FROM baskets b JOIN lines l ON l.order_id=b.id GROUP BY b.id,b.store_id,b.seller,b.sold_at;
INSERT INTO order_items(order_id,product_id,unit_price,quantity)
SELECT order_id,product_id,price,quantity FROM lines;

INSERT INTO inventory(store_id,product_id,current_stock)
SELECT s.id,p.id,CASE WHEN p.idx=0 THEN 36+s.id
 ELSE abs(hashtext(p.id||':'||s.id)::bigint) % (p.stock_threshold*5+8) END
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
