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

-- The public numbers (GET /stats/public) as last counted: one row for every data center, `at` (ms) when. Only counts.
CREATE TABLE IF NOT EXISTS snapshot (id TEXT PRIMARY KEY, at INTEGER NOT NULL, json TEXT NOT NULL);

-- Play with friends (relay/friends.js): a playset shared by a code. `owner` is the host's install hash, `list` the packs as
-- JSON, `seen` (ms) the last change or status – a code unused for 60 days is deleted by the daily export.
CREATE TABLE IF NOT EXISTS friends (code TEXT PRIMARY KEY, owner TEXT NOT NULL, host TEXT, name TEXT NOT NULL, template TEXT, missing INTEGER NOT NULL, list TEXT NOT NULL, rev INTEGER NOT NULL, at TEXT NOT NULL, created TEXT NOT NULL, seen INTEGER NOT NULL);

-- A friend's status for the host: one row per code and friend (their install hash).
CREATE TABLE IF NOT EXISTS friend_members (code TEXT NOT NULL, who TEXT NOT NULL, name TEXT NOT NULL, ready INTEGER NOT NULL, missing INTEGER NOT NULL, rev INTEGER NOT NULL, differs TEXT NOT NULL, activity TEXT, at TEXT NOT NULL, PRIMARY KEY (code, who));

-- Co-op test (relay/coop.js): what a tester's app wrote down (`log`: gzip, base64) and their answers (`meta`, JSON). `run` names the campaign,
-- the same on both PCs; `who` is the install hash, `story` 1 for the PC of the player whose story it is. Deleted with the code.
CREATE TABLE IF NOT EXISTS coop_results (id INTEGER PRIMARY KEY, code TEXT NOT NULL, run TEXT NOT NULL, who TEXT NOT NULL, story INTEGER NOT NULL, at TEXT NOT NULL, meta TEXT NOT NULL, log TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS coop_results_code ON coop_results (code);

-- Translation Hub (relay/modtexts.js): the texts of a mod in another language, shared by a player. `data`: the lines as gzip, base64 (mods' event
-- texts are explicit, so they stay here and never go to the public repository); `owner` the sharing install's hash; counts of how the texts were
-- made (person, checked, machine). A withdrawn one keeps its row without data.
CREATE TABLE IF NOT EXISTS mod_texts (id TEXT PRIMARY KEY, mod TEXT NOT NULL, mod_name TEXT NOT NULL, lang TEXT NOT NULL, by TEXT NOT NULL, owner TEXT NOT NULL, at TEXT NOT NULL, lines INTEGER NOT NULL, total INTEGER NOT NULL, person INTEGER NOT NULL, checked INTEGER NOT NULL, machine INTEGER NOT NULL, packs TEXT NOT NULL, data TEXT NOT NULL, withdrawn INTEGER NOT NULL DEFAULT 0, helpers TEXT NOT NULL DEFAULT '[]', good INTEGER NOT NULL DEFAULT 0, mistakes INTEGER NOT NULL DEFAULT 0, machine_votes INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS mod_texts_owner ON mod_texts (owner, mod, lang);
-- How players found a translation: one answer per install (good, mistakes, machine); mod_texts keeps the counts, so the list reads no vote.
CREATE TABLE IF NOT EXISTS mod_text_votes (id TEXT NOT NULL, who TEXT NOT NULL, verdict TEXT NOT NULL, PRIMARY KEY (id, who));
-- Suggestions to somebody else's translation: changed texts (`data`, gzip, base64) its translator takes over or declines; after 30 days without an answer a
-- maintainer may decide. `status`: open, taken, declined. One open suggestion per install and translation.
CREATE TABLE IF NOT EXISTS mod_text_suggestions (sid TEXT PRIMARY KEY, id TEXT NOT NULL, who TEXT NOT NULL, by TEXT NOT NULL, at TEXT NOT NULL, lines INTEGER NOT NULL, data TEXT NOT NULL, status TEXT NOT NULL, decided TEXT);
CREATE INDEX IF NOT EXISTS mod_text_suggestions_id ON mod_text_suggestions (id, status);
CREATE INDEX IF NOT EXISTS mod_text_suggestions_who ON mod_text_suggestions (who);
CREATE INDEX IF NOT EXISTS mod_text_suggestions_status ON mod_text_suggestions (status);
CREATE INDEX IF NOT EXISTS mod_texts_withdrawn ON mod_texts (withdrawn, at);
