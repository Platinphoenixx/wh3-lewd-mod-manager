// Tests the mod-author endpoints with an in-memory KV, a fake GitHub, a fake catalog and fake mod pages:
// node relay/authors.test.mjs
import assert from 'node:assert/strict'
import worker from './worker.js'
import { sha256, modsOf, norm, slug, claimPages } from './authors.js'

const store = new Map()
const env = {
  REPO: 'owner/repo', GITHUB_TOKEN: 'gh', EXPORT_TOKEN: 'export', SALT: 'salt', CATALOG_URL: 'https://catalog.test/catalog.json',
  LIMITER: { limit: async () => ({ success: true }) },
  REPORTS: {
    get: async (k) => store.get(k) ?? null,
    put: async (k, v) => { store.set(k, v) },
    delete: async (k) => { store.delete(k) },
    list: async ({ prefix }) => ({ keys: [...store.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true })
  }
}
const catalog = {
  mods: [
    { id: 'll-1', name: 'Temptation', authors: ['Kerberos '], sources: { loverslab: { url: 'https://ll.test/1' }, steam: [{ id: '11' }] }, authorPages: [{ site: 'steam', url: 'https://steam.test/profile' }],
      questions: [{ id: 'q-0123456789', kind: 'requires', text: 'Does it need X?' }] },
    { id: 'll-2', name: 'Landmarks', authors: ['kerberos'], sources: {} },
    { id: 'll-3', name: 'Other', authors: ['Someone'], sources: {} }
  ],
  presets: [
    { id: 'mine', name: 'Alarielle – early game', managedBy: ['kerberos'], entries: [{ pack: 'a.pack', target: { mod: 'll-1' }, from: 'download' }] },
    { id: 'theirs', name: 'KPW list', entries: [{ pack: 'a.pack', target: { mod: 'll-1' }, from: 'download' }, { pack: 'o.pack', target: { mod: 'll-3' }, from: 'download' }] }
  ]
}
const pages = { 'https://ll.test/1': 'no code here', 'https://steam.test/profile': '' }
const gh = { issues: [], next: 1 }
const add = (i) => { const n = gh.next++; gh.issues.push({ number: n, state: 'open', labels: [], user: { login: 'owner' }, html_url: `https://github.com/owner/repo/issues/${n}`, ...i }); return n }
globalThis.fetch = async (url, init = {}) => {
  url = String(url)
  if (url === env.CATALOG_URL) return new Response(JSON.stringify(catalog))
  if (url in pages) return new Response(pages[url])
  const m = /^https:\/\/api\.github\.com\/repos\/owner\/repo(\/.*)$/.exec(url)
  if (!m) return new Response('nope', { status: 404 })
  const path = m[1]
  const method = init.method ?? 'GET'
  const body = init.body ? JSON.parse(init.body) : {}
  if (method === 'GET' && path.startsWith('/issues?')) {
    const label = /labels=([^&]+)/.exec(path)?.[1]
    const state = /state=([^&]+)/.exec(path)?.[1]
    return new Response(JSON.stringify(gh.issues.filter((i) => i.labels.some((l) => l.name === label) && (state === 'all' || i.state === state))))
  }
  if (method === 'POST' && path === '/issues') {
    const n = add({ title: body.title, body: body.body, labels: body.labels.map((name) => ({ name })) })
    return new Response(JSON.stringify(gh.issues.find((i) => i.number === n)), { status: 201 })
  }
  const one = /^\/issues\/(\d+)(\/labels|\/comments)?$/.exec(path)
  const issue = one && gh.issues.find((i) => i.number === +one[1])
  if (!issue) return new Response('{}', { status: 404 })
  if (method === 'GET') return new Response(JSON.stringify(issue))
  if (method === 'PATCH') Object.assign(issue, body)
  if (one[2] === '/labels') issue.labels.push(...body.labels.map((name) => ({ name })))
  if (one[2] === '/comments') (issue.comments ??= []).push(body.body)
  return new Response(JSON.stringify(issue))
}
const call = async (path, body) => {
  const r = await worker.fetch(new Request('https://relay.test' + path, { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': '1.2.3.4' }, body: JSON.stringify(body) }), env)
  return { status: r.status, ...(await r.json()) }
}

// A claim: only names the catalog knows; the code must be found on one of the author's pages.
assert.equal((await call('/author/claim', { names: ['Nobody'] })).status, 400)
const c = await call('/author/claim', { names: ['KERBEROS'] })
assert.match(c.code, /^wh3lmm-claim-[A-Z0-9]{4}-[A-Z0-9]{4}$/)
let r = await call('/author/claim/check', { code: c.code })
assert.equal(r.found, false)
assert.deepEqual(r.pages, ['https://steamcommunity.com/sharedfiles/filedetails/?id=11', 'https://steam.test/profile', 'https://ll.test/1'])
pages['https://steam.test/profile'] = `<div>my code: ${c.code}</div>`
r = await call('/author/claim/check', { code: c.code })
assert.equal(r.found, true)
assert.match(r.key, /^wh3lmm-author-([A-Z0-9]{4}-){4}[A-Z0-9]{4}$/)
const keyIssue = gh.issues.at(-1)
assert.deepEqual(keyIssue.labels.map((l) => l.name), ['author-key'])
assert.ok(!keyIssue.body.includes(r.key), 'the key itself is never written down')
assert.ok(keyIssue.body.includes(await sha256(r.key)))
const key = r.key
// The code is used up.
assert.equal((await call('/author/claim/check', { code: c.code })).status, 400)

// The key opens the author's mods: every spelling of the name counts, other authors' mods do not.
r = await call('/author/me', { key })
assert.deepEqual(r.mods, ['ll-1', 'll-2'])
assert.equal(r.author.id, 'kerberos')
assert.equal((await call('/author/me', { key: 'wh3lmm-author-AAAA-AAAA-AAAA-AAAA-AAAA' })).status, 400)

// A key someone else wrote into an issue (not the repository's owner) does not count.
const fake = 'wh3lmm-author-BBBB-BBBB-BBBB-BBBB-BBBB'
add({ title: 'x', labels: [{ name: 'author-key' }], user: { login: 'mallory' }, body: '```json\n' + JSON.stringify({ type: 'author-key', authorId: 'm', names: ['Someone'], keyHash: await sha256(fake) }) + '\n```' })
assert.equal((await call('/author/me', { key: fake })).status, 400)

// Changes: only to one's own mods, only known fields, cleaned; they become an issue labelled "author".
assert.equal((await call('/author/edit', { key, mod: 'll-3', ops: [{ set: { field: 'status', value: 'wip' } }] })).status, 400)
assert.equal((await call('/author/edit', { key, mod: 'll-1', ops: [{ set: { field: 'name', value: 'x' } }] })).status, 400)
assert.equal((await call('/author/edit', { key, mod: 'll-1', ops: [{ set: { field: 'support', value: [{ platform: 'Ko-fi', url: 'javascript:alert(1)' }] } }] })).status, 400)
// Who helped with a mod; their own support pages with titles go with their page.
assert.equal((await call('/author/edit', { key, mod: 'll-1', ops: [{ set: { field: 'credits', value: [{ name: 'Painter', role: 'Art', url: 'https://painter.example/support' }] } }] })).status, 200)
assert.equal((await call('/author/edit', { key, mod: 'll-1', ops: [{ set: { field: 'onlyFor', value: ['Miao Ying'] } }] })).status, 200)
assert.equal((await call('/author/edit', { key, mod: 'll-1', ops: [{ set: { field: 'onlyFor', value: [] } }] })).status, 200)
for (const bad of ['Miao Ying', ['x'], [1], ['a', 'b', 'c', 'd', 'e'].map((c) => c + 'x')]) assert.equal((await call('/author/edit', { key, mod: 'll-1', ops: [{ set: { field: 'onlyFor', value: bad } }] })).status, 400)
for (const bad of [[{ name: 'Painter' }], [{ name: '', role: 'Art' }], [{ name: 'P', role: 'Art', url: 'javascript:alert(1)' }], [{ name: 'P', role: 'x'.repeat(41) }]]) assert.equal((await call('/author/edit', { key, mod: 'll-1', ops: [{ set: { field: 'credits', value: bad } }] })).status, 400)
r = await call('/author/edit', { key, mod: 'll-1', note: 'ping @someone', ops: [
  { set: { field: 'status', value: 'stable' } },
  { addRelation: { kind: 'incompatible', target: { mod: 'll-3' }, note: 'Both change Avelorn.' } },
  { addRelation: { kind: 'incompatible', target: { steamId: '2950121489' }, note: 'The same faction.' } }, // a Workshop mod the catalog does not know
  { update: { link: 'https://ll.test/1', version: '3.2', works: '9.0.5' } },
  { answer: { question: 'q-0123456789', value: 'no' } }
] })
assert.equal(r.ok, true)
const editIssue = gh.issues.at(-1)
assert.deepEqual(editIssue.labels.map((l) => l.name), ['author'])
const data = JSON.parse(/```json\s*(\{[\s\S]*?\})\s*```/.exec(editIssue.body)[1])
assert.equal(data.type, 'author')
assert.equal(data.authorId, 'kerberos')
assert.equal(data.ops.length, 5)
assert.deepEqual(data.ops[2].addRelation.target, { steamId: '2950121489' })
assert.equal((await call('/author/edit', { key, mod: 'll-1', ops: [{ addRelation: { kind: 'incompatible', target: { steamId: 'x1' } } }] })).status, 400)
assert.ok(!editIssue.body.includes('@someone'), 'no mentions')
// A question the catalog does not ask is refused.
assert.equal((await call('/author/edit', { key, mod: 'll-1', ops: [{ answer: { question: 'q-ffffffffff', value: 'yes' } }] })).status, 400)

// Waiting: open flags, hints and fixes about the author's mods; deciding one acts on its issue.
const flagN = add({ title: 'Flag', labels: [{ name: 'flag' }], user: { login: 'relay' }, body: '```json\n' + JSON.stringify({ type: 'flag', rule: 'conflict|mod:ll-1|mod:ll-9', title: 'A and B', reports: [{}, {}] }) + '\n```' })
const hintN = add({ title: 'Hint', labels: [{ name: 'hint' }], body: '```json\n' + JSON.stringify({ type: 'hint', hintId: 'abc', modId: 'll-2', text: 'Load it low.' }) + '\n```' })
add({ title: 'Hint', labels: [{ name: 'hint' }], body: '```json\n' + JSON.stringify({ type: 'hint', hintId: 'def', modId: 'll-3', text: 'Not theirs.' }) + '\n```' })
r = await call('/author/waiting', { key })
assert.deepEqual(r.items.map((i) => [i.kind, i.mod]), [['flag', 'll-1'], ['hint', 'll-2']])
assert.equal((await call('/author/decide', { key, issue: flagN, action: 'keep' })).status, 400) // keep needs words
r = await call('/author/decide', { key, issue: flagN, action: 'retire' })
assert.equal(r.ok, true)
const flagIssue = gh.issues.find((i) => i.number === flagN)
assert.ok(flagIssue.labels.some((l) => l.name === 'accepted'))
assert.match(flagIssue.body, /"decision":"retire"/)
assert.match(flagIssue.body, /"by":"author:kerberos"/)
r = await call('/author/decide', { key, issue: hintN, action: 'hide' })
assert.equal(gh.issues.find((i) => i.number === hintN).state_reason, 'not_planned')
assert.equal((await call('/author/decide', { key, issue: gh.next - 1, action: 'accept' })).status, 400) // someone else's mod

// Their page: links must be https, the text loses control characters.
r = await call('/author/profile', { key, profile: { bio: 'I make\u0007 Alarielle mods.', links: [{ label: 'Ko-fi', url: 'https://ko-fi.com/x' }, { label: 'Bad', url: 'http://x' }], picture: 'https://img.test/a.jpg', color: '#8E1F3A', images: ['https://img.test/1.png', 'javascript:x'] } })
assert.equal(r.ok, true)
const prof = JSON.parse(/```json\s*(\{[\s\S]*?\})\s*```/.exec(gh.issues.at(-1).body)[1])
assert.deepEqual(prof.profile, { bio: 'I make Alarielle mods.', links: [{ label: 'Ko-fi', url: 'https://ko-fi.com/x' }], picture: 'https://img.test/a.jpg', color: '#8e1f3a', images: ['https://img.test/1.png'] })

// Playsets: everything in one they manage, only their own entries in anyone else's.
r = await call('/author/playset', { key, preset: 'mine', ops: [{ setEntries: [{ pack: 'b.pack', target: { mod: 'll-2' }, from: 'download' }, { pack: 'a.pack', target: { mod: 'll-1' }, from: 'steam', steamId: '123456' }] }, { setDescription: 'Play it slow.' }] })
assert.equal(r.ok, true)
let ps = JSON.parse(/```json\s*(\{[\s\S]*?\})\s*```/.exec(gh.issues.at(-1).body)[1])
assert.equal(ps.preset, 'mine')
assert.equal(ps.ops[0].setEntries.length, 2)
assert.equal((await call('/author/playset', { key, preset: 'theirs', ops: [{ setEntries: [{ pack: 'x.pack', from: 'download' }] }] })).status, 400)
assert.equal((await call('/author/playset', { key, preset: 'theirs', ops: [{ own: { mod: 'll-3', remove: true } }] })).status, 400)
r = await call('/author/playset', { key, preset: 'theirs', ops: [{ own: { mod: 'll-1', packs: ['a2.pack'] } }, { note: { mod: 'll-1', text: 'Default MCT options.' } }] })
assert.equal(r.ok, true)
// How a playset presents itself, in one they manage only.
r = await call('/author/playset', { key, preset: 'mine', ops: [{ setLook: { name: 'Pulvis ', pitch: 'Four stories at once', highlights: ['One', ' ', 'Two'], picture: 'https://img.test/p.jpg', asIs: true, recommended: true, evil: 1 } }] })
assert.equal(r.ok, true)
ps = JSON.parse(/```json\s*(\{[\s\S]*?\})\s*```/.exec(gh.issues.at(-1).body)[1])
assert.deepEqual(ps.ops, [{ setLook: { name: 'Pulvis', pitch: 'Four stories at once', highlights: ['One', 'Two'], picture: 'https://img.test/p.jpg', asIs: true, recommended: true } }])
for (const l of [{ name: '' }, { picture: 'http://x.test/a.png' }, { highlights: Array(6).fill('x') }, {}]) assert.equal((await call('/author/playset', { key, preset: 'mine', ops: [{ setLook: l }] })).status, 400)
assert.equal((await call('/author/playset', { key, preset: 'theirs', ops: [{ setLook: { name: 'Mine now' } }] })).status, 400)
// A mod's pictures; its title and text on the start page only while the page leads with it.
assert.equal((await call('/author/edit', { key, mod: 'll-1', ops: [{ set: { field: 'images', value: ['https://img.test/1.png', 'https://img.test/2.png'] } }] })).ok, true)
assert.equal((await call('/author/edit', { key, mod: 'll-1', ops: [{ set: { field: 'images', value: ['javascript:x'] } }] })).status, 400)
const head = { set: { field: 'headline', value: { title: "Libinde's Rebels", text: 'A Dreadlord and two elven kindreds.' } } }
assert.equal((await call('/author/edit', { key, mod: 'll-1', ops: [head] })).status, 400)
catalog.mods[0].featured = { why: 'pick', since: '2026-12-19', until: '2027-01-20', headline: { title: 'x', character: 'y' } }
assert.equal((await call('/author/edit', { key, mod: 'll-1', ops: [head] })).ok, true)
delete catalog.mods[0].featured
assert.equal((await call('/author/playset', { key, preset: 'nope', ops: [{ note: { mod: 'll-1', text: 'x' } }] })).status, 400)
assert.equal((await call('/author/playset', { key, preset: 'mine', ops: [{ setAvoid: [{ target: { mod: 'll-3' } }] }] })).status, 400) // needs a reason
r = await call('/author/edit', { key, mod: 'll-1', ops: [{ currentPacks: true }] })
assert.equal(r.ok, true)

// Closing the key's issue revokes it (after the cache time).
keyIssue.state = 'closed'
for (const k of [...store.keys()]) if (k.startsWith('authorkey:')) store.delete(k)
assert.equal((await call('/author/me', { key })).status, 400)

// Names in other scripts stay apart: an author called 混沌破龍斩 is not the author of 워령's mods, and their ids differ.
{
  const cat = { mods: [{ id: 'a', authors: ['混沌破龍斩'] }, { id: 'b', authors: ['워령'] }, { id: 'c', authors: ['Zeta0080'] }] }
  assert.deepEqual(modsOf(cat, { id: 'x', names: ['混沌破龍斩'] }).map((m) => m.id), ['a'])
  assert.deepEqual(modsOf(cat, { id: 'x', names: ['zeta0080'] }).map((m) => m.id), ['c'])
  assert.notEqual(norm('워령'), '')
  assert.equal(slug('Kerberos 2'), 'kerberos-2')
  assert.match(slug('混沌破龍斩'), /^author-[0-9a-f]+$/)
  assert.notEqual(slug('混沌破龍斩'), slug('워령'))
}

// A claim looks at the Steam profile first (its summary), then Workshop items, LoversLab and Nexus last.
{
  const cat = { mods: [{ id: 'a', authors: ['X'], sources: { loverslab: { url: 'https://www.loverslab.com/files/file/1-a/' }, steam: [{ id: '9' }] },
    authorPages: [{ site: 'steam', url: 'https://steamcommunity.com/profiles/7656/myworkshopfiles/?appid=1142710' }] }] }
  assert.deepEqual(claimPages(cat, ['X']), ['https://steamcommunity.com/profiles/7656/', 'https://steamcommunity.com/sharedfiles/filedetails/?id=9', 'https://www.loverslab.com/files/file/1-a/'])
}

console.log('authors: all tests passed')
