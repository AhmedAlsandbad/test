-- Initial schema for the product intelligence platform.
-- Idempotent: safe to re-run.

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'marketer',
  password_hash TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  last_active_at TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_idx ON users (email);
CREATE INDEX IF NOT EXISTS users_role_idx ON users (role);

CREATE TABLE IF NOT EXISTS categories (
  id SERIAL PRIMARY KEY,
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL,
  parent_id INTEGER REFERENCES categories(id)
);
CREATE INDEX IF NOT EXISTS categories_parent_idx ON categories (parent_id);

CREATE TABLE IF NOT EXISTS products (
  id SERIAL PRIMARY KEY,
  sku TEXT NOT NULL,
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL,
  brand TEXT,
  category_id INTEGER NOT NULL REFERENCES categories(id),
  image_url TEXT,
  base_price NUMERIC(10,2) NOT NULL,
  recommended_selling_price NUMERIC(10,2) NOT NULL,
  tags TEXT[],
  active BOOLEAN NOT NULL DEFAULT TRUE,
  listed_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS products_sku_idx ON products (sku);
CREATE INDEX IF NOT EXISTS products_category_idx ON products (category_id);
CREATE INDEX IF NOT EXISTS products_listed_at_idx ON products (listed_at);

-- Search index covering both languages plus SKU, brand and tags.
-- 'simple' is used rather than 'arabic' because the Arabic dictionary is not
-- guaranteed present in every Postgres build; 'simple' still gives correct
-- prefix and token matching for both scripts.
CREATE INDEX IF NOT EXISTS products_search_idx ON products
USING GIN (
  to_tsvector('simple',
    coalesce(name_ar,'') || ' ' ||
    coalesce(name_en,'') || ' ' ||
    coalesce(sku,'') || ' ' ||
    coalesce(brand,'')
  )
);
-- Tags are matched as an array (&&, @>) rather than folded into the tsvector,
-- since array_to_string is only STABLE and cannot appear in an index.
CREATE INDEX IF NOT EXISTS products_tags_idx ON products USING GIN (tags);
-- Trigram index for substring matching (partial words, Arabic infixes).
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS products_name_trgm_idx ON products
USING GIN (name_ar gin_trgm_ops, name_en gin_trgm_ops);

CREATE TABLE IF NOT EXISTS inventory (
  product_id INTEGER PRIMARY KEY REFERENCES products(id),
  available INTEGER NOT NULL DEFAULT 0,
  reserved INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS inventory_available_idx ON inventory (available);

CREATE TABLE IF NOT EXISTS marketer_products (
  id SERIAL PRIMARY KEY,
  marketer_id INTEGER NOT NULL REFERENCES users(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  selling_price NUMERIC(10,2) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS marketer_products_uniq ON marketer_products (marketer_id, product_id);
CREATE INDEX IF NOT EXISTS marketer_products_product_idx ON marketer_products (product_id);
CREATE INDEX IF NOT EXISTS marketer_products_marketer_idx ON marketer_products (marketer_id);

CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id),
  marketer_id INTEGER NOT NULL REFERENCES users(id),
  quantity INTEGER NOT NULL DEFAULT 1,
  selling_price NUMERIC(10,2) NOT NULL,
  base_price NUMERIC(10,2) NOT NULL,
  raw_status TEXT,
  carrier TEXT,
  status TEXT NOT NULL,
  city TEXT NOT NULL,
  region TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL,
  delivered_at TIMESTAMP
);
CREATE INDEX IF NOT EXISTS orders_product_created_idx ON orders (product_id, created_at, status);
CREATE INDEX IF NOT EXISTS orders_marketer_created_idx ON orders (marketer_id, created_at);
CREATE INDEX IF NOT EXISTS orders_status_idx ON orders (status);
CREATE INDEX IF NOT EXISTS orders_region_idx ON orders (region, product_id);
CREATE INDEX IF NOT EXISTS orders_created_at_idx ON orders (created_at);

CREATE TABLE IF NOT EXISTS product_metric_snapshots (
  id SERIAL PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id),
  period_days INTEGER NOT NULL,
  snapshot_date DATE NOT NULL,

  orders INTEGER NOT NULL DEFAULT 0,
  confirmed INTEGER NOT NULL DEFAULT 0,
  delivered INTEGER NOT NULL DEFAULT 0,
  cancelled INTEGER NOT NULL DEFAULT 0,
  returned INTEGER NOT NULL DEFAULT 0,
  failed_delivery INTEGER NOT NULL DEFAULT 0,

  prev_orders INTEGER NOT NULL DEFAULT 0,
  prev_confirmed INTEGER NOT NULL DEFAULT 0,
  prev_delivered INTEGER NOT NULL DEFAULT 0,

  delivery_rate NUMERIC(6,4),
  cancellation_rate NUMERIC(6,4),
  return_rate NUMERIC(6,4),
  confirmation_rate NUMERIC(6,4),

  growth NUMERIC(8,4),
  trend TEXT NOT NULL DEFAULT 'unknown',

  available_stock INTEGER NOT NULL DEFAULT 0,
  days_of_cover NUMERIC(8,2),
  stock_status TEXT NOT NULL DEFAULT 'healthy',

  margin_rate NUMERIC(6,4),
  margin_per_unit NUMERIC(10,2),

  active_marketers INTEGER NOT NULL DEFAULT 0,
  new_marketers INTEGER NOT NULL DEFAULT 0,
  competition TEXT NOT NULL DEFAULT 'unknown',

  product_score NUMERIC(5,2),
  opportunity_score NUMERIC(5,2),
  score_band TEXT NOT NULL DEFAULT 'not_enough_data',
  confidence TEXT NOT NULL DEFAULT 'insufficient',
  scorable BOOLEAN NOT NULL DEFAULT FALSE,
  factors JSONB,

  computed_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS pms_product_period_date_uniq
  ON product_metric_snapshots (product_id, period_days, snapshot_date);
CREATE INDEX IF NOT EXISTS pms_opportunity_idx
  ON product_metric_snapshots (snapshot_date, period_days, opportunity_score DESC);
CREATE INDEX IF NOT EXISTS pms_product_score_idx
  ON product_metric_snapshots (snapshot_date, period_days, product_score DESC);
CREATE INDEX IF NOT EXISTS pms_growth_idx
  ON product_metric_snapshots (snapshot_date, period_days, growth DESC);
CREATE INDEX IF NOT EXISTS pms_orders_idx
  ON product_metric_snapshots (snapshot_date, period_days, orders DESC);

CREATE TABLE IF NOT EXISTS delivery_metric_snapshots (
  id SERIAL PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id),
  period_days INTEGER NOT NULL,
  snapshot_date DATE NOT NULL,
  region TEXT NOT NULL,
  city TEXT,
  orders INTEGER NOT NULL DEFAULT 0,
  delivered INTEGER NOT NULL DEFAULT 0,
  delivery_rate NUMERIC(6,4),
  scorable BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE UNIQUE INDEX IF NOT EXISTS dms_uniq
  ON delivery_metric_snapshots (product_id, period_days, snapshot_date, region);
CREATE INDEX IF NOT EXISTS dms_product_idx
  ON delivery_metric_snapshots (product_id, snapshot_date);

CREATE TABLE IF NOT EXISTS product_daily_stats (
  product_id INTEGER NOT NULL REFERENCES products(id),
  day DATE NOT NULL,
  orders INTEGER NOT NULL DEFAULT 0,
  delivered INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (product_id, day)
);
CREATE INDEX IF NOT EXISTS pds_day_idx ON product_daily_stats (day);

CREATE TABLE IF NOT EXISTS product_watchlists (
  id SERIAL PRIMARY KEY,
  marketer_id INTEGER NOT NULL REFERENCES users(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  snapshot_at_save JSONB
);
CREATE UNIQUE INDEX IF NOT EXISTS watchlist_uniq ON product_watchlists (marketer_id, product_id);
CREATE INDEX IF NOT EXISTS watchlist_marketer_idx ON product_watchlists (marketer_id);

CREATE TABLE IF NOT EXISTS creatives (
  id SERIAL PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id),
  type TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT 'generic',
  format TEXT,
  url TEXT,
  text_content TEXT,
  downloads INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS creatives_product_idx ON creatives (product_id, type);

CREATE TABLE IF NOT EXISTS analytics_config (
  id SERIAL PRIMARY KEY,
  config JSONB NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_by INTEGER REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  expires_at TIMESTAMP NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);
