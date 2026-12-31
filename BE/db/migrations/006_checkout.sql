CREATE TABLE customers(id serial PRIMARY KEY,name text NOT NULL,phone text UNIQUE NOT NULL,created_at timestamptz DEFAULT now());
CREATE TABLE promotions(id serial PRIMARY KEY,code text UNIQUE NOT NULL,kind text NOT NULL CHECK(kind IN('percent','fixed','three_for_two','combo','expiry')),value int NOT NULL CHECK(value>=0),minimum int NOT NULL DEFAULT 0,starts date NOT NULL,ends date NOT NULL,start_hour int CHECK(start_hour BETWEEN 0 AND 23),end_hour int CHECK(end_hour BETWEEN 1 AND 24),store_id int REFERENCES stores,product_id int REFERENCES products,second_id int REFERENCES products,max_uses int,per_customer int,active boolean DEFAULT true,CHECK(ends>=starts AND end_hour>start_hour));
CREATE TABLE shifts(id serial PRIMARY KEY,user_id int NOT NULL REFERENCES users,store_id int REFERENCES stores NOT NULL,register text NOT NULL,planned_start timestamptz,planned_end timestamptz,opened_at timestamptz,closed_at timestamptz,opening int,counted int,expected bigint,notes text,CHECK(planned_end>planned_start));
CREATE UNIQUE INDEX active_shift ON shifts(user_id) WHERE opened_at IS NOT NULL AND closed_at IS NULL;
CREATE UNIQUE INDEX active_register ON shifts(store_id,register) WHERE opened_at IS NOT NULL AND closed_at IS NULL;
CREATE TABLE cash_entries(id serial PRIMARY KEY,shift_id int REFERENCES shifts NOT NULL,amount int NOT NULL CHECK(amount<>0),reason text,created_at timestamptz DEFAULT now());
ALTER TABLE orders ADD COLUMN request_id uuid, ADD COLUMN payload_hash text, ADD COLUMN token uuid DEFAULT gen_random_uuid(), ADD COLUMN discount bigint NOT NULL DEFAULT 0, ADD COLUMN refunded bigint NOT NULL DEFAULT 0, ADD COLUMN customer_id int REFERENCES customers, ADD COLUMN promotion_id int REFERENCES promotions, ADD COLUMN redeemed int NOT NULL DEFAULT 0, ADD COLUMN method text NOT NULL DEFAULT 'cash', ADD COLUMN payment text NOT NULL DEFAULT 'paid', ADD COLUMN tendered bigint, ADD COLUMN notes text, ADD COLUMN shift_id int REFERENCES shifts, ADD COLUMN payment_ref text UNIQUE, ADD COLUMN paid_at timestamptz, ADD CHECK(refunded BETWEEN 0 AND total_amount);
CREATE UNIQUE INDEX order_request ON orders(created_by,request_id);
CREATE UNIQUE INDEX receipt_token ON orders(token);
CREATE INDEX customer_sales ON orders(customer_id);
CREATE INDEX promo_sales ON orders(promotion_id);
ALTER TABLE order_items ADD COLUMN returned int NOT NULL DEFAULT 0 CHECK(returned BETWEEN 0 AND quantity), ADD COLUMN net bigint;
CREATE TABLE returns(id serial PRIMARY KEY,order_id int NOT NULL REFERENCES orders,item_id int REFERENCES order_items,quantity int,kind text NOT NULL CHECK(kind IN('return','cancel')),reason text NOT NULL,resell boolean NOT NULL,state text DEFAULT 'pending',amount bigint,created_by int REFERENCES users,approved_by int REFERENCES users,created_at timestamptz DEFAULT now(),processed_at timestamptz,shift_id int REFERENCES shifts);
CREATE UNIQUE INDEX pending_return ON returns(order_id) WHERE state='pending';
CREATE TABLE point_log(id serial PRIMARY KEY,customer_id int REFERENCES customers,order_id int REFERENCES orders,points int NOT NULL,reason text,created_at timestamptz DEFAULT now(),expires_at timestamptz);
CREATE INDEX points_customer ON point_log(customer_id);
CREATE TABLE holds(id serial PRIMARY KEY,user_id int REFERENCES users,store_id int REFERENCES stores,label text,items jsonb,created_at timestamptz DEFAULT now());
CREATE VIEW members AS SELECT c.*, 'CS-'||lpad(c.id::text,6,'0') member_code,coalesce(a.spend,0) spend,coalesce(a.visits,0) visits,
 CASE WHEN a.spend>=10000000 THEN 'Platinum' WHEN a.spend>=5000000 THEN 'Gold' WHEN a.spend>=2000000 THEN 'Silver' ELSE 'Member' END tier,
 coalesce((SELECT sum(points) FROM point_log l WHERE l.customer_id=c.id AND (expires_at IS NULL OR expires_at>now())),0)::int points
 FROM customers c LEFT JOIN (SELECT customer_id,sum(total_amount-refunded)::bigint spend,count(*) visits FROM orders WHERE status='completed' AND payment='paid' AND total_amount>refunded GROUP BY customer_id) a ON a.customer_id=c.id;
