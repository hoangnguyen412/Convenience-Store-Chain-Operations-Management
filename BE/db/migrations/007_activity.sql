CREATE TABLE notification_reads(user_id int REFERENCES users, alert_key text, read_at timestamptz DEFAULT now(),PRIMARY KEY(user_id,alert_key));
CREATE INDEX movements_sales_recent ON stock_movements(created_at,store_id,product_id) WHERE kind='sale';
CREATE FUNCTION record_change() RETURNS trigger LANGUAGE plpgsql SET search_path=retail AS $$
DECLARE
 actor int:=nullif(current_setting('retail.actor',true),'')::int;
 prev jsonb:=to_jsonb(OLD);
 next_row jsonb:=to_jsonb(NEW);
BEGIN
 IF actor IS NULL OR prev=next_row THEN RETURN NEW; END IF;
 INSERT INTO audit_logs(user_id,action,store_id,details)
 VALUES(actor,TG_TABLE_NAME||'.'||lower(TG_OP),(next_row->>'store_id')::int,
 jsonb_build_object('before',prev-'photo'-'email'-'contact'-'phone','after',next_row-'photo'-'email'-'contact'-'phone'));
 RETURN NEW;
END $$;
DO $$
DECLARE target text;
BEGIN
 FOREACH target IN ARRAY ARRAY['products','inventory','lots','employees','stores','counts','suppliers','purchase_lines','purchases','transfers','shifts','policies','promotions','returns'] LOOP
 EXECUTE format('CREATE TRIGGER track_update AFTER UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION record_change()',target);
 END LOOP;
END $$;
