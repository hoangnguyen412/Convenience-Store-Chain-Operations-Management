-- Migration 001. All objects live in the private retail schema.
CREATE TABLE roles (
  name text PRIMARY KEY CHECK (name IN ('admin','manager','staff'))
);
INSERT INTO roles VALUES ('admin'),('manager'),('staff');

CREATE TABLE stores (
  id serial PRIMARY KEY,
  name text NOT NULL UNIQUE CHECK (btrim(name) <> ''),
  address text NOT NULL,
  manager text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id serial PRIMARY KEY,
  email text NOT NULL UNIQUE CHECK (email = lower(email)),
  password_hash text NOT NULL,
  full_name text NOT NULL,
  role text NOT NULL REFERENCES roles,
  store_id int REFERENCES stores,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((role = 'admin') = (store_id IS NULL))
);

CREATE TABLE employees (
  id serial PRIMARY KEY,
  user_id int UNIQUE REFERENCES users,
  store_id int NOT NULL REFERENCES stores,
  full_name text NOT NULL CHECK (btrim(full_name) <> ''),
  email text NOT NULL UNIQUE,
  role text NOT NULL CHECK (role IN ('manager','staff','cashier')),
  shift text NOT NULL CHECK (shift IN ('morning','afternoon','evening','night')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX employees_store ON employees(store_id);

CREATE TABLE categories (id serial PRIMARY KEY, name text UNIQUE NOT NULL);
CREATE TABLE products (
  id serial PRIMARY KEY,
  sku text UNIQUE NOT NULL CHECK (btrim(sku) <> ''),
  name text NOT NULL CHECK (btrim(name) <> ''),
  category_id int NOT NULL REFERENCES categories,
  cost int NOT NULL DEFAULT 0 CHECK (cost >= 0),
  price int NOT NULL CHECK (price > 0),
  stock_threshold int NOT NULL DEFAULT 10 CHECK (stock_threshold >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE inventory (
  store_id int REFERENCES stores,
  product_id int REFERENCES products,
  current_stock int NOT NULL DEFAULT 0 CHECK (current_stock >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (store_id,product_id)
);

CREATE TABLE orders (
  id serial PRIMARY KEY,
  store_id int NOT NULL REFERENCES stores,
  created_by int NOT NULL REFERENCES users,
  total_amount bigint NOT NULL CHECK (total_amount > 0),
  status text NOT NULL DEFAULT 'completed' CHECK (status IN ('completed','cancelled')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX orders_store_date ON orders(store_id,created_at DESC);
CREATE INDEX orders_date ON orders(created_at DESC);

CREATE TABLE order_items (
  id serial PRIMARY KEY,
  order_id int NOT NULL REFERENCES orders,
  product_id int NOT NULL REFERENCES products,
  quantity int NOT NULL CHECK (quantity > 0),
  unit_price int NOT NULL CHECK (unit_price > 0),
  UNIQUE (order_id,product_id)
);

CREATE TABLE stock_movements (
  id serial PRIMARY KEY,
  store_id int NOT NULL,
  product_id int NOT NULL,
  order_id int REFERENCES orders,
  created_by int NOT NULL REFERENCES users,
  kind text NOT NULL CHECK (kind IN ('opening','receipt','sale','adjustment')),
  quantity int NOT NULL CHECK (quantity <> 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (store_id,product_id) REFERENCES inventory,
  CHECK ((kind = 'sale') = (order_id IS NOT NULL)),
  CHECK (kind = 'adjustment' OR (kind = 'sale') = (quantity < 0)),
  UNIQUE(order_id,product_id)
);
CREATE INDEX movements_history ON stock_movements(store_id,product_id,created_at);

CREATE TABLE audit_logs (
  id bigserial PRIMARY KEY,
  user_id int REFERENCES users,
  action text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sessions (
  id uuid PRIMARY KEY,
  user_id int NOT NULL REFERENCES users,
  refresh_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);
CREATE TABLE seed_runs (name text PRIMARY KEY, created_at timestamptz DEFAULT now());
