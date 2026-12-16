/**
 * Anonymous statistics (mocks/stats1–7): what the app sends once a day unless the player turned it off.
 *
 *   POST /ping          {installId, app, os, lang, game, played?, downloads?, gaps?}  – today's use, sessions of an hour
 *                       or more without a crash, failed downloads, Workshop items the catalog does not know
 *   POST /stats/delete  {installId}  – everything stored for this install
 *   GET  /stats         (export token) – counts only, for the daily job; it publishes numbers from 5 players on
 *
 * Kept in D1 (env.STATS, schema.sql): KV allows only 1,000 writes a day on the free plan, D1 100,000 rows. A ping
 * writes at most four rows, and only what changed. Without the database the relay answers ok and keeps nothing.
 * An install is stored only as a salted hash; IP addresses are not kept.
 */

export class StatsError extends Error {}

const ID = /^[a-z0-9][a-z0-9-]{1,79}$/
const TIER = /^[a-z0-9][a-z0-9:'._-]{1,119}$/i
const SOURCES = ['steam', 'loverslab', 'nexus', 'discord', 'other']
const KINDS = ['not-on-page', 'page-gone', 'item-gone', 'pack-missing', 'failed']
const KEEP_DAYS = 90
const DOWNLOAD_DAYS = 14

const day = (offset = 0) => new Date(Date.now() - offset * 86400000).toISOString().slice(0, 10)
const opt = (v, re) => (typeof v === 'string' && re.test(v) ? v : null)
const list = (v, max, re) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string' && re.test(x)))].slice(0, max) : [])

/** What a ping may carry, checked and cut to size; anything else is dropped. */
export function cleanPing(b) {
  if (typeof b?.installId !== 'string' || !b.installId || b.installId.length > 64) throw new StatsError('installId is missing.')
  const played = (Array.isArray(b.played) ? b.played : []).slice(0, 10).map((p) => ({
    game: opt(p?.game, /^\d+(\.\d+){1,3}$/) ?? '',
    mods: list(p?.mods, 800, ID),
    tiers: list(p?.tiers, 60, TIER),
    setups: list(p?.setups, 30, ID)
  })).filter((p) => p.mods.length)
  const downloads = (Array.isArray(b.downloads) ? b.downloads : []).slice(0, 50)
    .filter((d) => ID.test(d?.mod ?? '') && SOURCES.includes(d.source) && KINDS.includes(d.kind))
    .map((d) => ({ mod: d.mod, source: d.source, kind: d.kind }))
  const gaps = Object.fromEntries((Array.isArray(b.gaps) ? b.gaps : []).slice(0, 300)
    .filter((g) => /^\d{6,12}$/.test(g?.steamId ?? '')).map((g) => [g.steamId, opt(g.preset, ID) ?? '']))
  return {
    app: opt(b.app, /^\d+\.\d+\.\d+[\w.-]{0,12}$/) ?? '',
    os: ['win', 'linux', 'mac'].includes(b.os) ? b.os : '',
    lang: opt(b.lang, /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/) ?? '',
    game: opt(b.game, /^\d+(\.\d+){1,3}$/) ?? '',
    played, downloads, gaps: Array.isArray(b.gaps) ? gaps : null
  }
}

const union = (a, b) => [...new Set([...a, ...b])].sort()
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i])

export async function ping(env, who, b) {
  const p = cleanPing(b)
  const db = env.STATS
  if (!db) return { ok: true, kept: false }
  const today = day()
  const writes = [db.prepare('INSERT OR IGNORE INTO active (day, who, app, os, lang, game) VALUES (?, ?, ?, ?, ?, ?)').bind(today, who, p.app, p.os, p.lang, p.game)]
  for (const s of p.played) {
    const row = await db.prepare('SELECT mods, tiers, setups FROM played WHERE who = ? AND game = ?').bind(who, s.game).first()
    const before = row ? { mods: JSON.parse(row.mods), tiers: JSON.parse(row.tiers), setups: JSON.parse(row.setups) } : { mods: [], tiers: [], setups: [] }
    const after = { mods: union(before.mods, s.mods), tiers: union(before.tiers, s.tiers), setups: union(before.setups, s.setups) }
    if (!row || !same(before.mods, after.mods) || !same(before.tiers, after.tiers) || !same(before.setups, after.setups)) {
      writes.push(db.prepare('INSERT OR REPLACE INTO played (who, game, mods, tiers, setups, day) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(who, s.game, JSON.stringify(after.mods), JSON.stringify(after.tiers), JSON.stringify(after.setups), today))
    }
  }
  for (const d of p.downloads) {
    writes.push(db.prepare('INSERT OR IGNORE INTO downloads (day, who, mod, source, kind) VALUES (?, ?, ?, ?, ?)').bind(today, who, d.mod, d.source, d.kind))
  }
  if (p.gaps) {
    const ids = JSON.stringify(Object.fromEntries(Object.entries(p.gaps).sort()))
    const row = await db.prepare('SELECT ids FROM gaps WHERE who = ?').bind(who).first()
    if (!Object.keys(p.gaps).length) { if (row) writes.push(db.prepare('DELETE FROM gaps WHERE who = ?').bind(who)) }
    else if (row?.ids !== ids) writes.push(db.prepare('INSERT OR REPLACE INTO gaps (who, ids, day) VALUES (?, ?, ?)').bind(who, ids, today))
  }
  await db.batch(writes)
  return { ok: true, kept: true }
}

export async function forget(env, who) {
  const db = env.STATS
  if (!db) return { ok: true }
  await db.batch(['active', 'played', 'downloads', 'gaps'].map((t) => db.prepare(`DELETE FROM ${t} WHERE who = ?`).bind(who)))
  return { ok: true, message: 'Deleted – nothing from this PC is kept any more.' }
}

const bump = (o, k, n = 1) => { o[k] = (o[k] ?? 0) + n }

export const MIN_PLAYERS = 5 // a number about players is shown from this many installs on
export const MIN_BROKEN = 3 // a download counts as broken from this many installs on

/** What of the counts may be public (also curator/fetch_community.py public_stats): smaller groups go, or into "other". */
// Players of app versions before 0.5.0 are not counted; until most have updated, the public player numbers are the
// counted ones times this (only the active players; the shares, mods and downloads stay as counted). Remove later
// together with active_factor in curator/fetch_community.py. A change holds from its day on, earlier days keep theirs.
export const activeFactor = (day) => (day < '2026-12-14' ? 3 : 2)

/** The factor for the players of the `days` days up to `last`: the days' factors, weighted by their players. */
export function rangeFactor(daily, last, days) {
  const from = new Date(Date.parse(last) - (days - 1) * 86400000).toISOString().slice(0, 10)
  let sum = 0, scaled = 0
  for (const d of daily) if (d.day >= from && d.day <= last) { sum += d.players; scaled += d.players * activeFactor(d.day) }
  return sum ? scaled / sum : activeFactor(last)
}

export function publicCounts(s) {
  if (!s) return null
  const shares = (d) => {
    const out = {}; let other = 0
    for (const [k, n] of Object.entries(d ?? {}).sort((a, b) => b[1] - a[1])) { if (n >= MIN_PLAYERS) out[k] = n; else other += n }
    if (other >= MIN_PLAYERS) out.other = other
    return out
  }
  const games = (d) => Object.fromEntries(Object.entries(d ?? {}).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).filter(([, n]) => n >= MIN_PLAYERS))])
    .filter(([, v]) => Object.keys(v).length))
  const last = s.active?.day || day(), yesterday = new Date(Date.parse(last) - 86400000).toISOString().slice(0, 10)
  const factor = { today: activeFactor(last), yesterday: activeFactor(yesterday), week: rangeFactor(s.daily ?? [], last, 7), month: rangeFactor(s.daily ?? [], last, 30) }
  return {
    day: s.active?.day ?? '',
    active: Object.fromEntries(Object.entries(factor).map(([k, f]) => [k, Math.round((s.active?.[k] ?? 0) * f)])),
    daily: (s.daily ?? []).filter((d) => d.players >= MIN_PLAYERS).map((d) => ({ day: d.day, players: d.players * activeFactor(d.day) })),
    app: shares(s.app), os: shares(s.os), lang: shares(s.lang), game: shares(s.game),
    played: { mods: games(s.played?.mods), tiers: games(s.played?.tiers), setups: games(s.played?.setups) },
    broken: (s.downloads ?? []).filter((b) => b.players >= MIN_BROKEN).sort((a, b) => b.players - a.players || a.mod.localeCompare(b.mod)),
    gaps: Object.entries(s.gaps ?? {}).filter(([, v]) => v.players >= MIN_PLAYERS).sort((a, b) => b[1].players - a[1].players)
      .map(([steamId, v]) => ({ steamId, players: v.players, presets: Object.fromEntries(Object.entries(v.presets).filter(([, n]) => n >= 2)) }))
  }
}

const FRESH_MS = 3600000 // the public numbers are counted again after an hour
const HEAVY_MS = 6 * 3600000 // the finished days and what players use (they read the most rows) after six

/**
 * The public numbers for the apps (GET /stats/public, no token): what the catalog would show, but fresh. Cloudflare's
 * cache is one per data center, so behind it one row in D1 (table `snapshot`) holds the numbers for all of them: only
 * the first request after an hour counts again, the others read that row. (Before, every data center counted every
 * hour: 3 of the free plan's 5 million rows a day at 450 players, 2026-12-16.)
 */
export async function publicStats(env, request) {
  const cache = typeof caches !== 'undefined' ? caches.default : null
  const key = new Request(new URL('/stats/public', request.url).toString())
  const hit = cache && (await cache.match(key))
  if (hit) return hit
  const res = new Response(JSON.stringify({ ok: true, stats: await snapshot(env) }), {
    headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=1800' }
  })
  if (cache) await cache.put(key, res.clone())
  return res
}

async function snapshot(env, now = Date.now()) {
  const db = env.STATS
  if (!db) return null
  const row = await db.prepare("SELECT at, json FROM snapshot WHERE id = 'public'").first()
  if (row && now - row.at < FRESH_MS) return JSON.parse(row.json).stats
  const old = row ? JSON.parse(row.json) : null
  // Of several requests at the same moment only the one that moves the time counts; the others give the old numbers.
  if (row && !(await db.prepare("UPDATE snapshot SET at = ? WHERE id = 'public' AND at = ?").bind(now, row.at).run()).meta?.changes) return old.stats
  try {
    const { stats, heavy } = await countStats(db, old?.heavy, now)
    const next = { stats: publicCounts(stats), heavy }
    await db.prepare("INSERT OR REPLACE INTO snapshot (id, at, json) VALUES ('public', ?, ?)").bind(now, JSON.stringify(next)).run()
    return next.stats
  } catch (e) {
    if (!old) throw e
    console.error(e)
    return old.stats // counted again in an hour
  }
}

/** Counts for the daily job (raw/stats.json); old rows go first. No install hashes leave the relay. */
export async function exportStats(env) {
  const db = env.STATS
  if (!db) return { ok: true, stats: null }
  const old = day(KEEP_DAYS)
  await db.batch(['active', 'played', 'downloads', 'gaps'].map((t) => db.prepare(`DELETE FROM ${t} WHERE day < ?`).bind(old)))
  return { ok: true, stats: (await countStats(db)).stats }
}

/** All counts. `heavy` is what an earlier count today gave for the parts that read the most rows; used for six hours. */
async function countStats(db, heavy = null, now = Date.now()) {
  const today = day(), yesterday = day(1)
  const count = async (from, to) => (await db.prepare('SELECT COUNT(DISTINCT who) AS n FROM active WHERE day >= ? AND day <= ?').bind(from, to).first())?.n ?? 0
  // Today so far, yesterday, and the 7 and 30 days up to today.
  const active = { day: today, today: await count(today, today), yesterday: await count(yesterday, yesterday), week: await count(day(6), today), month: await count(day(29), today) }
  if (heavy?.day !== today || now - heavy.at >= HEAVY_MS) {
    // Players per day for the last 90 days (the "over time" chart), without today and yesterday (counted above).
    const daily = ((await db.prepare('SELECT day, COUNT(*) AS n FROM active WHERE day >= ? AND day < ? GROUP BY day ORDER BY day').bind(day(KEEP_DAYS), yesterday).all()).results ?? [])
      .map((r) => ({ day: r.day, players: r.n }))
    // What each install used last in the last 30 days (SQLite takes the other columns from the row with the MAX).
    const latest = (await db.prepare('SELECT app, os, lang, game, MAX(day) AS d FROM active WHERE day >= ? GROUP BY who').bind(day(30)).all()).results ?? []
    const by = { app: {}, os: {}, lang: {}, game: {} }
    for (const r of latest) for (const k of Object.keys(by)) if (r[k]) bump(by[k], r[k])
    heavy = { day: today, at: now, daily, by }
  }
  const daily = [...heavy.daily, { day: yesterday, players: active.yesterday }, { day: today, players: active.today }].filter((d) => d.players)
  const played = { mods: {}, tiers: {}, setups: {} }
  for (const r of (await db.prepare('SELECT game, mods, tiers, setups FROM played').all()).results ?? []) {
    const g = r.game || '?'
    for (const m of JSON.parse(r.mods)) bump((played.mods[m] ??= {}), g)
    for (const t of JSON.parse(r.tiers)) bump((played.tiers[t] ??= {}), g)
    for (const s of JSON.parse(r.setups)) bump((played.setups[s] ??= {}), g)
  }
  const downloads = ((await db.prepare(`SELECT mod, source, kind, COUNT(DISTINCT who) AS n, MAX(day) AS last FROM downloads WHERE day >= ?
    GROUP BY mod, source, kind`).bind(day(DOWNLOAD_DAYS)).all()).results ?? []).map((r) => ({ mod: r.mod, source: r.source, kind: r.kind, players: r.n, last: r.last }))
  const gaps = {}
  for (const r of (await db.prepare('SELECT ids FROM gaps').all()).results ?? []) {
    for (const [id, preset] of Object.entries(JSON.parse(r.ids))) {
      const g = (gaps[id] ??= { players: 0, presets: {} })
      g.players++
      if (preset) bump(g.presets, preset)
    }
  }
  return { stats: { active, daily, ...heavy.by, played, downloads, gaps }, heavy }
}
