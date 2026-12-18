// Tests the community fixes of the relay with an in-memory KV and a fake GitHub: node relay/recipes.test.mjs
import assert from 'node:assert/strict'
import { sha256 } from './authors.js'
import worker from './worker.js'

const store = new Map(), meta = new Map()
const KEY = 'wh3lmm-author-AAAA-BBBB-CCCC-DDDD-EEEE'
const keyIssue = { number: 1, state: 'open', user: { login: 'owner' }, body: '```json\n' + JSON.stringify({ type: 'author-key', authorId: 'ann', names: ['Ann'], keyHash: await sha256(KEY) }) + '\n```' }
const env = {
  REPO: 'owner/repo', GITHUB_TOKEN: 'gh', EXPORT_TOKEN: 'export', SALT: 'salt', LIMITER: { limit: async () => ({ success: true }) },
  REPORTS: {
    get: async (k) => store.get(k) ?? null, put: async (k, v, o) => { store.set(k, v); if (o?.metadata) meta.set(k, o.metadata) }, delete: async (k) => { store.delete(k); meta.delete(k) },
    list: async ({ prefix }) => ({ keys: [...store.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name, metadata: meta.get(name) })), list_complete: true })
  }
}
const sent = []
let next = 10, down = false
globalThis.fetch = async (url, init = {}) => {
  if (!init.method || init.method === 'GET') return new Response(JSON.stringify([keyIssue]))
  if (down) return new Response('{}', { status: 500 })
  const stored = [...store.keys()].some((k) => k.startsWith('recipe:'))
  sent.push({ url, method: init.method, stored, ...JSON.parse(init.body) })
  return new Response(JSON.stringify({ number: next++, html_url: 'https://github.com/owner/repo/issues/x' }), { status: 201 })
}
const post = async (path, body) => { const r = await worker.fetch(new Request('https://relay.test' + path, { method: 'POST', headers: { 'cf-connecting-ip': '1.1.1.1' }, body: JSON.stringify(body) }), env); return { status: r.status, ...(await r.json()) } }
const H = '0123456789abcdef0123456789abcdef'
const fix = { installId: 'i1', mod: 'nx-212', modName: 'Furies', by: 'Bob', what: 'Runs with 9.0 again', stops: true, game: '9.0.6', packs: [{ file: 'furies.pack', size: 1000 }], files: [['db/land_units_tables/furies', 0, H], ['text/db/furies.loc', -1, H]], data: 'QUJD' }

// Tables and texts go in at once; the recipe is stored before the issue starts the run that reads it.
let r = await post('/recipe', { ...fix, kinds: { tables: 1 }, safe: true })
assert.equal(r.ok, true, r.message)
assert.equal(r.waiting, undefined)
assert.deepEqual(sent[0].labels, ['recipe', 'accepted'])
assert.equal(sent[0].stored, true)
const first = r.id
let got = await (await worker.fetch(new Request(`https://relay.test/recipe?id=${first}`), env)).json()
assert.deepEqual([got.recipe.id, got.by, got.mod, got.stops, got.safe, got.kinds], [first, 'Bob', 'nx-212', true, true, { tables: 1, texts: 1 }])
assert.ok(!JSON.stringify(got).includes('install')) // nothing of who sent it

// A script waits, whatever the app claims about it; so does the user interface.
for (const path of ['script/campaign/mod/x.lua', 'db/land_units_tables/x.lua', 'ui/common ui/x.twui.xml', 'variantmeshes/x.wsmodel', 'DB/x_tables/Y.LUA']) {
  r = await post('/recipe', { ...fix, installId: 'other', files: [...fix.files, [path, -1, H]], safe: true })
  assert.equal(r.waiting, true, path)
  assert.deepEqual(sent.filter((x) => x.method === 'POST').at(-1).labels, ['recipe'], path)
}
// A mod author's key stands for it; a wrong one does not.
r = await post('/recipe', { ...fix, installId: 'a', key: KEY, files: [['script/x.lua', 0, H]] })
assert.equal(r.waiting, undefined)
assert.equal(JSON.parse(store.get(`recipe:${r.id}`)).by, 'Ann')
r = await post('/recipe', { ...fix, installId: 'b', key: KEY.replace('AAAA', 'ZZZZ'), files: [['script/x.lua', 0, H]] })
assert.equal(r.waiting, true)

// What is no recipe is refused.
for (const bad of [{ data: '' }, { data: '{"x"}' }, { data: 'A'.repeat(600_001) }, { files: [] }, { files: [['../x', 0, H]] }, { files: [['db\\x', 0, H]] }, { files: [['db/x', 1, H]] }, { files: [['db/x', 0, 'x']] }, { files: [['db/x', 0, H], ['DB/X', 0, H]] },
  { packs: [{ file: 'a/b.pack', size: 1 }] }, { packs: [] }, { game: 'x' }, { what: 'ok' }, { by: 'https://spam.example' }, { modName: '' }]) assert.equal((await post('/recipe', { ...fix, ...bad })).status, 400, JSON.stringify(bad).slice(0, 80))

// The same sender's newer fix for the file replaces the one before; only they can take it back.
const closed = sent.length
r = await post('/recipe', { ...fix, what: 'Runs, and the names are right' })
assert.equal(store.has(`recipe:${first}`), false)
assert.ok(sent.slice(closed).some((x) => x.method === 'PATCH' && x.url.endsWith('/issues/10') && x.state === 'closed'))
const offered = r.id
r = await post('/recipe', { ...fix, files: [...fix.files, ['script/x.lua', -1, H]] }) // one with a script waits: the offered one stays
const waiting = r.id
assert.equal(store.has(`recipe:${offered}`), true)
await post('/recipe', { ...fix, files: [...fix.files, ['script/y.lua', -1, H]] })
assert.equal(store.has(`recipe:${waiting}`), false)
r = { id: offered }
assert.equal((await post('/recipe/withdraw', { id: r.id, installId: 'someone' })).status, 400)
assert.equal((await post('/recipe/withdraw', { id: r.id, installId: 'i1' })).ok, true)
assert.equal((await worker.fetch(new Request(`https://relay.test/recipe?id=${r.id}`), env)).status, 404)

// GitHub away: nothing stays behind.
down = true
const n = store.size
assert.equal((await post('/recipe', { ...fix, installId: 'late' })).status, 400)
assert.equal(store.size, n)
console.log('recipes: ok')
