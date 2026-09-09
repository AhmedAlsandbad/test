-- Price research: recorded competitor prices from Saudi retailers.
-- Idempotent: safe to re-run.
--
-- Nothing here stores a price the platform invented. Every row records where a
-- figure came from and how it was obtained, so a stale or hand-typed number can
-- always be told apart from one a retailer published.

CREATE TABLE IF NOT EXISTS price_observations (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- Optional: an observation can be recorded before it is tied to one of our
  -- products, so research is never blocked on picking a match first.
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,

  retailer TEXT NOT NULL,
  product_url TEXT NOT NULL,
  title TEXT,
  price NUMERIC(10,2) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'SAR',
  -- Retailers commonly publish a range rather than one figure.
  price_max NUMERIC(10,2),
  availability TEXT,

  -- 'manual'          the marketer typed what they saw
  -- 'structured_data' read from the page's own published schema.org markup
  source TEXT NOT NULL DEFAULT 'manual',
  notes TEXT,

  observed_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- A marketer may track the same URL over time, so this is deliberately not
-- unique on the URL — the history is the point.
CREATE INDEX IF NOT EXISTS price_observations_user_idx
  ON price_observations (user_id, observed_at DESC);
CREATE INDEX IF NOT EXISTS price_observations_product_idx
  ON price_observations (product_id, observed_at DESC);
CREATE INDEX IF NOT EXISTS price_observations_retailer_idx
  ON price_observations (retailer);
