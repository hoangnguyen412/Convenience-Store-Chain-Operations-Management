CREATE TABLE suppliers(id serial PRIMARY KEY,name text UNIQUE NOT NULL,contact text NOT NULL,address text,tax_code text UNIQUE,lead_days int CHECK(lead_days>=0),active boolean NOT NULL DEFAULT true);
CREATE TABLE offers(id serial PRIMARY KEY,supplier_id int REFERENCES suppliers NOT NULL,product_id int REFERENCES products NOT NULL,cost int NOT NULL CHECK(cost>0),UNIQUE(supplier_id,product_id));
CREATE TABLE purchases(id serial PRIMARY KEY,store_id int REFERENCES stores NOT NULL,supplier_id int REFERENCES suppliers NOT NULL,created_by int REFERENCES users NOT NULL,state text DEFAULT 'draft',created_at timestamptz DEFAULT now());
CREATE TABLE purchase_lines(id serial PRIMARY KEY,purchase_id int REFERENCES purchases NOT NULL,product_id int REFERENCES products NOT NULL,quantity int NOT NULL CHECK(quantity>0),received int NOT NULL DEFAULT 0 CHECK(received>=0 AND received<=quantity),unit_cost int NOT NULL CHECK(unit_cost>0),discount int NOT NULL CHECK(discount BETWEEN 0 AND 99),UNIQUE(purchase_id,product_id));
CREATE TABLE lots(id serial PRIMARY KEY,store_id int NOT NULL,product_id int NOT NULL,code text NOT NULL,made date,expiry date,remaining int NOT NULL CHECK(remaining>=0),FOREIGN KEY(store_id,product_id) REFERENCES inventory,CHECK(expiry>=made));
CREATE INDEX lot_fefo ON lots(store_id,product_id,expiry) WHERE remaining>0;
CREATE TABLE receipts(id serial PRIMARY KEY,line_id int REFERENCES purchase_lines,lot_id int REFERENCES lots,received_by int REFERENCES users,accepted int NOT NULL,damaged int NOT NULL,notes text,created_at timestamptz DEFAULT now());
CREATE TABLE transfers(id serial PRIMARY KEY,store_id int REFERENCES stores,destination int REFERENCES stores,product_id int REFERENCES products,quantity int NOT NULL CHECK(quantity>0),received int,reason text,lots jsonb,state text DEFAULT 'requested',created_by int REFERENCES users,created_at timestamptz DEFAULT now(),CHECK(store_id<>destination));
CREATE TABLE counts(id serial PRIMARY KEY,store_id int REFERENCES stores,product_id int REFERENCES products,expected int,actual int CHECK(actual>=0),reason text,state text DEFAULT 'open',created_by int REFERENCES users,created_at timestamptz DEFAULT now());
CREATE TABLE policies(store_id int,product_id int,minimum int CHECK(minimum>=0),maximum int CHECK(maximum>minimum),safety int CHECK(safety>=0),lead_days int CHECK(lead_days>=0),PRIMARY KEY(store_id,product_id),FOREIGN KEY(store_id,product_id) REFERENCES inventory);
ALTER TABLE order_items ADD COLUMN allocation jsonb;
CREATE VIEW stock_levels AS
WITH expired AS (SELECT store_id,product_id,sum(remaining) qty FROM lots WHERE remaining>0 AND expiry<current_date GROUP BY store_id,product_id),
 demand AS (SELECT store_id,product_id,-sum(quantity)/28.0 daily FROM stock_movements WHERE kind='sale' AND created_at>=current_date-28 GROUP BY store_id,product_id)
SELECT i.store_id,i.product_id,i.current_stock,
 (i.current_stock-coalesce(e.qty,0))::int available,
 coalesce(r.minimum,p.stock_threshold) minimum, r.maximum,r.safety,r.lead_days,
 CASE WHEN r.minimum IS NULL THEN p.stock_threshold ELSE least(r.maximum,greatest(r.minimum,ceil(coalesce(d.daily,0)*r.lead_days)+r.safety))::int END threshold
FROM inventory i JOIN products p ON p.id=i.product_id LEFT JOIN policies r USING(store_id,product_id) LEFT JOIN expired e USING(store_id,product_id) LEFT JOIN demand d USING(store_id,product_id);
