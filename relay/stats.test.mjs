// Tests the anonymous statistics (stats.js) against SQLite in place of D1: node relay/stats.test.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import worker from './worker.js'
import { activeFactor, cleanPing, publicCounts } from './stats.js'

const sqlite = new DatabaseSync(':memory:')
sqlite.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'))
let rowsWritten = 0
const stmt = (sql, args = []) => ({
  bind: (...a) => stmt(sql, a),
  first: async () => sqlite.prepare(sql).get(...args) ?? null,
  all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
  run: async () => { const r = sqlite.prepare(sql).run(...args); rowsWritten += Number(r.changes); return { meta: { changes: Number(r.changes) } } }
})
let counted = 0 // how often the players were counted
const STATS = { prepare: (sql) => { if (sql.includes('COUNT(DISTINCT who) AS n FROM active')) counted++; return stmt(sql) }, batch: async (list) => { for (const s of list) await s.run() } }
const store = new Map()
const env = {
  SALT: 'salt', EXPORT_TOKEN: 'export', STATS,
  LIMITER: { limit: async () => ({ success: true }) },
  REPORTS: { get: async (k) => store.get(k) ?? null, put: async (k, v) => store.set(k, v), delete: async (k) => store.delete(k), list: async () => ({ keys: [], list_complete: true }) }
}
const call = (method, path, body, headers = {}) =>
  worker.fetch(new Request('https://relay.test' + path, { method, headers: { 'content-type': 'application/json', 'cf-connecting-ip': '1.2.3.4', ...headers }, body: body && JSON.stringify(body) }), env)
const ping = async (b) => { const r = await call('POST', '/ping', b); assert.equal(r.status, 200, await r.clone().text()); return r.json() }
const exported = async () => (await (await call('GET', '/stats', null, { authorization: 'Bearer export' })).json()).stats

// Only what may be sent survives: bad ids, unknown sources, local file names are dropped.
const clean = cleanPing({ installId: 'a', app: '0.5.0', os: 'win', lang: 'en', game: '9.0.6', played: [{ game: '9.0.6', mods: ['ll-1', 'D:/mods/my.pack', 'll-1'], tiers: ["alarielle:full"] }],
  downloads: [{ mod: 'll-2', source: 'loverslab', kind: 'not-on-page' }, { mod: 'll-3', source: 'evil', kind: 'x' }], gaps: [{ steamId: '3851204417', preset: 'readman-alarielle-early' }, { steamId: 'my mod' }] })
assert.deepEqual(clean.played[0].mods, ['ll-1'])
assert.equal(clean.downloads.length, 1)
assert.deepEqual(clean.gaps, { 3851204417: 'readman-alarielle-early' })
assert.equal((await call('POST', '/ping', { app: '0.5.0' })).status, 400)

// One install, two days of sends: once active per day, played sets grow, nothing written when nothing changed.
const base = { installId: 'install-a', app: '0.5.0', os: 'win', lang: 'en', game: '9.0.6' }
await ping({ ...base, played: [{ game: '9.0.6', mods: ['ll-1', 'll-2'], tiers: ['alarielle:full'], setups: [] }], gaps: [{ steamId: '3851204417', preset: 'readman-alarielle-early' }] })
const before = rowsWritten
await ping({ ...base, played: [{ game: '9.0.6', mods: ['ll-2', 'll-1'], tiers: ['alarielle:full'], setups: [] }], gaps: [{ steamId: '3851204417', preset: 'readman-alarielle-early' }] })
assert.equal(rowsWritten, before) // same day, same sets: no row written
await ping({ ...base, played: [{ game: '9.0.6', mods: ['ll-3'], tiers: [], setups: ['community-x'] }] })
assert.deepEqual(JSON.parse(sqlite.prepare('SELECT mods FROM played').get().mods), ['ll-1', 'll-2', 'll-3'])
// Others; one with a failed download, one on Linux in German.
await ping({ installId: 'install-b', app: '0.5.0', os: 'linux', lang: 'de', game: '9.0.6', played: [{ game: '9.0.6', mods: ['ll-1'], tiers: ['alarielle:full'] }],
  downloads: [{ mod: 'll-9', source: 'loverslab', kind: 'not-on-page' }], gaps: [{ steamId: '3851204417' }] })
await ping({ installId: 'install-c', app: '0.4.2', os: 'win', lang: 'en', game: '9.0.5', downloads: [{ mod: 'll-9', source: 'loverslab', kind: 'not-on-page' }] })
// Active days are counted from yesterday back: move today's rows to yesterday for the export.
const y = new Date(Date.now() - 86400000).toISOString().slice(0, 10)
sqlite.prepare('UPDATE active SET day = ?').run(y)
sqlite.prepare('UPDATE downloads SET day = ?').run(y)

assert.equal((await call('GET', '/stats')).status, 401)
const s = await exported()
const t = new Date().toISOString().slice(0, 10)
assert.deepEqual(s.active, { day: t, today: 0, yesterday: 3, week: 3, month: 3 })
assert.deepEqual(s.daily, [{ day: y, players: 3 }])
assert.deepEqual(s.os, { win: 2, linux: 1 })
assert.deepEqual(s.lang, { en: 2, de: 1 })
assert.deepEqual(s.app, { '0.5.0': 2, '0.4.2': 1 })
assert.deepEqual(s.played.mods['ll-1'], { '9.0.6': 2 })
assert.deepEqual(s.played.tiers['alarielle:full'], { '9.0.6': 2 })
assert.deepEqual(s.played.setups['community-x'], { '9.0.6': 1 })
assert.deepEqual(s.downloads, [{ mod: 'll-9', source: 'loverslab', kind: 'not-on-page', players: 2, last: y }])
assert.deepEqual(s.gaps['3851204417'], { players: 2, presets: { 'readman-alarielle-early': 1 } })
assert.ok(!JSON.stringify(s).includes('install-'))
assert.ok(sqlite.prepare("SELECT who FROM active").all().every((r) => !r.who.includes('install')))

// The public numbers (no token): only from 5 players on, cached; counts for today so far.
const pub = await (await call('GET', '/stats/public')).json()
assert.equal(pub.ok, true)
assert.deepEqual(pub.stats.active, { today: 0, yesterday: 3 * activeFactor(y), week: 3 * activeFactor(y), month: 3 * activeFactor(y) })
// Days before the factor changed keep theirs; the week and the month go over to the new one day by day.
const at = (day, week, month, daily) => publicCounts({ active: { day, today: 18, yesterday: 220, week, month }, daily })
const old = [{ day: '2026-12-12', players: 211 }, { day: '2026-12-13', players: 220 }, { day: '2026-12-14', players: 18 }]
const first = at('2026-12-14', 532, 532, old)
assert.deepEqual(first.daily, [{ day: '2026-12-12', players: 633 }, { day: '2026-12-13', players: 660 }, { day: '2026-12-14', players: 36 }])
assert.deepEqual(first.active, { today: 36, yesterday: 660, week: 1575, month: 1575 })
const later = at('2026-12-25', 400, 600, [...old, { day: '2026-12-24', players: 200 }])
assert.equal(later.active.yesterday, 440)
assert.equal(later.active.week, 800) // only days with the new factor
assert.ok(later.active.month > 1200 && later.active.month < 1800)
assert.deepEqual(pub.stats.played.mods, {}) // 2 players are not enough
assert.deepEqual(pub.stats.daily, []) // 3 players on the day are not enough
assert.deepEqual(pub.stats.os, {})
assert.equal(pub.stats.broken.length, 0) // 2 < 3
assert.ok(!JSON.stringify(pub).includes('install-'))

// One count an hour for every data center (no cache here, as if each request came from another one).
const getPublic = async () => (await (await call('GET', '/stats/public')).json()).stats
const again = counted
assert.deepEqual(await getPublic(), pub.stats)
assert.equal(counted, again)
await ping({ ...base, installId: 'install-d' })
assert.equal((await getPublic()).active.today, 0) // still the numbers of the last count
const age = (ms) => sqlite.prepare('UPDATE snapshot SET at = at - ?').run(ms)
age(3600001)
const both = await Promise.all([getPublic(), getPublic(), getPublic()]) // at the same moment: one counts
assert.equal(counted, again + 4)
assert.ok(both.some((x) => x.active.today === activeFactor(t)))
assert.equal((await getPublic()).active.today, activeFactor(t))
// The finished days and the shares are kept for six hours, and are the same as counted anew.
const heavy = () => JSON.parse(sqlite.prepare('SELECT json FROM snapshot').get().json).heavy
const kept = heavy()
age(3600001); await getPublic()
assert.equal(heavy().at, kept.at)
// A count that fails leaves the old numbers.
age(3600001)
const works = STATS.prepare
STATS.prepare = (sql) => { if (sql.includes('FROM gaps')) throw new Error('D1: limit'); return works(sql) }
const error = console.error; console.error = () => {}
assert.equal((await getPublic()).active.today, activeFactor(t))
console.error = error; STATS.prepare = works
assert.ok(!sqlite.prepare('SELECT json FROM snapshot').get().json.includes('install-'))
await call('POST', '/stats/delete', { installId: 'install-d' })

// An install's data can be deleted; an empty gap list removes its row.
await ping({ ...base, gaps: [] })
assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM gaps').get().n, 1)
assert.equal((await call('POST', '/stats/delete', { installId: 'install-b' })).status, 200)
assert.equal((await exported()).active.yesterday, 2)

// Rows older than 90 days go with the next export.
sqlite.prepare("UPDATE OR REPLACE active SET day = '2000-01-01'").run()
assert.equal((await exported()).active.month, 0)
assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM active').get().n, 0)

// Without the database the relay still answers.
delete env.STATS
assert.deepEqual(await ping(base), { ok: true, kept: false })
console.log('stats: all tests passed')
