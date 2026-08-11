-- Ad Spy / Creative Explorer.
-- Idempotent: safe to re-run.
--
-- Only creative-research tables are added here; nothing in the existing
-- product-intelligence schema is altered.

CREATE TABLE IF NOT EXISTS creative_collections (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
-- A user's collection names are unique to them; two users may both have
-- "Testing Ideas".
CREATE UNIQUE INDEX IF NOT EXISTS creative_collections_user_name_idx
  ON creative_collections (user_id, lower(name));

CREATE TABLE IF NOT EXISTS saved_creatives (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  -- Identifier as given by the external source. Only metadata is stored;
  -- external media binaries are never copied onto this platform.
  external_id TEXT NOT NULL,
  source_url TEXT NOT NULL,
  title TEXT,
  advertiser TEXT,
  caption TEXT,
  thumbnail_url TEXT,
  media_type TEXT NOT NULL DEFAULT 'image',
  -- Whatever public metrics the source actually returned. Never synthesised.
  metrics JSONB,
  license TEXT,
  saved_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS saved_creatives_uniq
  ON saved_creatives (user_id, provider, external_id);
CREATE INDEX IF NOT EXISTS saved_creatives_user_idx
  ON saved_creatives (user_id, saved_at DESC);

CREATE TABLE IF NOT EXISTS creative_collection_items (
  id SERIAL PRIMARY KEY,
  collection_id INTEGER NOT NULL REFERENCES creative_collections(id) ON DELETE CASCADE,
  saved_creative_id INTEGER NOT NULL REFERENCES saved_creatives(id) ON DELETE CASCADE,
  added_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS creative_collection_items_uniq
  ON creative_collection_items (collection_id, saved_creative_id);
CREATE INDEX IF NOT EXISTS creative_collection_items_creative_idx
  ON creative_collection_items (saved_creative_id);

CREATE TABLE IF NOT EXISTS competitor_watchlist (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  meta_page_url TEXT,
  tiktok_profile_url TEXT,
  notes TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS competitor_watchlist_uniq
  ON competitor_watchlist (user_id, lower(name));
CREATE INDEX IF NOT EXISTS competitor_watchlist_user_idx
  ON competitor_watchlist (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS creative_search_history (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  query TEXT NOT NULL,
  source TEXT,
  country TEXT,
  searched_at TIMESTAMP NOT NULL DEFAULT NOW()
);
-- Repeating a search updates its timestamp rather than adding a duplicate row,
-- so "recent searches" stays a distinct list.
CREATE UNIQUE INDEX IF NOT EXISTS creative_search_history_uniq
  ON creative_search_history (user_id, lower(query));
CREATE INDEX IF NOT EXISTS creative_search_history_user_idx
  ON creative_search_history (user_id, searched_at DESC);
