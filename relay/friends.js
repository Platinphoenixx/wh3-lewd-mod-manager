/**
 * Play with friends: a playset shared by a code, without publishing it. Nothing goes to GitHub, the catalog or the statistics;
 * the list lives in KV under its code only, for 60 days after its last change or status.
 *
 *   POST /friends/create   the host's app: a new code for a playset (its packs in load order with their versions)
 *   POST /friends/update   the host's app, whenever the playset or an installed version changes (no write when nothing did)
 *   POST /friends/renew    a new code; the old one stops working (friends with it have to be given the new one)
 *   POST /friends/stop     the code stops working
 *   POST /friends/get      the list for a code; the host also gets its friends' status
 *   POST /friends/status   a friend's app: their name, whether everything is in place, which copies differ (no write when unchanged)
 *   POST /friends/leave    a friend's app: they no longer use the code
 *
 * The host is known by the salted hash of their app's install id only; so is each friend. A code cannot be guessed (32^8).
 */

export class FriendsError extends Error {}

const TTL = 60 * 86400
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // no I, O, 0, 1: read out over voice chat
const CODE = /^[A-HJ-NP-Z2-9]{8}$/
const MAX_LIST = 800
const STATUS_AGAIN_MS = 6 * 3600 * 1000 // an unchanged status is written again after this long (keeps the code alive)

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
const int = (v) => (Number.isInteger(v) && v >= 0 && v < 1e13 ? v : undefined)

/** The list as the host's app sends it: packs in load order (highest priority first) with what tells their versions apart. */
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
    if (e.own === true) out.own = true
    return out
  })
}

function cleanPlayset(b) {
  return {
    host: text(b.host, 40),
    name: text(b.name, 120) || 'Playset',
    template: typeof b.template === 'string' && /^[a-z0-9][a-z0-9-]{1,119}$/.test(b.template) ? b.template : undefined,
    missing: int(b.missing) ?? 0,
    list: cleanList(b.list)
  }
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

async function load(env, code) {
  const raw = await env.REPORTS.get(`friends:${code}`)
  return raw ? JSON.parse(raw) : null
}
const save = (env, code, s) => env.REPORTS.put(`friends:${code}`, JSON.stringify(s), { expirationTtl: TTL })

async function owned(env, b, hash) {
  const code = normCode(b.code)
  const s = code && (await load(env, code))
  if (!s) throw new FriendsError('This code does not work any more.')
  if (s.owner !== (await hash(env, b.installId))) throw new FriendsError('Only the app that made this code can change it.')
  return { code, s }
}

export async function create(request, env, { hash, str }) {
  const b = await request.json()
  const owner = await hash(env, str(b.installId, 64, 'installId'))
  const p = cleanPlayset(b)
  let code = newCode()
  for (let i = 0; i < 5 && (await env.REPORTS.get(`friends:${code}`)); i++) code = newCode()
  const now = new Date().toISOString()
  await save(env, code, { owner, ...p, rev: 1, at: now, created: now, members: {} })
  return { ok: true, code: showCode(code), rev: 1 }
}

export async function update(request, env, { hash, str }) {
  const b = await request.json()
  str(b.installId, 64, 'installId')
  const { code, s } = await owned(env, b, hash)
  const p = cleanPlayset(b)
  const listChanged = !same(p.list, s.list) || p.name !== s.name
  if (!listChanged && p.host === s.host && p.missing === s.missing && p.template === s.template) return { ok: true, rev: s.rev, changed: false }
  const next = { ...s, ...p, rev: listChanged ? s.rev + 1 : s.rev, at: listChanged ? new Date().toISOString() : s.at }
  await save(env, code, next)
  return { ok: true, rev: next.rev, changed: listChanged }
}

export async function renew(request, env, { hash, str }) {
  const b = await request.json()
  str(b.installId, 64, 'installId')
  const { code, s } = await owned(env, b, hash)
  let fresh = newCode()
  for (let i = 0; i < 5 && (await env.REPORTS.get(`friends:${fresh}`)); i++) fresh = newCode()
  await save(env, fresh, { ...s, members: {}, created: new Date().toISOString() })
  await env.REPORTS.delete(`friends:${code}`)
  return { ok: true, code: showCode(fresh), rev: s.rev }
}

export async function stop(request, env, { hash, str }) {
  const b = await request.json()
  str(b.installId, 64, 'installId')
  const { code } = await owned(env, b, hash)
  await env.REPORTS.delete(`friends:${code}`)
  return { ok: true }
}

/** The list for a code. Unknown codes answer `found: false` (the caller counts those against the sender's limit). */
export async function get(request, env, { hash, str }) {
  const b = await request.json()
  const code = normCode(b.code)
  const s = code && (await load(env, code))
  if (!s) return { ok: false, found: false, message: 'No playset has this code. Check it with your friend – a code stops working when its host makes a new one.' }
  const me = await hash(env, str(b.installId, 64, 'installId'))
  const host = s.owner === me
  const out = { ok: true, found: true, code: showCode(code), host: s.host, name: s.name, template: s.template, rev: s.rev, at: s.at, missing: s.missing, list: s.list, isHost: host }
  if (host) {
    out.members = Object.values(s.members ?? {}).sort((x, y) => x.name.localeCompare(y.name))
  } else if (s.members?.[me]) out.joined = true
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
  if (!s) throw new FriendsError('This code does not work any more.')
  const me = await hash(env, str(b.installId, 64, 'installId'))
  if (s.owner === me) return { ok: true }
  const entry = {
    name: text(b.name, 40) || 'A friend',
    ready: b.ready === true,
    missing: int(b.missing) ?? 0,
    rev: int(b.rev) ?? 0,
    differs: cleanDiffers(b.differs),
    activity: text(b.activity, 120) || undefined
  }
  const old = s.members?.[me]
  const { at: oldAt, ...oldRest } = old ?? {}
  if (old && same(JSON.parse(JSON.stringify(entry)), oldRest) && Date.now() - Date.parse(oldAt) < STATUS_AGAIN_MS) return { ok: true }
  if (!old && Object.keys(s.members ?? {}).length >= 30) throw new FriendsError('This code already has 30 friends.')
  s.members = { ...s.members, [me]: { ...entry, at: new Date().toISOString() } }
  await save(env, code, s)
  return { ok: true }
}

export async function leave(request, env, { hash, str }) {
  const b = await request.json()
  const code = normCode(b.code)
  const s = code && (await load(env, code))
  if (!s) return { ok: true }
  const me = await hash(env, str(b.installId, 64, 'installId'))
  if (!s.members?.[me]) return { ok: true }
  delete s.members[me]
  await save(env, code, s)
  return { ok: true }
}
