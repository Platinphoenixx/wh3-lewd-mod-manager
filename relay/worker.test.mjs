// Tests the relay with an in-memory KV and a fake GitHub: node relay/worker.test.mjs
import assert from 'node:assert/strict'
import worker from './worker.js'

const store = new Map()
const meta = new Map() // KV metadata per key
const counts = new Map() // fake rate limiter: 5 per key
const env = {
  REPO: 'owner/repo', GITHUB_TOKEN: 'gh', EXPORT_TOKEN: 'export', SALT: 'salt',
  LIMITER: { limit: async ({ key }) => { counts.set(key, (counts.get(key) ?? 0) + 1); return { success: counts.get(key) <= 5 } } },
  REPORTS: {
    get: async (k) => store.get(k) ?? null,
    put: async (k, v, opts) => { store.set(k, v); if (opts?.metadata) meta.set(k, opts.metadata) },
    delete: async (k) => { store.delete(k); meta.delete(k) },
    list: async ({ prefix }) => ({ keys: [...store.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name, metadata: meta.get(name) })), list_complete: true })
  }
}
const issues = []
const github = { state: 'open', closed_at: null, next: 1 }
globalThis.fetch = async (url, init) => {
  if (!init.method || init.method === 'GET') return new Response(JSON.stringify({ state: github.state, closed_at: github.closed_at }))
  issues.push({ url, method: init.method, ...JSON.parse(init.body), auth: init.headers.authorization })
  const number = init.method === 'POST' ? github.next++ : undefined
  return new Response(JSON.stringify({ number, html_url: 'https://github.com/owner/repo/issues/1' }), { status: 201 })
}
const call = (method, path, body, headers = {}) =>
  worker.fetch(new Request('https://relay.test' + path, { method, headers: { 'content-type': 'application/json', 'cf-connecting-ip': '1.2.3.4', ...headers }, body: body && JSON.stringify(body) }), env)
const report = { installId: 'i1', app: '0.1.0', game: '9.0.4', catalog: '2026-11-01', modId: 'll-1', modName: 'X', signature: 'mod:ll-1 | boom', text: '## report' }

// A report is stored without anything about the sender.
let r = await call('POST', '/report', report)
assert.equal(r.status, 200)
const saved = [...store.entries()].find(([k]) => k.startsWith('report:'))
assert.ok(saved)
assert.ok(!saved[1].includes('1.2.3.4'))
assert.equal(JSON.parse(saved[1]).signature, 'mod:ll-1 | boom')

// Missing fields and oversized texts are refused with a message.
r = await call('POST', '/report', { installId: 'i1' })
assert.equal(r.status, 400)
assert.match((await r.json()).message, /missing/)
r = await call('POST', '/report', { ...report, text: 'x'.repeat(30001) })
assert.equal(r.status, 400)

// Export only with the token.
assert.equal((await call('GET', '/reports')).status, 401)
r = await call('GET', '/reports', null, { authorization: 'Bearer export' })
assert.equal((await r.json()).reports.length, 1)

// Contributions become issues labelled with their type.
r = await call('POST', '/contribution', { type: 'feedback', title: 'Feedback: X', body: 'works' })
assert.equal((await r.json()).url, 'https://github.com/owner/repo/issues/1')
assert.equal(issues[0].url, 'https://api.github.com/repos/owner/repo/issues')
assert.deepEqual(issues[0].labels, ['feedback'])
assert.equal(issues[0].auth, 'Bearer gh')
assert.equal((await call('POST', '/contribution', { type: 'spam', title: 't', body: 'b' })).status, 400)

// A bug of the app: a public issue labelled bug, with the app's details in a block; names in it notify nobody.
r = await call('POST', '/bug', { text: 'The load order jumps back.\nAsk @someone about it.', contact: '@velvet https://spam.example', details: 'App 0.9.1\n``` x' }, { 'cf-connecting-ip': '7.7.7.7' })
assert.equal(r.status, 200)
assert.ok((await r.json()).url)
const bugIssue = issues.pop()
assert.deepEqual(bugIssue.labels, ['bug'])
assert.equal(bugIssue.title, 'Bug: The load order jumps back.')
assert.ok(bugIssue.body.includes('@\u200bsomeone') && bugIssue.body.includes('**Ask back:** @\u200bvelvet\n'))
assert.ok(bugIssue.body.includes("App 0.9.1\n''' x\n```"))
assert.equal((await call('POST', '/bug', { text: 'broken' }, { 'cf-connecting-ip': '7.7.7.7' })).status, 400)

// An idea or an opinion: a public issue labelled idea, only the app's version with it.
r = await call('POST', '/feedback', { kind: 'idea', text: 'Notes on playsets.\nAsk @someone.', contact: 'velvet https://spam.example', app: '1.1.3' }, { 'cf-connecting-ip': '7.7.8.1' })
assert.equal(r.status, 200)
assert.ok((await r.json()).url)
const ideaIssue = issues.pop()
assert.deepEqual([ideaIssue.title, ideaIssue.labels], ['Idea: Notes on playsets.', ['idea']])
assert.ok(ideaIssue.body.includes('@\u200bsomeone') && ideaIssue.body.includes('**Ask back:** velvet\n') && ideaIssue.body.includes('app 1.1.3 without'))
assert.equal((await call('POST', '/feedback', { kind: 'opinion', text: 'I like the new page.' }, { 'cf-connecting-ip': '7.7.8.1' })).status, 200)
assert.equal(issues.pop().title, 'Opinion: I like the new page.')
assert.equal((await call('POST', '/feedback', { kind: 'idea', text: 'nice' }, { 'cf-connecting-ip': '7.7.8.1' })).status, 400)

// 5 sends per minute per sender; the limiter key does not contain the IP, and nothing but reports is in KV.
let last
for (let i = 0; i < 8; i++) last = await call('POST', '/report', { ...report, installId: 'i' + i })
assert.equal(last.status, 429)
assert.ok([...counts.keys()].every((k) => !k.includes('1.2.3.4')))
assert.ok([...store.keys()].every((k) => k.startsWith('report:')))

// Setups and votes come from another sender (the first one used up its limit above).
const from = (ip) => (method, path, body, headers = {}) => call(method, path, body, { 'cf-connecting-ip': ip, ...headers })
const s = from('5.6.7.8')
const list = { installId: 'install-a', name: 'Alarielle + heroes https://spam.example', shownAs: 'Velvet', far: 'turn 160', notes: 'Fine.\u0007',
  base: 'readman-alarielle-early', playAs: ['Alarielle'], game: '9.0.4', entries: [{ pack: 'a.pack', mod: 'll-1' }, { pack: 'b.pack', mod: 'steam-2', steamId: '2' }] }

// A list of catalog mods only is stored for the daily update, without links or control characters, and without an issue.
const before = issues.length
r = await s('POST', '/setup', list)
const auto = await r.json()
assert.equal(r.status, 200)
assert.match(auto.message, /within a day/)
assert.equal(issues.length, before)
const stored = JSON.parse(store.get(`setup:${auto.id}`))
assert.equal(stored.name, 'Alarielle + heroes')
assert.equal(stored.notes, 'Fine.')
assert.equal(stored.review, false)
assert.ok(!JSON.stringify(stored).includes('install-a'))

// Packs the catalog does not know (or own mods) make it an issue for a maintainer.
r = await s('POST', '/setup', { ...list, own: ['my_tweaks.pack'] })
const held = await r.json()
assert.match(held.message, /maintainer/)
assert.deepEqual(issues.at(-1).labels, ['setup'])
assert.match(issues.at(-1).body, /my_tweaks\.pack/)
assert.match(issues.at(-1).body, new RegExp(`"setupId":"${held.id}"`))
assert.match(issues.at(-1).body, /"base":"readman-alarielle-early"/) // the whole list for the review
// Where they stood in the list is kept; numbers that cannot be a place are left out.
{
  let n = 0
  const send = async (x) => { const j = await (await from(`4.4.5.${n++}`)('POST', '/setup', { ...list, ...x })).json(); const k = `setup:${j.id}`, e = JSON.parse(store.get(k)); store.delete(k); return e }
  assert.deepEqual((await send({ own: ['x.pack', 'y.pack'], ownAt: [0, 2] })).ownAt, [0, 2])
  assert.match(issues.at(-1).body, /"ownAt":\[0,2\]/)
  for (const ownAt of [[0], [2, 1], [0, 3], [0, 'x'], [-1, 0]]) assert.equal((await send({ own: ['x.pack', 'y.pack'], ownAt })).ownAt, undefined)
}
assert.equal((await s('POST', '/setup', { ...list, entries: [] })).status, 400)

// A small collection is for no character and builds on no template.
const col = await (await from('4.4.4.9')('POST', '/setup', { ...list, kind: 'collection', name: 'Compendium in Chinese', theme: 'x' })).json()
const stCol = JSON.parse(store.get(`setup:${col.id}`))
assert.equal(stCol.kind, 'collection')
assert.deepEqual([stCol.base, stCol.playAs, stCol.theme], [undefined, [], undefined])
assert.match(col.message, /your collection/)
assert.equal(stored.kind, undefined)
const odd = await (await from('4.4.4.9')('POST', '/setup', { ...list, kind: 'other' })).json()
assert.equal(JSON.parse(store.get(`setup:${odd.id}`)).kind, undefined)
for (const x of [col, odd]) store.delete(`setup:${x.id}`)

// A mod author's app sends their key along: the setup is theirs (the relay keeps their id, never the key); a key that
// is not known shares it as anyone's. Their key also lets them change its words from another PC.
const ak = 'wh3lmm-author-ABCD-EFGH-IJKL-MNOP-QRST'
const akHash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ak)))].map((x) => x.toString(16).padStart(2, '0')).join('')
store.set(`authorkey:${akHash}`, JSON.stringify({ author: { id: 'kerberos', names: ['Kerberos', 'Kerberos 2'] }, checked: Date.now() }))
const sa = from('4.4.4.1')
const byAuthor = await (await sa('POST', '/setup', { ...list, key: ak })).json()
const stAuthor = JSON.parse(store.get(`setup:${byAuthor.id}`))
assert.equal(stAuthor.author, 'kerberos')
assert.ok(!JSON.stringify(stAuthor).includes(ak))
store.set(`authorkey:${[...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('wh3lmm-author-ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ')))].map((x) => x.toString(16).padStart(2, '0')).join('')}`, JSON.stringify({ author: null, checked: Date.now() }))
const notAuthor = await (await sa('POST', '/setup', { ...list, key: 'wh3lmm-author-ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ' })).json()
assert.equal(JSON.parse(store.get(`setup:${notAuthor.id}`)).author, undefined)
assert.equal((await from('4.4.4.2')('POST', '/setup/edit', { id: byAuthor.id, installId: 'other-pc', key: ak, name: 'Kerberos plays Alarielle' })).status, 200)
assert.equal(JSON.parse(store.get(`setup:${byAuthor.id}`)).name, 'Kerberos plays Alarielle')
assert.equal((await from('4.4.4.2')('POST', '/setup/edit', { id: byAuthor.id, installId: 'other-pc', name: 'Nope' })).status, 400)

// One vote per install and setup: voting again replaces it; counts and reasons in the export, never install ids.
const v = from('9.9.9.9')
await v('POST', '/vote', { installId: 'install-a', setup: 'readman-alarielle-early', worked: false, reason: 'start' })
await v('POST', '/vote', { installId: 'install-a', setup: 'readman-alarielle-early', worked: true })
await v('POST', '/vote', { installId: 'install-b', setup: 'readman-alarielle-early', worked: false, reason: 'campaign' })
assert.equal((await v('POST', '/vote', { installId: 'install-c', setup: 'Bad Id!', worked: true })).status, 400)
assert.equal((await call('GET', '/votes')).status, 401)
const counted = (await (await call('GET', '/votes', null, { authorization: 'Bearer export' })).json()).votes
assert.deepEqual(counted['readman-alarielle-early'], { up: 1, down: 1, reasons: { campaign: 1 } })
const shared = (await (await call('GET', '/setups', null, { authorization: 'Bearer export' })).json()).setups
assert.equal(shared.length, 4) // two from anyone, one by a mod author, one with a key nobody knows
assert.ok([...store.keys()].every((k) => !k.includes('install-')))

// ♥ Recommend: one heart per install and mod, taken back with on: false; the export has counts, no install ids.
const hv = from('9.9.9.8')
const hw = from('9.9.9.7')
await hv('POST', '/mod/vote', { installId: 'install-a', mod: 'll-42028', on: true })
await hv('POST', '/mod/vote', { installId: 'install-a', mod: 'll-42028', on: true })
await hv('POST', '/mod/vote', { installId: 'install-b', mod: 'll-42028', on: true })
await hv('POST', '/mod/vote', { installId: 'install-c', mod: 'steam-3841499543', on: true })
await hv('POST', '/mod/vote', { installId: 'install-c', mod: 'steam-3841499543', on: false })
assert.equal((await hw('POST', '/mod/vote', { installId: 'install-c', mod: 'Bad Mod!', on: true })).status, 400)
assert.equal((await hw('POST', '/mod/vote', { installId: 'install-c', mod: 'll-1', on: 'yes' })).status, 400)
const hearts = (await (await call('GET', '/votes', null, { authorization: 'Bearer export' })).json()).hearts
assert.deepEqual(hearts, { 'll-42028': 2 })
assert.ok([...store.keys()].every((k) => !k.includes('install-')))
// "Delete my data" takes this install's hearts away too.
assert.equal((await hw('POST', '/stats/delete', { installId: 'install-a' })).status, 200)
assert.deepEqual((await (await call('GET', '/votes', null, { authorization: 'Bearer export' })).json()).hearts, { 'll-42028': 1 })

// Only the install that shared a setup can change its words; links go as everywhere.
const e = from('8.8.8.8')
r = await e('POST', '/setup/edit', { id: auto.id, installId: 'install-b', name: 'Taken over' })
assert.equal(r.status, 400)
assert.match((await r.json()).message, /Only the app that shared/)
r = await e('POST', '/setup/edit', { id: auto.id, installId: 'install-a', name: 'Alarielle + heroes, v2', notes: 'Now with Lyra. https://x.example', far: 'turn 200' })
assert.equal(r.status, 200)
const edited = JSON.parse(store.get(`setup:${auto.id}`))
assert.equal(edited.name, 'Alarielle + heroes, v2')
assert.equal(edited.notes, 'Now with Lyra.')
assert.equal(edited.far, 'turn 200')
assert.ok(edited.edited)
assert.equal((await e('POST', '/setup/edit', { id: 'ffffffffffff', installId: 'install-a', name: 'x' })).status, 400)

// A profile made from a setup counts once per install; the export has the counts, no install ids.
const u = from('6.6.6.6')
await u('POST', '/use', { installId: 'install-a', setup: `community-${auto.id}` })
await u('POST', '/use', { installId: 'install-a', setup: `community-${auto.id}` })
await u('POST', '/use', { installId: 'install-b', setup: `community-${auto.id}` })
assert.equal((await u('POST', '/use', { installId: 'install-c', setup: 'Bad Id!' })).status, 400)
const uses = (await (await call('GET', '/votes', null, { authorization: 'Bearer export' })).json()).uses
assert.deepEqual(uses, { [`community-${auto.id}`]: 2 })
assert.ok([...store.keys()].every((k) => !k.includes('install-')))

// One flag per install and rule; all flags on a rule are one issue; a mention cannot notify anyone.
const rule = 'conflict|mod:a|mod:b'
const f = from('7.7.7.7')
const flagged = { rule, title: 'A and B', says: 'They conflict.', source: 'Discord post', why: 'works', far: 'A long campaign', order: 'A above B', game: '9.0.5' }
const created = issues.length
r = await f('POST', '/flag', { ...flagged, installId: 'install-a', text: 'Works for me @someone `x`', link: 'https://discord.com/channels/1/2/3' })
assert.equal(r.status, 200)
assert.equal(issues.length, created + 1)
assert.deepEqual(issues.at(-1).labels, ['flag'])
assert.equal(issues.at(-1).title, 'Flag: A and B')
assert.match(issues.at(-1).body, /"type":"flag"/)
assert.ok(issues.at(-1).body.includes('@\u200bsomeone'))
assert.ok(!issues.at(-1).body.includes('`x`'))
await f('POST', '/flag', { ...flagged, installId: 'install-a', text: 'Changed my mind on the wording' })
await f('POST', '/flag', { ...flagged, installId: 'install-b', text: 'Same here' })
assert.equal(issues.length, created + 3)
assert.equal(issues.at(-1).method, 'PATCH')
assert.match(issues.at(-1).body, /Players \(2\)/)
const g = from('7.7.7.8')
assert.equal((await g('POST', '/flag', { ...flagged, installId: 'install-b', rule: 'nonsense', text: 'x' })).status, 400)
const h = from('7.7.7.9')
assert.equal((await h('POST', '/flag', { ...flagged, installId: 'install-e', rule: 'looks|mod:ll-42028|Alarielle', text: 'x' })).status, 200)
assert.equal((await h('POST', '/flag', { ...flagged, installId: 'install-f', rule: 'onlyfor|mod:dc-dust-atb-play-as-miao-override', text: 'x' })).status, 200) // a play-as pack's character
await h('POST', '/flag', { rule: 'onlyfor|mod:dc-dust-atb-play-as-miao-override', installId: 'install-f', withdraw: true })
await h('POST', '/flag', { rule: 'looks|mod:ll-42028|Alarielle', installId: 'install-e', withdraw: true })
assert.equal((await g('POST', '/flag', { ...flagged, installId: 'install-b', text: '' })).status, 400)
assert.equal((await call('GET', '/flags')).status, 401)
const flagCount = async () => (await (await call('GET', '/flags', null, { authorization: 'Bearer export' })).json()).flags
assert.deepEqual(await flagCount(), { [rule]: 2 })
// Taking a flag back; after a decision (issue closed) a new flag opens a new issue with only what came later.
await g('POST', '/flag', { rule, installId: 'install-b', withdraw: true })
assert.deepEqual(await flagCount(), { [rule]: 1 })
await new Promise((r) => setTimeout(r, 5))
Object.assign(github, { state: 'closed', closed_at: new Date().toISOString() })
await new Promise((r) => setTimeout(r, 5))
await g('POST', '/flag', { ...flagged, installId: 'install-d', text: 'After the decision' })
assert.equal(issues.at(-1).method, 'POST')
assert.ok(issues.at(-1).body.includes('After the decision'))
assert.ok(!issues.at(-1).body.includes('Changed my mind'))
assert.ok([...store.keys()].every((k) => !k.includes('install-')))
// Hints: stored with a hash of the install only, filed as an issue, voted once per install, changed or deleted by the writer only.
const t1 = from('6.6.6.1'), t2 = from('6.6.6.2'), t3 = from('6.6.6.3')
const hintIssues = issues.length
r = await t1('POST', '/hint', { installId: 'install-t', mod: 'nx-22', kind: 'setting', setting: { key: 'gfx_unit_quality', min: 3 }, text: 'Minotaurs broke until I set Unit Detail to Ultra, see https://spam.example @someone' })
const sentHint = await r.json()
assert.equal(r.status, 200)
assert.match(sentHint.id, /^[a-f0-9]{12}$/)
assert.equal(issues.length, hintIssues + 1)
assert.deepEqual(issues.at(-1).labels, ['hint'])
const block = JSON.parse(/```json\n(.*)\n```/.exec(issues.at(-1).body)[1])
assert.deepEqual(block.setting, { key: 'gfx_unit_quality', min: 3 })
assert.ok(!block.text.includes('spam.example'))
assert.ok(!block.text.includes('@someone'))
assert.equal((await t1('POST', '/hint', { installId: 'install-t', mod: 'nx-22', kind: 'setting', setting: { key: 'gfx_anything', min: 9 }, text: 'some long enough text' })).status, 400)
assert.equal((await t1('POST', '/hint', { installId: 'install-t', mod: 'nx-22', kind: 'general', text: 'short' })).status, 400)
await t2('POST', '/hint/vote', { installId: 'install-u', hint: sentHint.id, vote: 'up' })
await t2('POST', '/hint/vote', { installId: 'install-u', hint: sentHint.id, vote: 'down' })
await t3('POST', '/hint/vote', { installId: 'install-v', hint: sentHint.id, vote: 'report' })
await t3('POST', '/hint/vote', { installId: 'install-w', hint: sentHint.id, vote: 'up' })
await t3('POST', '/hint/vote', { installId: 'install-w', hint: sentHint.id, vote: 'none' })
const hints = async () => (await (await call('GET', '/hints', null, { authorization: 'Bearer export' })).json()).hints
let exported = await hints()
assert.equal(exported.length, 1)
assert.deepEqual([exported[0].up, exported[0].down, exported[0].reports], [0, 1, 1])
assert.equal(exported[0].by, undefined)
assert.equal((await call('GET', '/hints')).status, 401)
assert.equal((await t2('POST', '/hint/edit', { installId: 'install-u', id: sentHint.id, text: 'Hijacked hint text here' })).status, 400)
assert.equal((await t1('POST', '/hint/edit', { installId: 'install-t', id: sentHint.id, text: 'Unit Detail on Ultra fixed my minotaurs.' })).status, 200)
exported = await hints()
assert.equal(exported[0].text, 'Unit Detail on Ultra fixed my minotaurs.')
assert.ok(exported[0].edited)
assert.equal((await t1('POST', '/hint/edit', { installId: 'install-t', id: sentHint.id, remove: true })).status, 200)
assert.equal((await hints()).length, 0)
assert.equal(issues.at(-1).state, 'closed')
assert.ok([...store.keys()].every((k) => !k.includes('install-')))
// Translations: texts whose {placeholders} differ from the English are left out; the whole list stays in KV for the apply run.
const t4 = from('6.6.6.4')
r = await t4('POST', '/translation', { installId: 'install-x', language: 'de', name: 'Deutsch', strings: {
  'Who will you play?': 'Wen spielst du?', '{n} mods to get': '{n} Mods zu holen', 'Install {name}': 'Installieren', 'Empty': '  ', 'Line | pipe': 'Zeile | Rohr'
} })
const sentTr = await r.json()
assert.equal(r.status, 200)
assert.deepEqual(issues.at(-1).labels, ['translation'])
assert.ok(issues.at(-1).body.includes('Zeile \\| Rohr'))
const trBlock = JSON.parse(/```json\n(.*)\n```/.exec(issues.at(-1).body)[1])
assert.deepEqual([trBlock.type, trBlock.language, trBlock.count, trBlock.translationId], ['translation', 'de', 3, sentTr.id])
assert.equal((await call('GET', '/translation?id=nothex')).status, 400)
const got = (await (await call('GET', `/translation?id=${sentTr.id}`)).json()).translation
assert.deepEqual(got.strings, { 'Who will you play?': 'Wen spielst du?', '{n} mods to get': '{n} Mods zu holen', 'Line | pipe': 'Zeile | Rohr' })
assert.equal(got.by, undefined)
assert.equal((await t4('POST', '/translation', { installId: 'install-x', language: 'de; drop', name: 'X', strings: { a: 'b' } })).status, 400)
assert.equal((await t4('POST', '/translation', { installId: 'install-x', language: 'fr', name: 'Français', strings: { 'Install {name}': 'Installer' } })).status, 400)
// A name for the credit: later for what was sent before (also entries without metadata), with a send, changed, taken away.
const trJson = () => JSON.parse(/```json\n(.*)\n```/.exec(issues.at(-1).body)[1])
const t5 = from('6.6.6.5')
meta.delete(`translation:${sentTr.id}`)
r = await t5('POST', '/translation/credit', { installId: 'install-x', language: 'de', credit: ' Anna\n https://spam.example `B` ' })
assert.equal(r.status, 200)
assert.deepEqual(trJson(), { type: 'translation-credit', language: 'de', credit: "Anna 'B'", translations: [sentTr.id] })
assert.deepEqual(issues.at(-1).labels, ['translation'])
assert.equal((await t5('POST', '/translation/credit', { installId: 'install-y', language: 'de', credit: 'Thief' })).status, 400)
assert.equal((await t5('POST', '/translation/credit', { installId: 'install-x', language: 'fr', credit: 'Anna' })).status, 400)
assert.equal((await t5('POST', '/translation/credit', { installId: 'install-x', language: 'de', credit: 'https://spam.example' })).status, 400)
const t6 = from('6.6.7.1')
r = await t6('POST', '/translation', { installId: 'install-x', language: 'de', name: 'Deutsch', credit: 'Anna', strings: { Mods: 'Mods' } })
const second = (await r.json()).id
assert.equal(trJson().credit, 'Anna')
assert.deepEqual(trJson().translations.sort(), [sentTr.id, second].sort())
assert.deepEqual(meta.get(`translation:${second}`).language, 'de')
r = await t6('POST', '/translation/credit', { installId: 'install-x', language: 'de', credit: '' })
assert.equal(trJson().credit, '')
assert.deepEqual(issues.at(-1).labels, ['translation', 'accepted'])
assert.ok([...store.keys()].every((k) => !k.includes('install-')))
console.log('relay tests passed')
