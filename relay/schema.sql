-- Anonymous statistics (relay/stats.js) in D1. Every row names an install only by a salted hash; rows older than
-- 90 days are deleted by the daily export. Create once:
--   npx wrangler d1 create wh3lmm-stats        (put the printed id into wrangler.toml)
--   npx wrangler d1 execute wh3lmm-stats --remote --file=schema.sql

-- The app was used on that day: one row per install and day.
CREATE TABLE IF NOT EXISTS active (day TEXT NOT NULL, who TEXT NOT NULL, app TEXT, os TEXT, lang TEXT, game TEXT, PRIMARY KEY (day, who));

-- What an install played for an hour or more without a crash, per game version: the catalog mods (a JSON list),
-- the Play sizes and shared setups whose every mod was in such a session (JSON lists). One row per install and game.
CREATE TABLE IF NOT EXISTS played (who TEXT NOT NULL, game TEXT NOT NULL, mods TEXT NOT NULL, tiers TEXT NOT NULL, setups TEXT NOT NULL, day TEXT NOT NULL, PRIMARY KEY (who, game));

-- A download that failed: which mod, from where, what went wrong. One row per install, day and kind.
CREATE TABLE IF NOT EXISTS downloads (day TEXT NOT NULL, who TEXT NOT NULL, mod TEXT NOT NULL, source TEXT NOT NULL, kind TEXT NOT NULL, PRIMARY KEY (day, who, mod, source, kind));

-- Workshop items an install has that the catalog does not know (a JSON object: item → the playset template it loads
-- with, or ""). One row per install, replaced when it changes.
CREATE TABLE IF NOT EXISTS gaps (who TEXT PRIMARY KEY, ids TEXT NOT NULL, day TEXT NOT NULL);
