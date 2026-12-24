/**
 * Play with friends: a playset shared by a code, without publishing it. Nothing goes to GitHub, the catalog or the statistics;
 * the list lives in D1 under its code only (tables `friends`, `friend_members` in schema.sql), for 60 days after its last
 * change or status.
 *
 *   POST /friends/create   the host's app: a new code for a playset (its packs in load order with their versions)
 *   POST /friends/update   the host's app, whenever the playset or an installed version changes (no write when nothing did)
 *   POST /friends/renew    a new code; the old one stops working (friends with it have to be given the new one)
 *   POST /friends/stop     the code stops working
 *   POST /friends/get      the list for a code; the host also gets its friends' status
 *   POST /friends/status   a friend's app: their name, whether everything is in place, which copies differ (no write when unchanged)
 *   POST /friends/leave    a friend's app: they no longer use the code
 *
 * D1, not KV: KV allows 1,000 writes a day on the free plan (shared with reports, votes and hints), sees a change at other
 * places only after up to a minute, and two friends' status written at once would overwrite each other in one KV value.
 * The host is known by the salted hash of their app's install id only; so is each friend. A code cannot be guessed (32^8).
 */

import { cleanRule } from './modrules.js'

export class FriendsError extends Error {}
/** A code nobody has (or one that expired): the worker counts these against the sender's limit, so codes cannot be tried out. */
export class UnknownCode extends FriendsError {
  constructor() { super('This code does not work any more.') }
}

export const TTL_MS = 60 * 86400 * 1000
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // no I, O, 0, 1: read out over voice chat
const CODE = /^[A-HJ-NP-Z2-9]{8}$/
const MAX_LIST = 800
const MAX_MEMBERS = 30
const AGAIN_MS = 6 * 3600 * 1000 // an unchanged status or list is noted again after this long (keeps the code alive)

/** "k7pq m2xd", "K7PQ-M2XD" → "K7PQM2XD"; null when it cannot be a code. */
export function normCode(v) {
  const c = String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  return CODE.test(c) ? c : null
}
export const showCode = (c) => `${c.slice(0, 4)}-${c.slice(4)}`

function newCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(8))
  return [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join('')
}

const text = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) : '')
/** The host's rules and `test` (a co-op test, coop.js) go along in the list's column: { list, rules, test }. Older entries are the list alone. */
const packed = (list, rules, test) => JSON.stringify(rules.length || test ? { list, ...(rules.length ? { rules } : {}), ...(test ? { test: true } : {}) } : list)
export const unpacked = (s) => { const v = JSON.parse(s); return Array.isArray(v) ? { list: v } : v }
const cleanRules = (v) => (Array.isArray(v) ? v.slice(0, 40).map((r) => { try { return { id: text(r?.id, 40), ...cleanRule(r, text), what: text(r?.what, 300), by: text(r?.by, 40), at: text(r?.at, 40) } } catch { throw new FriendsError('A rule of this playset is not readable.') } }) : [])

const int = (v) => (Number.isInteger(v) && v >= 0 && v < 1e13 ? v : undefined)

/** The list as the host's app sends it: packs in load order (highest priority first) with what tells their versions apart
 *  (Workshop version, size, SHA-256 of the file). */
function cleanList(list) {
  if (!Array.isArray(list) || !list.length) throw new FriendsError('The playset is empty.')
  if (list.length > MAX_LIST) throw new FriendsError('The playset is too long.')
  return list.map((e) => {
    const pack = text(e?.pack, 200)
    if (!/\.pack$/i.test(pack) || /[\\/]/.test(pack)) throw new FriendsError('A pack name is not valid.')
    const out = { pack }
    if (typeof e.steamId === 'string' && /^\d{6,12}$/.test(e.steamId)) out.steamId = e.steamId
    if (typeof e.mod === 'string' && /^[a-z0-9][a-z0-9-]{1,79}$/.test(e.mod)) out.mod = e.mod
    if (int(e.t) !== undefined) out.t = e.t
    if (typeof e.m === 'string' && /^\d{1,24}$/.test(e.m)) out.m = e.m
    if (int(e.size) !== undefined) out.size = e.size
    if (typeof e.h === 'string' && /^[0-9a-f]{64}$/.test(e.h)) out.h = e.h
    if (e.own === true) out.own = true
    return out
  })
}

function cleanPlayset(b) {
  return {
    host: text(b.host, 40),
    name: text(b.name, 120) || 'Playset',
    template: typeof b.template === 'string' && /^[a-z0-9][a-z0-9-]{1,119}$/.test(b.template) ? b.template : null,
    missing: int(b.missing) ?? 0,
    list: packed(cleanList(b.list), cleanRules(b.rules), b.test === true)
  }
}

function db(env) {
  if (!env.STATS) throw new FriendsError('Play with friends is not available right now.')
  return env.STATS
}

const forget = (env, code) => env.STATS.batch([
  env.STATS.prepare('DELETE FROM friends WHERE code = ?').bind(code),
  env.STATS.prepare('DELETE FROM friend_members WHERE code = ?').bind(code),
  env.STATS.prepare('DELETE FROM coop_results WHERE code = ?').bind(code)
])

/** The playset of a code, unless it was left unused for 60 days (then it is gone, like a code that never was). */
export async function load(env, code) {
  const s = await db(env).prepare('SELECT * FROM friends WHERE code = ?').bind(code).first()
  if (!s) return null
  if (Date.now() - s.seen > TTL_MS) { await forget(env, code); return null }
  return s
}

async function owned(env, b, hash) {
  const code = normCode(b.code)
  const s = code && (await load(env, code))
  if (!s) throw new UnknownCode()
  if (s.owner !== (await hash(env, b.installId))) throw new FriendsError('Only the app that made this code can change it.')
  return { code, s }
}

async function freshCode(env) {
  let code = newCode()
  for (let i = 0; i < 5 && (await env.STATS.prepare('SELECT 1 FROM friends WHERE code = ?').bind(code).first()); i++) code = newCode()
  return code
}

export async function create(request, env, { hash, str }) {
  const b = await request.json()
  const owner = await hash(env, str(b.installId, 64, 'installId'))
  const p = cleanPlayset(b)
  const code = await freshCode({ STATS: db(env) })
  const now = new Date().toISOString()
  await env.STATS.prepare('INSERT INTO friends (code, owner, host, name, template, missing, list, rev, at, created, seen) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)')
    .bind(code, owner, p.host, p.name, p.template, p.missing, p.list, now, now, Date.now()).run()
  return { ok: true, code: showCode(code), rev: 1 }
}

export async function update(request, env, { hash, str }) {
  const b = await request.json()
  str(b.installId, 64, 'installId')
  const { code, s } = await owned(env, b, hash)
  const p = cleanPlayset(b)
  const listChanged = p.list !== s.list || p.name !== s.name
  if (!listChanged && p.host === s.host && p.missing === s.missing && p.template === s.template) {
    if (Date.now() - s.seen > AGAIN_MS) await env.STATS.prepare('UPDATE friends SET seen = ? WHERE code = ?').bind(Date.now(), code).run()
    return { ok: true, rev: s.rev, changed: false }
  }
  const rev = listChanged ? s.rev + 1 : s.rev
  await env.STATS.prepare('UPDATE friends SET host = ?, name = ?, template = ?, missing = ?, list = ?, rev = ?, at = ?, seen = ? WHERE code = ?')
    .bind(p.host, p.name, p.template, p.missing, p.list, rev, listChanged ? new Date().toISOString() : s.at, Date.now(), code).run()
  return { ok: true, rev, changed: listChanged }
}

export async function renew(request, env, { hash, str }) {
  const b = await request.json()
  str(b.installId, 64, 'installId')
  const { code, s } = await owned(env, b, hash)
  const fresh = await freshCode(env)
  await env.STATS.batch([
    env.STATS.prepare('UPDATE friends SET code = ?, created = ?, seen = ? WHERE code = ?').bind(fresh, new Date().toISOString(), Date.now(), code),
    env.STATS.prepare('DELETE FROM friend_members WHERE code = ?').bind(code),
    env.STATS.prepare('UPDATE coop_results SET code = ? WHERE code = ?').bind(fresh, code)
  ])
  return { ok: true, code: showCode(fresh), rev: s.rev }
}

export async function stop(request, env, { hash, str }) {
  const b = await request.json()
  str(b.installId, 64, 'installId')
  const { code } = await owned(env, b, hash)
  await forget(env, code)
  return { ok: true }
}

const member = (m) => ({ name: m.name, ready: !!m.ready, missing: m.missing, rev: m.rev, differs: JSON.parse(m.differs || '[]'), ...(m.activity ? { activity: m.activity } : {}), at: m.at })

/** The list for a code. Unknown codes answer `found: false` (the caller counts those against the sender's limit). */
export async function get(request, env, { hash, str }) {
  const b = await request.json()
  const code = normCode(b.code)
  const s = code && (await load(env, code))
  if (!s) return { ok: false, found: false, message: 'No playset has this code. Check it with your friend – a code stops working when its host makes a new one.' }
  const me = await hash(env, str(b.installId, 64, 'installId'))
  const host = s.owner === me
  // Apps before 1.3.1 do not say who they are; before 1.3.0 they would start without the host's rules, with other files than the host has.
  if (!host && !b.app && unpacked(s.list).rules?.length) return { ok: false, message: 'This playset uses rules, which your app does not know yet. Update the app, then try again.' }
  if (!host && unpacked(s.list).test && b.coop !== true) return { ok: false, message: 'This code is for a co-op test, which your app does not know yet. Update the app, then try again.' }
  const out = { ok: true, found: true, code: showCode(code), host: s.host, name: s.name, template: s.template ?? undefined, rev: s.rev, at: s.at, missing: s.missing, ...unpacked(s.list), isHost: host }
  if (host) {
    const { results } = await env.STATS.prepare('SELECT * FROM friend_members WHERE code = ? AND who <> ?').bind(code, me).all()
    out.members = results.map(member).sort((x, y) => x.name.localeCompare(y.name))
  } else if (await env.STATS.prepare('SELECT 1 FROM friend_members WHERE code = ? AND who = ?').bind(code, me).first()) out.joined = true
  // Testers see whether the others are ready and have the same co-op patch, without names.
  if (out.test && !host) {
    const { results } = await env.STATS.prepare('SELECT * FROM friend_members WHERE code = ? AND who <> ? ORDER BY at DESC').bind(code, me).all()
    out.others = results.slice(0, 8).map((m) => ({ ready: !!m.ready, missing: m.missing, differs: JSON.parse(m.differs || '[]').length, at: m.at, ...(m.activity ? { activity: m.activity } : {}) }))
  }
  return out
}

const cleanDiffers = (v) => (Array.isArray(v) ? v.slice(0, 50).map((d) => ({
  pack: text(d?.pack, 200),
  name: text(d?.name, 120) || undefined,
  steamId: typeof d?.steamId === 'string' && /^\d{6,12}$/.test(d.steamId) ? d.steamId : undefined,
  newer: ['host', 'friend'].includes(d?.newer) ? d.newer : undefined
})).filter((d) => d.pack) : [])

export async function status(request, env, { hash, str }) {
  const b = await request.json()
  const code = normCode(b.code)
  const s = code && (await load(env, code))
  if (!s) throw new UnknownCode()
  const me = await hash(env, str(b.installId, 64, 'installId'))
  if (s.owner === me && !unpacked(s.list).test) return { ok: true } // in a co-op test the host may be one of the two players
  const entry = {
    name: text(b.name, 40) || 'A friend',
    ready: b.ready === true ? 1 : 0,
    missing: int(b.missing) ?? 0,
    rev: int(b.rev) ?? 0,
    differs: JSON.stringify(cleanDiffers(b.differs)),
    activity: text(b.activity, 120) || null
  }
  const old = await env.STATS.prepare('SELECT * FROM friend_members WHERE code = ? AND who = ?').bind(code, me).first()
  const unchanged = old && Object.entries(entry).every(([k, v]) => old[k] === v)
  if (unchanged && Date.now() - Date.parse(old.at) < AGAIN_MS) return { ok: true }
  if (!old) {
    const n = (await env.STATS.prepare('SELECT COUNT(*) AS n FROM friend_members WHERE code = ?').bind(code).first())?.n ?? 0
    if (n >= MAX_MEMBERS) throw new FriendsError(`This code already has ${MAX_MEMBERS} friends.`)
  }
  await env.STATS.batch([
    env.STATS.prepare('INSERT OR REPLACE INTO friend_members (code, who, name, ready, missing, rev, differs, activity, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(code, me, entry.name, entry.ready, entry.missing, entry.rev, entry.differs, entry.activity, new Date().toISOString()),
    env.STATS.prepare('UPDATE friends SET seen = ? WHERE code = ?').bind(Date.now(), code)
  ])
  return { ok: true }
}

export async function leave(request, env, { hash, str }) {
  const b = await request.json()
  const code = normCode(b.code)
  if (!code || !env.STATS) return { ok: true }
  const me = await hash(env, str(b.installId, 64, 'installId'))
  await env.STATS.prepare('DELETE FROM friend_members WHERE code = ? AND who = ?').bind(code, me).run()
  return { ok: true }
}

/** Codes nobody used for 60 days and their friends' status (the daily export runs it). */
export async function cleanup(env) {
  if (!env.STATS) return
  await env.STATS.batch([
    env.STATS.prepare('DELETE FROM friends WHERE seen < ?').bind(Date.now() - TTL_MS),
    env.STATS.prepare('DELETE FROM friend_members WHERE code NOT IN (SELECT code FROM friends)'),
    env.STATS.prepare('DELETE FROM coop_results WHERE code NOT IN (SELECT code FROM friends)')
  ])
}
