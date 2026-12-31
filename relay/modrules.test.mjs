// Tests the rules of the relay with an in-memory KV and a fake GitHub: node relay/modrules.test.mjs
import assert from 'node:assert/strict'
import { sha256 } from './authors.js'
import worker from './worker.js'

const store = new Map()
const KEY = 'wh3lmm-author-AAAA-BBBB-CCCC-DDDD-EEEE', KEY2 = 'wh3lmm-author-BBBB-BBBB-CCCC-DDDD-EEEE'
const issueOf = async (n, id, name, key) => ({ number: n, state: 'open', user: { login: 'owner' }, body: '```json\n' + JSON.stringify({ type: 'author-key', authorId: id, names: [name], keyHash: await sha256(key) }) + '\n```' })
const keys = [await issueOf(1, 'ann', 'Ann', KEY), await issueOf(2, 'bob', 'Bob', KEY2)]
const env = {
  REPO: 'owner/repo', GITHUB_TOKEN: 'gh', EXPORT_TOKEN: 'export', SALT: 'salt', LIMITER: { limit: async () => ({ success: true }) },
  REPORTS: { get: async (k) => store.get(k) ?? null, put: async (k, v) => { store.set(k, v) }, delete: async (k) => { store.delete(k) }, list: async ({ prefix }) => ({ keys: [...store.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }) }
}
const sent = []
let next = 10, failClose = false
globalThis.fetch = async (url, init = {}) => {
  if (!init.method || init.method === 'GET') return new Response(JSON.stringify(keys))
  if (failClose && init.method === 'PATCH') return new Response('{}', { status: 502 })
  sent.push({ url, method: init.method, stored: [...store.keys()].some((k) => k.startsWith('modrule:')), ...JSON.parse(init.body) })
  return new Response(JSON.stringify({ number: next++, html_url: 'https://github.com/owner/repo/issues/x' }), { status: 201 })
}
const post = async (path, body) => { const r = await worker.fetch(new Request('https://relay.test' + path, { method: 'POST', headers: { 'cf-connecting-ip': '1.1.1.1' }, body: JSON.stringify(body) }), env); return { status: r.status, ...(await r.json()) } }
const rule = {
  installId: 'i1', key: KEY, what: 'Miao Ying keeps her own face', game: '9.0.6',
  when: { mods: [{ key: 'mod:ll-23878', name: 'Lazy Miao' }, { key: 'mod:nx-22', name: 'Warmaidens', packs: [{ file: '@reskin1.pack', size: 5 }] }], not: [{ key: 'steamId:123456789', name: 'Other' }], secret: 1 },
  take: [{ pack: '@reskin1.pack', files: ['variantmeshes/a/', 'variantmeshes/b.dds'], use: { 'variantmeshes/b.dds': '', 'not/marked.dds': 'x.pack' } }, { pack: 'x y.pack', rows: [{ file: 'db/variants_tables/cth', keys: ['a|b'] }], set: [{ file: 'db/variants_tables/cth', key: 'c', values: { scale: '1.15', super_low_poly_filename: '' }, other: 1 }], needs: ['old.pack'] }]
}

let r = await post('/mod-rule', { ...rule, key: undefined })
assert.equal(r.message, 'Your name is missing (without links).') // open to everyone: without a key the sender names themselves
r = await post('/mod-rule', { ...rule, key: KEY.replace('AAAA', 'ZZZZ') })
assert.equal(r.ok, false)
r = await post('/mod-rule', { ...rule, by: 'Somebody else' })
assert.equal(r.ok, true, r.message)
assert.deepEqual([sent[0].labels, sent[0].stored], [['recipe', 'accepted'], true])
assert.ok(sent[0].body.includes('- variantmeshes/b.dds (instead: the game’s own)') && sent[0].body.includes('"type":"mod-rule"'))
const first = r.id
const got = await (await worker.fetch(new Request(`https://relay.test/mod-rule?id=${first}`), env)).json()
assert.deepEqual([got.rule.by, got.rule.author, got.rule.issue, got.rule.install], ['Ann', 'ann', 10, undefined])
assert.deepEqual(got.rule.when, { mods: rule.when.mods, not: rule.when.not }) // nothing else of what was sent
assert.deepEqual(got.rule.take[0], { pack: '@reskin1.pack', files: ['variantmeshes/a/', 'variantmeshes/b.dds'], use: { 'variantmeshes/b.dds': '' } })

assert.deepEqual(got.rule.take[1].set, [{ file: 'db/variants_tables/cth', key: 'c', values: { scale: '1.15', super_low_poly_filename: '' } }])
assert.ok(sent[0].body.includes('- changed: db/variants_tables/cth · c · scale = 1.15'))

for (const bad of [{ take: [{ pack: 'x.pack', set: [{ file: 'db/a/b', key: 'c', values: {} }] }] }, { take: [{ pack: 'x.pack', set: [{ file: '../b', key: 'c', values: { a: '1' } }] }] }, { take: [{ pack: 'x.pack', set: [{ file: 'db/a/b', key: 'c', values: { a: 1 } }] }] }, { take: [{ pack: 'x.pack', set: [{ file: 'db/a/b', key: 'c', values: { 'a b': '`' } }] }] },
  { when: { mods: [] } }, { when: {} }, { when: { mods: [{ key: 'x', name: 'x' }] } }, { take: [] }, { take: [{ pack: 'x.pack' }] }, { take: [{ pack: '../x.pack', files: ['a'] }] }, { take: [{ pack: 'x.pack', files: ['../a'] }] }, { take: [{ pack: 'x.pack', files: ['a\\b'] }] },
  { take: [{ pack: 'x.pack', files: ['a'] }, { pack: 'X.pack', files: ['b'] }] }, { take: [{ pack: 'x.pack', files: ['a'], use: { a: 'c:/x' } }] }, { take: [{ pack: 'x.pack', files: Array.from({ length: 4001 }, (_, i) => `f/${i}`) }] }, { what: 'no' }, { game: 'x' }]) {
  const n = sent.length
  assert.equal((await post('/mod-rule', { ...rule, ...bad })).ok, false, JSON.stringify(bad).slice(0, 90))
  assert.equal(sent.length, n)
}

// A change takes the place of the rule before; only its sender's, on any of their PCs.
assert.equal((await post('/mod-rule', { ...rule, installId: 'i9', key: KEY2, replaces: first })).ok, false)
r = await post('/mod-rule', { ...rule, installId: 'i2', replaces: first, solves: true })
assert.equal(r.ok, true, r.message)
assert.equal(JSON.parse(store.get(`modrule:${r.id}`)).solves, undefined) // with an exception, or a third mod, it does not run in every list that has the two
assert.deepEqual(JSON.parse(store.get(`modrule:${r.id}`)).replaced, [first])
assert.equal(store.has(`modrule:${first}`), false)
assert.ok(sent.at(-1).method === 'PATCH' && sent.at(-1).url.endsWith('/issues/10') && sent.at(-1).state === 'closed')
const two = { mods: rule.when.mods.map(({ packs, ...m }) => m) }
// An answer that never arrived: the app sends it again without knowing the last one, and there is still only one. GitHub not closing the old issue does not matter.
const second = r.id
const a1 = await post('/mod-rule', { ...rule, when: two, installId: 'i2', local: 'abcdef012345', replaces: second, solves: true })
failClose = true
const a2 = await post('/mod-rule', { ...rule, when: two, installId: 'i2', local: 'abcdef012345', replaces: second, solves: true, take: [{ pack: 'x.pack', files: ['a/b/', 'c.dds'], use: { 'a/b/c.dds': '', 'z.dds': '' } }] })
failClose = false
assert.equal(a2.ok, true, a2.message)
assert.deepEqual([...store.keys()].filter((k) => k.startsWith('modrule:')), [`modrule:${a2.id}`])
r = a2
assert.deepEqual(JSON.parse(store.get(`modrule:${r.id}`)).replaced, [a1.id, second, first])
assert.deepEqual(JSON.parse(store.get(`modrule:${r.id}`)).take[0].use, { 'a/b/c.dds': '' }) // a pick below a marked folder counts
assert.equal((await post('/mod-rule/withdraw', { id: r.id, installId: 'i9', key: KEY2 })).ok, false)
assert.equal((await post('/mod-rule/withdraw', { id: r.id, installId: 'i2' })).ok, true)
assert.ok(![...store.keys()].some((k) => k.startsWith('modrule:')))
assert.equal((await post('/mod-rule/withdraw', { id: r.id, installId: 'i2' })).ok, true) // twice is fine
assert.equal((await worker.fetch(new Request(`https://relay.test/mod-rule?id=${r.id}`), env)).status, 404)
// Open to everyone: a player without a key shares under the name they give, and no mod author stands for it.
r = await post('/mod-rule', { ...rule, key: undefined, installId: 'player', by: 'A player' })
assert.equal(r.ok, true, r.message)
const open = await (await worker.fetch(new Request(`https://relay.test/mod-rule?id=${r.id}`), env)).json()
assert.deepEqual([open.rule.by, open.rule.author], ['A player', undefined])
console.log('ok')
