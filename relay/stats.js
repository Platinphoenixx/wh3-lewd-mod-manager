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

/** Counts for the daily job (raw/stats.json); old rows go first. No install hashes leave the relay. */
export async function exportStats(env) {
  const db = env.STATS
  if (!db) return { ok: true, stats: null }
  const old = day(KEEP_DAYS)
  await db.batch(['active', 'played', 'downloads', 'gaps'].map((t) => db.prepare(`DELETE FROM ${t} WHERE day < ?`).bind(old)))
  const yesterday = day(1)
  const count = async (from, to) => (await db.prepare('SELECT COUNT(DISTINCT who) AS n FROM active WHERE day >= ? AND day <= ?').bind(from, to).first())?.n ?? 0
  const active = { day: yesterday, yesterday: await count(yesterday, yesterday), week: await count(day(7), yesterday), month: await count(day(30), yesterday) }
  // What each install used last in the last 30 days.
  const latest = (await db.prepare(`SELECT a.app, a.os, a.lang, a.game FROM active a JOIN (SELECT who, MAX(day) AS d FROM active WHERE day >= ? GROUP BY who) l
    ON a.who = l.who AND a.day = l.d`).bind(day(30)).all()).results ?? []
  const by = { app: {}, os: {}, lang: {}, game: {} }
  for (const r of latest) for (const k of Object.keys(by)) if (r[k]) bump(by[k], r[k])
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
  return { ok: true, stats: { active, ...by, played, downloads, gaps } }
}
