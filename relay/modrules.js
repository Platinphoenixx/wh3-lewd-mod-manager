/**
 * Rules for mods that do not go together as they are (Modding → Recipes → Rules): "when these mods are loaded together, take these files or rows out of
 * that pack, or change single values in it". A rule holds only names and values, nothing of a mod and nothing that could run.
 *
 *   POST /mod-rule            {when, take, solves?, what, game, key, installId, replaces?}
 *                             → kept in KV and filed as a GitHub issue (labels `recipe` and `accepted`, like a community fix: the issue stays open while
 *                               the rule is offered, closing it takes the rule out). `replaces`: the sender's own rule it takes the place of
 *   POST /mod-rule/withdraw   {id, installId, key?}
 *   GET  /mod-rule?id=…       the rule, for the run that applies it
 *
 * What a rule may hold is also checked in app/src/shared/modrules.ts (ruleProblem) and curator/mod_rules.py.
 */

export class RuleError extends Error {}

/** Open to everyone since 2026-12-31 (RULES_FOR_ALL in app/src/shared/modrules.ts, together): a rule without a mod author's key is only offered to players
 * until they say it works (ruleState). */
const FOR_ALL = true

const LIMITS = { mods: 12, packs: 12, files: 4000, rows: 6000, bytes: 400_000 }
const ID = /^[a-f0-9]{12}$/
const PACK = /^[^\\/\u0000-\u001f`]{1,150}\.pack$/i
const CONTROL = /[\u0000-\u001f`]/
const bad = (m) => { throw new RuleError(m) }
const text = (v, max) => (typeof v === 'string' && v.length <= max && !CONTROL.test(v) ? v : bad('The rule is not readable.'))
const path = (v) => (typeof v === 'string' && v.length <= 300 && v && !/[\\\u0000-\u001f`]|(^|\/)\.\.?(\/|$)|^\//.test(v) ? v : bad('The rule is not readable.'))
const list = (v, max) => (v === undefined ? [] : Array.isArray(v) && v.length <= max ? v : bad('Too much is marked for one rule. Mark whole folders or a whole table instead of single files and rows.'))

/** The parts of a rule the apps use, checked; everything else that was sent is dropped. */
export function cleanRule(b, plain) {
  const mod = (m) => {
    if (typeof m?.key !== 'string' || !/^((mod|external):[a-z0-9][a-z0-9-]{1,119}|steamId:\d{6,12}|pack:[^\\/\u0000-\u001f`]{1,150}\.pack)$/i.test(m.key)) bad('The rule names a mod the app does not know.')
    const packs = list(m.packs, 20).map((p) => (PACK.test(p?.file ?? '') && Number.isSafeInteger(p.size) && p.size > 0 ? { file: p.file, size: p.size } : bad('The rule is not readable.')))
    return { key: m.key, name: plain(m.name, 160) || m.key, ...(packs.length ? { packs } : {}) }
  }
  const mods = list(b.when?.mods, LIMITS.mods).map(mod), not = list(b.when?.not, LIMITS.mods).map(mod)
  if (!mods.length) bad('Choose the mods the rule is for.')
  let files = 0, rows = 0
  // Other values for a row: field → what its maker typed.
  const values = (v) => {
    const all = v && typeof v === 'object' && !Array.isArray(v) ? Object.entries(v) : []
    if (!all.length || all.length > 100) bad('The rule is not readable.')
    return Object.fromEntries(all.map(([f, x]) => (/^[\w&]{1,80}$/.test(f) && f !== '__proto__' ? [f, text(x, 4000)] : bad('The rule is not readable.'))))
  }
  const seen = new Set()
  const take = list(b.take, LIMITS.packs).map((t) => {
    if (!PACK.test(t?.pack ?? '') || seen.has(t.pack.toLowerCase())) bad('The rule is not readable.')
    seen.add(t.pack.toLowerCase())
    const out = { pack: t.pack }
    const f = list(t.files, LIMITS.files).map(path)
    const r = list(t.rows, 500).map((x) => ({ file: path(x?.file), keys: list(x?.keys, LIMITS.rows).map((k) => text(k, 600)) })).filter((x) => x.keys.length)
    const set = list(t.set, LIMITS.rows).map((x) => ({ file: path(x?.file), key: text(x?.key, 600), values: values(x?.values) }))
    const needs = list(t.needs, 100).map((n) => (PACK.test(n ?? '') ? n : bad('The rule is not readable.')))
    const use = Object.entries(t.use && typeof t.use === 'object' ? t.use : {}).filter(([p]) => typeof p === 'string' && p.length <= 300 && f.some((x) => x === p || (x.endsWith('/') && p.toLowerCase().startsWith(x.toLowerCase())))).map(([p, from]) => [p, from === '' || PACK.test(from ?? '') ? from : bad('The rule is not readable.')])
    files += f.length
    rows += r.reduce((n, x) => n + x.keys.length, 0) + set.reduce((n, x) => n + Object.keys(x.values).length, 0)
    if (f.length) out.files = f
    if (r.length) out.rows = r
    if (set.length) out.set = set
    if (use.length) out.use = Object.fromEntries(use)
    if (needs.length) out.needs = needs
    return out
  }).filter((t) => t.files || t.rows || t.set || t.needs)
  if (!take.length) bad('Mark what is to be taken out.')
  const rule = { when: { mods, ...(b.when.any === true ? { any: true } : {}), ...(not.length ? { not } : {}) }, take, ...(b.solves === true && mods.length === 2 && b.when.any !== true && !not.length && !mods.some((m) => m.packs) ? { solves: true } : {}) }
  if (files > LIMITS.files || rows > LIMITS.rows || JSON.stringify(rule).length > LIMITS.bytes) bad('Too much is marked for one rule. Mark whole folders or a whole table instead of single files and rows.')
  return rule
}

export async function send(request, env, { github, hash, str, plain, safe, resolveKey }) {
  const b = await request.json()
  const author = typeof b.key === 'string' && b.key ? await resolveKey(env, github, b.key) : null
  if (!FOR_ALL && !author) throw new RuleError('Only mod authors can share rules for now.')
  const rule = cleanRule(b, plain)
  const what = plain(b.what, 300), by = author ? author.names[0] : plain(b.by, 40)
  if (what.length < 8) throw new RuleError('Please say in a few words what the rule solves.')
  if (!by) throw new RuleError('Your name is missing (without links).')
  if (typeof b.game !== 'string' || !/^\d{1,2}(\.\d{1,5}){1,3}$/.test(b.game)) throw new RuleError('Test it in the game first.')
  const install = await hash(env, str(b.installId, 64, 'installId'))
  // The rule it takes the place of has to be the sender's own.
  // Its app may not know the last one (an answer that never arrived): the relay remembers which of a PC's rules became which.
  const mine = ID.test(b.local ?? '') ? `modrule-of:${install}:${b.local}` : null
  const last = (mine && (await env.REPORTS.get(mine))) || b.replaces
  const before = ID.test(last ?? '') ? JSON.parse((await env.REPORTS.get(`modrule:${last}`)) ?? 'null') : null
  if (before && !(before.install === install || (author && before.author === author.id))) throw new RuleError('Only the app that shared this rule can change it.')
  const id = crypto.randomUUID().replace(/-/g, '').slice(0, 12)
  const entry = { id, at: new Date().toISOString(), install, by, ...(author ? { author: author.id } : {}), what, game: b.game, ...rule, ...(before ? { replaced: [before.id, ...(before.replaced ?? [])].slice(0, 60) } : {}) }
  const names = (l) => l.map((m) => safe(m.name)).join(rule.when.any ? ' or ' : ' + ')
  const lines = rule.take.flatMap((t) => [`${t.pack}:`, ...(t.files ?? []).map((f) => `- ${f}${t.use?.[f] !== undefined ? ` (instead: ${t.use[f] || 'the game’s own'})` : ''}`), ...(t.rows ?? []).flatMap((r) => r.keys.map((k) => `- ${r.file} · ${k}`)), ...(t.set ?? []).flatMap((s) => Object.entries(s.values).map(([f, v]) => `- changed: ${s.file} · ${s.key} · ${f} = ${v.length > 200 ? `${v.slice(0, 200)}…` : v || '(none)'}`)), ...(t.needs ?? []).map((n) => `- required pack ${n}`)])
  const body = [
    `**Rule** by ${safe(by)}${author ? ' (mod author)' : ''}: ${safe(what)}`, '', `When loaded: ${names(rule.when.mods)}${rule.when.not ? `, but not with ${rule.when.not.map((m) => safe(m.name)).join(', ')}` : ''}. Left out or changed:`, '',
    '```text', ...lines.slice(0, 150), ...(lines.length > 150 ? [`… ${lines.length - 150} more`] : []), '```', '',
    'It is offered in the app. This issue stays open as long as it is: close it to take the rule out.', '',
    '```json', JSON.stringify({ type: 'mod-rule', ruleId: id, by: safe(by) }), '```', '', '---', '*Sent from the app without a GitHub account.*'
  ].join('\n')
  // The rule has to be there before the issue starts the run that reads it.
  await env.REPORTS.put(`modrule:${id}`, JSON.stringify(entry))
  const res = await github(env, '/issues', { method: 'POST', body: JSON.stringify({ title: `Rule: ${safe(what)}`.slice(0, 200), body, labels: ['recipe', 'accepted'] }) })
  if (!res.ok) { await env.REPORTS.delete(`modrule:${id}`); throw new RuleError('The catalog repository did not accept it; please try again later.') }
  const issue = await res.json()
  await env.REPORTS.put(`modrule:${id}`, JSON.stringify({ ...entry, issue: issue.number }))
  if (mine) await env.REPORTS.put(mine, id)
  // The new one is there: when GitHub does not close the old one's issue now, the catalog still drops it (`replaced`, curator/mod_rules.py).
  if (before) await close(env, github, before).catch(() => env.REPORTS.delete(`modrule:${before.id}`))
  return { ok: true, id, url: issue.html_url, message: 'Thank you – it applies to every player with these mods in a few minutes.' }
}

async function close(env, github, entry) {
  if (entry.issue) {
    const res = await github(env, `/issues/${entry.issue}`, { method: 'PATCH', body: JSON.stringify({ state: 'closed', state_reason: 'not_planned' }) })
    if (!res.ok) throw new RuleError('GitHub did not answer; please try again later.')
  }
  await env.REPORTS.delete(`modrule:${entry.id}`)
}

export async function withdraw(request, env, { github, hash, str, resolveKey }) {
  const b = await request.json()
  if (!ID.test(b.id ?? '')) throw new RuleError('Unknown rule.')
  const raw = await env.REPORTS.get(`modrule:${b.id}`)
  if (!raw) return { ok: true, message: 'It was taken back before.' }
  const entry = JSON.parse(raw)
  const mine = entry.install === (await hash(env, str(b.installId, 64, 'installId')))
  const theirs = !mine && entry.author && typeof b.key === 'string' && b.key && (await resolveKey(env, github, b.key))?.id === entry.author
  if (!mine && !theirs) throw new RuleError('Only the app that shared this rule can change it.')
  await close(env, github, entry)
  return { ok: true, message: 'Taken back – it goes from the app within a few hours.' }
}

/** Public by its id, which only its public issue names; without who sent it but the name they gave. */
export async function get(env, url) {
  const id = url.searchParams.get('id') ?? ''
  if (!ID.test(id)) throw new RuleError('Unknown rule.')
  const raw = await env.REPORTS.get(`modrule:${id}`)
  if (!raw) return { ok: false, status: 404, message: 'Not found' }
  const { install, ...entry } = JSON.parse(raw)
  return { ok: true, rule: entry }
}
