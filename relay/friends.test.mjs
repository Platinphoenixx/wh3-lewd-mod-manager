// node relay/friends.test.mjs – Play with friends: codes only the host changes, friends' status, no ids in the clear.
import assert from 'node:assert/strict'
import { create, FriendsError, get, leave, normCode, renew, status, stop, update } from './friends.js'

const store = new Map()
let writes = 0
const env = { SALT: 's', REPORTS: {
  get: async (k) => store.get(k) ?? null, put: async (k, v) => { writes++; store.set(k, v) }, delete: async (k) => { store.delete(k) } } }
const sha = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('')
const hash = async (e, s) => sha(e.SALT + s)
const str = (v, max, name) => { if (typeof v !== 'string' || !v) throw new Error(`${name} is missing.`); return v }
const call = (fn, body) => fn({ json: async () => body }, env, { hash, str })

const list = [
  { pack: 'atb.pack', steamId: '2789845079', mod: 'atb', t: 1794611909, m: '5173487583817975048' },
  { pack: 'my_unit_tweaks.pack', size: 1234, own: true }
]

// Codes: read out loud, typed any way.
assert.equal(normCode('k7pq m2xd'), 'K7PQM2XD')
assert.equal(normCode('K7PQ-M2XD'), 'K7PQM2XD')
assert.equal(normCode('K7PQ-M2X0'), null) // 0 is not in the alphabet
assert.equal(normCode('short'), null)

const made = await call(create, { installId: 'host-pc', host: 'Kai', name: 'Morathi – Extended', template: 'morathi', list })
assert.equal(made.ok, true)
assert.match(made.code, /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/)
const code = made.code

// A friend sees the list, not the members; the host sees the members.
let r = await call(get, { code: code.toLowerCase(), installId: 'friend-1' })
assert.equal(r.ok, true); assert.equal(r.host, 'Kai'); assert.equal(r.isHost, false); assert.equal(r.members, undefined)
assert.deepEqual(r.list, list)
assert.equal((await call(get, { code: 'AAAA-AAAA', installId: 'friend-1' })).found, false)

// Status: written once; the same status again is no write.
await call(status, { code, installId: 'friend-1', name: 'Mara', ready: true, missing: 0, rev: 1, differs: [] })
const before = writes
await call(status, { code, installId: 'friend-1', name: 'Mara', ready: true, missing: 0, rev: 1, differs: [] })
assert.equal(writes, before)
await call(status, { code, installId: 'friend-2', name: 'Jonas', ready: false, missing: 0, rev: 1, differs: [{ pack: 'atb.pack', steamId: '2789845079', newer: 'friend', name: 'ATB' }] })
r = await call(get, { code, installId: 'host-pc' })
assert.equal(r.isHost, true)
assert.deepEqual(r.members.map((m) => [m.name, m.ready]), [['Jonas', false], ['Mara', true]])
assert.equal(r.members[0].differs[0].newer, 'friend')
// The host's own status is not a member.
await call(status, { code, installId: 'host-pc', name: 'Kai', ready: true })
assert.equal((await call(get, { code, installId: 'host-pc' })).members.length, 2)

// Only the host changes the list; the same list again is no new revision.
await assert.rejects(call(update, { code, installId: 'friend-1', host: 'Kai', name: 'x', list }), FriendsError)
assert.deepEqual(await call(update, { code, installId: 'host-pc', host: 'Kai', name: 'Morathi – Extended', template: 'morathi', list }), { ok: true, rev: 1, changed: false })
const longer = [{ pack: 'landmarks.pack', steamId: '3000000001' }, ...list]
assert.deepEqual(await call(update, { code, installId: 'host-pc', host: 'Kai', name: 'Morathi – Extended', template: 'morathi', list: longer }), { ok: true, rev: 2, changed: true })
assert.equal((await call(get, { code, installId: 'friend-1' })).rev, 2)

// Bad lists are refused.
await assert.rejects(call(create, { installId: 'x', host: 'A', name: 'B', list: [] }), FriendsError)
await assert.rejects(call(create, { installId: 'x', host: 'A', name: 'B', list: [{ pack: '../evil.pack' }] }), FriendsError)
await assert.rejects(call(create, { installId: 'x', host: 'A', name: 'B', list: [{ pack: 'readme.txt' }] }), FriendsError)

// Leaving takes a friend off the host's list.
await call(leave, { code, installId: 'friend-1' })
assert.deepEqual((await call(get, { code, installId: 'host-pc' })).members.map((m) => m.name), ['Jonas'])

// A new code: the old one stops working, friends start over.
const renewed = await call(renew, { code, installId: 'host-pc' })
assert.notEqual(renewed.code, code)
assert.equal((await call(get, { code, installId: 'friend-2' })).found, false)
r = await call(get, { code: renewed.code, installId: 'host-pc' })
assert.equal(r.rev, 2); assert.deepEqual(r.members, [])

// Nobody else can stop it; the host can.
await assert.rejects(call(stop, { code: renewed.code, installId: 'friend-2' }), FriendsError)
assert.deepEqual(await call(stop, { code: renewed.code, installId: 'host-pc' }), { ok: true })
assert.equal((await call(get, { code: renewed.code, installId: 'host-pc' })).found, false)

// No install id is kept in the clear.
await call(create, { installId: 'host-pc', host: 'Kai', name: 'x', list })
assert.ok([...store.values()].every((v) => !v.includes('host-pc') && !v.includes('friend-')))
console.log('friends: all tests passed')
