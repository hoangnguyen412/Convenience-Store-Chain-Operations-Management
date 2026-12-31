ALTER TABLE users ADD COLUMN phone text, ADD COLUMN avatar text, ADD COLUMN must_change boolean NOT NULL DEFAULT false;
ALTER TABLE sessions ADD COLUMN started_at timestamptz NOT NULL DEFAULT now();
CREATE TABLE brands(id serial PRIMARY KEY,name text UNIQUE NOT NULL CHECK(btrim(name)<>''));
ALTER TABLE products ADD COLUMN barcode text UNIQUE, ADD COLUMN brand_id int REFERENCES brands,
 ADD COLUMN description text, ADD COLUMN unit text NOT NULL DEFAULT 'piece',
 ADD COLUMN active boolean NOT NULL DEFAULT true, ADD COLUMN photo text,
 ADD COLUMN base_id int REFERENCES products, ADD COLUMN factor int NOT NULL DEFAULT 1,
 ADD CHECK ((base_id IS NULL AND factor=1) OR (base_id IS NOT NULL AND base_id<>id AND factor>1));
CREATE TABLE price_history(id serial PRIMARY KEY,product_id int REFERENCES products, before_price int,after_price int,modified_by int REFERENCES users,changed_at timestamptz DEFAULT now());
ALTER TABLE audit_logs ADD COLUMN store_id int REFERENCES stores, ADD COLUMN details jsonb;
CREATE TABLE media(id uuid PRIMARY KEY,content bytea NOT NULL CHECK(octet_length(content)<=1048576));
CREATE INDEX audit_store_time ON audit_logs(store_id,created_at DESC);
CREATE FUNCTION log_price() RETURNS trigger LANGUAGE plpgsql SET search_path=retail AS $$
BEGIN
 IF OLD.price<>NEW.price THEN
 INSERT INTO price_history(product_id,before_price,after_price,modified_by)
 VALUES(NEW.id,OLD.price,NEW.price,nullif(current_setting('retail.actor',true),'')::int);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER product_price AFTER UPDATE ON products FOR EACH ROW EXECUTE FUNCTION log_price();
