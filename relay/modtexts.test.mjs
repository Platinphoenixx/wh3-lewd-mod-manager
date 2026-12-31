// node relay/modtexts.test.mjs – Translation Hub: sharing, replacing, the index, votes, taking back (SQLite in place of D1).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { gunzipSync } from 'node:zlib'
import { cleanLines, decide, get, index, mine, send, suggest, suggestions, TextError, vote, withdraw } from './modtexts.js'

const sqlite = new DatabaseSync(':memory:')
sqlite.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'))
const stmt = (sql, args = []) => ({
  bind: (...a) => stmt(sql, a),
  first: async () => sqlite.prepare(sql).get(...args) ?? null,
  all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
  run: async () => sqlite.prepare(sql).run(...args)
})
const env = { SALT: 's', REPO: 'Owner/repo', STATS: { prepare: (sql) => stmt(sql) } }
const sha = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('')
const hash = async (e, s) => sha(e.SALT + s)
const str = (v, max, name) => { if (typeof v !== 'string' || !v) throw new Error(`${name} is missing.`); return v }
const plain = (v, max) => (typeof v === 'string' && v.length <= max ? v : '').replace(/https?:\/\/\S+/g, '').trim()
const githubUser = async (token) => ({ 'owner-token': 'Owner', 'other-token': 'someone' })[token] ?? null
const call = (fn, body) => fn({ json: async () => body }, env, { hash, str, plain, githubUser })
const url = (id) => new URL(`https://x/modtext?id=${id}`)

const lines = { 'atb.pack': { dilemmas_localised_title_x: ['Ritus des Erwachens', 1, '0a1b2c3d'], effects_x: ['Rüstung: %+n', 3, '11112222'] } }
const base = { installId: 'pc-1', mod: 'mod:ll-42028', modName: 'Alarielle, Temptation’s Bloom', lang: 'de', by: 'Lena', total: 2696, lines }

// Every text says how it was made; nothing empty, no control characters.
assert.throws(() => cleanLines({ 'atb.pack': { k: ['x', 0, '0a1b2c3d'] } }), /how it was made/)
assert.throws(() => cleanLines({ 'atb.pack': { k: ['  ', 1, '0a1b2c3d'] } }), TextError)
assert.throws(() => cleanLines({ 'atb.pack': { k: ['a\u0001b', 1, '0a1b2c3d'] } }), TextError)
assert.throws(() => cleanLines({ 'a/b.pack': { k: ['x', 1, '0a1b2c3d'] } }), TextError)
assert.deepEqual(cleanLines({ 'atb.pack': { k: ['Zeile 1\nZeile 2', 2, '0a1b2c3d'] } }).n, { lines: 1, person: 0, checked: 1, machine: 0 })
await assert.rejects(call(send, { ...base, lang: 'xx' }), /language/)
await assert.rejects(call(send, { ...base, by: '' }), /name/)

// Shared: in the index with its counts, its lines by id.
const a = await call(send, base)
assert.equal(a.ok, true)
let ix = await index(env)
assert.equal(ix.list.length, 1)
assert.deepEqual(ix.list[0].origin, { person: 1, checked: 0, machine: 1 })
assert.deepEqual(ix.list[0].packs, ['atb.pack'])
assert.equal(ix.list[0].lines, 2)
const got = await get(env, url(a.id))
assert.deepEqual(JSON.parse(gunzipSync(Buffer.from(got.data, 'base64')).toString()), lines)

// The same install, mod and language again: the same translation, updated.
const more = { 'atb.pack': { ...lines['atb.pack'], missions_x: ['[[col:green]]Erobert Evershale zurück', 1, '33334444'] } }
const b = await call(send, { ...base, lines: more })
assert.equal(b.id, a.id)
assert.equal((await index(env)).list[0].lines, 3)
// Another install's is another translation.
const c = await call(send, { ...base, installId: 'pc-2', by: 'Jo' })
assert.notEqual(c.id, a.id)
assert.equal((await index(env)).list.length, 2)

// Votes: one per install, the last counts, none takes it back.
await call(vote, { id: a.id, installId: 'p1', verdict: 'good' })
await call(vote, { id: a.id, installId: 'p2', verdict: 'machine' })
await call(vote, { id: a.id, installId: 'p2', verdict: 'good' })
await call(vote, { id: a.id, installId: 'p3', verdict: 'mistakes' })
await call(vote, { id: a.id, installId: 'p3', verdict: 'none' })
assert.deepEqual((await index(env)).list.find((x) => x.id === a.id).votes, { good: 2, mistakes: 0, machine: 0 })
await assert.rejects(call(vote, { id: a.id, installId: 'p1', verdict: 'great' }), TextError)

// Taken back by somebody else: no. By its install or the repository's owner: yes, and its lines are gone.
await assert.rejects(call(withdraw, { id: a.id, installId: 'pc-2' }), /Only the app/)
await assert.rejects(call(withdraw, { id: a.id, token: 'other-token' }), /Only the app/)
assert.equal((await call(withdraw, { id: a.id, installId: 'pc-1' })).ok, true)
assert.equal((await get(env, url(a.id))).status, 404)
assert.equal((await call(withdraw, { id: c.id, token: 'owner-token' })).ok, true)
ix = await index(env)
assert.equal(ix.list.length, 0)
// Shared again after it was taken back: there again.
assert.equal((await call(send, base)).id, a.id)
assert.equal((await index(env)).list.length, 1)

// Suggestions: not to one's own translation; the translator sees them, a maintainer only after 30 days.
const sug = { 'atb.pack': { dilemmas_localised_title_x: ['Ritus des Erweckens', 1, '0a1b2c3d'] } }
await assert.rejects(call(suggest, { id: a.id, installId: 'pc-1', by: 'Lena', lines: sug }), /your own/)
const s1 = await call(suggest, { id: a.id, installId: 'pc-3', by: 'Mara', lines: sug })
assert.equal(s1.ok, true)
assert.equal((await call(suggest, { id: a.id, installId: 'pc-3', by: 'Mara', lines: sug })).id, s1.id) // the same install again: the same suggestion
assert.equal((await index(env)).list.find((x) => x.id === a.id).suggestions, 1)
await assert.rejects(call(suggestions, { id: a.id, installId: 'pc-3' }), /Only its translator/)
let open = await call(suggestions, { id: a.id, installId: 'pc-1' })
assert.deepEqual(open.list.map((x) => [x.by, x.count, x.lines]), [['Mara', 1, sug]])
assert.deepEqual((await call(suggestions, { id: a.id, token: 'owner-token' })).list, []) // not yet 30 days
await assert.rejects(call(decide, { sid: s1.id, take: true, token: 'owner-token' }), /30 days/)
// The translator takes it over: the translation has the text, the helper is named, the suggester sees it.
assert.equal((await call(decide, { sid: s1.id, take: true, installId: 'pc-1' })).ok, true)
const merged = JSON.parse(gunzipSync(Buffer.from((await get(env, url(a.id))).data, 'base64')).toString())
assert.equal(merged['atb.pack'].dilemmas_localised_title_x[0], 'Ritus des Erweckens')
assert.equal(merged['atb.pack'].effects_x[0], 'Rüstung: %+n') // the rest stays
ix = await index(env)
assert.deepEqual([ix.list[0].helpers, ix.list[0].suggestions], [['Mara'], 0])
assert.deepEqual((await call(mine, { installId: 'pc-3' })).list.map((x) => [x.status, x.to]), [['taken', 'Lena']])
// Thirty days without an answer: a maintainer may decide.
const s2 = await call(suggest, { id: a.id, installId: 'pc-4', by: 'Kim', lines: sug })
sqlite.prepare('UPDATE mod_text_suggestions SET at = ? WHERE sid = ?').run(new Date(Date.now() - 40 * 86400_000).toISOString(), s2.id)
assert.equal((await call(suggestions, { id: a.id, token: 'owner-token' })).list.length, 1)
await assert.rejects(call(decide, { sid: s2.id, take: false, token: 'other-token' }), /Only its translator/)
assert.equal((await call(decide, { sid: s2.id, take: false, token: 'owner-token' })).message, 'Declined.')
assert.equal((await call(decide, { sid: s2.id, take: true, installId: 'pc-1' })).message, 'It was decided before.')

console.log('modtexts: ok')
