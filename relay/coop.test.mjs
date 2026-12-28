// node relay/coop.test.mjs – co-op test: only testers send, only the host of the code reads, no ids in the clear (SQLite in place of D1).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { gunzipSync, gzipSync } from 'node:zlib'
import { log, results, send } from './coop.js'
import { cleanup, create, get, renew, status, stop, TTL_MS } from './friends.js'

const sqlite = new DatabaseSync(':memory:')
sqlite.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'))
const stmt = (sql, args = []) => ({ bind: (...a) => stmt(sql, a), first: async () => sqlite.prepare(sql).get(...args) ?? null, all: async () => ({ results: sqlite.prepare(sql).all(...args) }), run: async () => sqlite.prepare(sql).run(...args) })
const env = { SALT: 's', STATS: { prepare: (sql) => stmt(sql), batch: async (l) => { for (const s of l) await s.run() } } }
const hash = async (e, s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(e.SALT + s)))].map((b) => b.toString(16).padStart(2, '0')).join('')
const str = (v, _m, name) => { if (typeof v !== 'string' || !v) throw new Error(`${name} is missing.`); return v }
const call = (fn, body) => fn({ json: async () => body }, env, { hash, str })
const list = [{ pack: 'atb.pack', size: 5 }]
const count = () => sqlite.prepare('SELECT COUNT(*) AS n FROM coop_results').get().n

let { code } = await call(create, { installId: 'host-pc', host: 'Kai', name: 'Co-op', list, test: true })
const plain = await call(create, { installId: 'host-pc', host: 'Kai', name: 'x', list })

// Joining: an app that does not know the test is told to update; testers see each other's state without names.
assert.match((await call(get, { code, installId: 'a', app: '1.3.9' })).message, /Update the app/)
assert.equal((await call(get, { code, installId: 'a', app: '1.4.0', coop: true })).test, true)
assert.equal((await call(get, { code: plain.code, installId: 'a' })).test, undefined)
await call(status, { code, installId: 'a', name: 'Mara', ready: true, rev: 1, activity: 'patch:0123456789abcdef' })
await call(status, { code, installId: 'b', name: 'Jonas', ready: false, missing: 2, rev: 1 })
const seen = await call(get, { code, installId: 'b', coop: true })
assert.deepEqual(seen.others.map(({ at, ...o }) => o), [{ ready: true, missing: 0, differs: 0, activity: 'patch:0123456789abcdef' }])
assert.ok(!JSON.stringify(seen).includes('Mara'))

const packed = gzipSync('H\t77\tnew\t1').toString('base64')
const result = { code, run: '77', story: true, turns: 10, scenes: 12, battles: 1, loaded: true, answers: { sync: 'some', scenes: 'yes', crash: false, notes: 'turn 7' }, log: packed, app: '1.4.0', patch: '0123456789abcdef' }
await assert.rejects(call(send, { ...result, installId: 'stranger' }), /Join the test/)
await assert.rejects(call(send, { ...result, code: plain.code, installId: 'a' }), /not for a co-op test/)
await assert.rejects(call(send, { ...result, code: 'AAAA-AAAA', installId: 'a' }), /does not work/)
await assert.rejects(call(send, { ...result, log: 'text', installId: 'a' }), /log is missing/)
await assert.rejects(call(send, { ...result, log: `H4sI${'A'.repeat(1_900_000)}`, installId: 'a' }), /too long/)
await assert.rejects(call(send, { ...result, run: 'x', installId: 'a' }), /names no campaign/)
await call(send, { ...result, installId: 'a' })
await call(send, { ...result, installId: 'b', story: false, answers: { sync: 'nonsense' } })
await call(send, { ...result, installId: 'a', turns: 11 }) // sent again: replaces the earlier one
assert.equal(count(), 2)

await assert.rejects(call(results, { code, installId: 'a' }), /Only the app that made this code/)
await assert.rejects(call(log, { code, installId: 'a', id: 1 }), /Only the app that made this code/)
let r = (await call(results, { code, installId: 'host-pc' })).results
assert.deepEqual(r.map((x) => [x.run, x.story, x.turns, x.answers.sync]), [['77', true, 11, 'some'], ['77', false, 10, 'never']])
assert.ok(!('log' in r[0]) && !('who' in r[0]))
assert.equal(gunzipSync(Buffer.from((await call(log, { code, installId: 'host-pc', id: r[0].id })).log, 'base64')).toString(), 'H\t77\tnew\t1')
assert.ok(!JSON.stringify(sqlite.prepare('SELECT * FROM coop_results').all()).includes('host-pc'))

// The host may be one of the two: the others see them, they do not see themselves.
await call(status, { code, installId: 'host-pc', name: 'Kai', ready: true, rev: 1, activity: 'patch:0123456789abcdef' })
assert.equal((await call(get, { code, installId: 'a', coop: true })).others.length, 2)
assert.deepEqual((await call(get, { code, installId: 'host-pc' })).members.map((m) => m.name), ['Jonas', 'Mara'])
// Nobody fills a test up: a tester's oldest campaigns make room for their new ones.
for (let i = 1; i <= 50; i++) await call(send, { ...result, installId: 'a', run: String(100 + i) })
r = (await call(results, { code, installId: 'host-pc' })).results
assert.deepEqual(r.map((x) => x.run), ['77', '147', '148', '149', '150'])
for (const x of r.slice(2)) sqlite.prepare('DELETE FROM coop_results WHERE id = ?').run(x.id)

// A new code keeps the results; without the code they are gone, by hand and after 60 days.
code = (await call(renew, { code, installId: 'host-pc' })).code
assert.equal((await call(results, { code, installId: 'host-pc' })).results.length, 2)
sqlite.prepare('UPDATE friends SET seen = ?').run(Date.now() - TTL_MS - 1)
await cleanup(env)
assert.equal(count(), 0)
const again = await call(create, { installId: 'host-pc', host: 'Kai', name: 'Co-op', list, test: true })
await call(send, { ...result, code: again.code, installId: 'host-pc' }) // the host may play too
await call(stop, { code: again.code, installId: 'host-pc' })
assert.equal(count(), 0)
console.log('coop: all tests passed')
