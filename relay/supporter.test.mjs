// node relay/supporter.test.mjs – the supporter code: valid only from an open issue of the owner, one install at a time.
import assert from 'node:assert/strict'
import { check, redeem, SupporterError } from './supporter.js'

const store = new Map()
const env = { REPO: 'owner/repo', SALT: 's', REPORTS: {
  get: async (k) => store.get(k) ?? null, put: async (k, v) => { store.set(k, v) }, delete: async (k) => { store.delete(k) } } }
const sha = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('')
const CODE = 'wh3lmm-supporter-ABCD-EFGH-JKLM'
const issues = [{ state: 'open', user: { login: 'owner' }, body: '```json\n' + JSON.stringify({ type: 'supporter-code', codeHash: await sha(CODE) }) + '\n```' },
  { state: 'open', user: { login: 'someone' }, body: '```json\n' + JSON.stringify({ type: 'supporter-code', codeHash: await sha('wh3lmm-supporter-ZZZZ-ZZZZ-ZZZZ') }) + '\n```' }]
const github = async () => new Response(JSON.stringify(issues))
const hash = async (e, s) => sha(e.SALT + s)
const str = (v) => String(v)
const call = (fn, body) => fn({ json: async () => body }, env, { github, hash, str })

// A code someone else (not the owner) opened is no code.
await assert.rejects(call(redeem, { code: 'wh3lmm-supporter-ZZZZ-ZZZZ-ZZZZ', installId: 'a' }), SupporterError)
await assert.rejects(call(redeem, { code: 'nonsense', installId: 'a' }), SupporterError)
// First install: unlocked. Second: asked first, then takes it over; the first is no longer active.
assert.equal((await call(redeem, { code: CODE, installId: 'pc-1' })).ok, true)
assert.deepEqual(await call(check, { code: CODE, installId: 'pc-1' }), { ok: true, active: true })
const second = await call(redeem, { code: CODE, installId: 'pc-2' })
assert.equal(second.ok, false); assert.equal(second.elsewhere, true)
assert.equal((await call(redeem, { code: CODE, installId: 'pc-2', takeOver: true })).ok, true)
assert.deepEqual(await call(check, { code: CODE, installId: 'pc-1' }), { ok: true, active: false, elsewhere: true })
assert.deepEqual(await call(check, { code: CODE, installId: 'pc-2' }), { ok: true, active: true })
// No install id is kept in the clear.
assert.ok([...store.values()].every((v) => !v.includes('pc-')))
// Closing the issue revokes the code (after the cache).
issues[0].state = 'closed'; store.delete(`supcode:${await sha(CODE)}`)
assert.deepEqual(await call(check, { code: CODE, installId: 'pc-2' }), { ok: true, active: false, revoked: true })
console.log('supporter: all tests passed')
