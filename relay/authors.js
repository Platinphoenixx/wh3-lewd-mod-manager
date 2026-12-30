/**
 * Mod authors as admins of their own mods (relay part).
 *
 * An author has a key. The relay never stores keys: it knows them by their SHA-256 from an open GitHub issue labelled
 * `author-key` that the repository's owner opened (the maintainer's app when inviting, or this relay after a claim, both
 * write as the owner). Closing that issue revokes the key.
 *
 *   POST /author/claim        {names}            a code to put on one of the author's mod pages (or their profile page)
 *   POST /author/claim/check  {code}             looks for the code on those pages; found → a new key (shown once)
 *   POST /author/me           {key}              who the key belongs to and which catalog mods are theirs
 *   POST /author/edit         {key, mod, ops}    a change to one of their mods → GitHub issue labelled `author`, applied
 *                                                 by the repository's workflow without review (a maintainer can undo it)
 *   POST /author/profile      {key, profile}     their page in the app (a few words, their links)
 *   POST /author/playset      {key, preset, ops} a change to a playset: everything in one they manage (Preset.managedBy), only the
 *                                                 entries of their own mods (and a note on them) in anyone else's
 *   POST /author/waiting      {key}              open flags, hints and fixes about their mods
 *   POST /author/decide       {key, issue, action, answer?}   decides one of those, as a maintainer would
 */

const NAME_MAX = 60
const KEY = /^wh3lmm-author-[A-Z0-9]{4}(-[A-Z0-9]{4}){4}$/
const CODE = /^wh3lmm-claim-[A-Z0-9]{4}-[A-Z0-9]{4}$/
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const MOD_ID = /^[a-z0-9][a-z0-9-]{1,79}$/
const STATUS = ['stable', 'beta', 'wip', 'abandoned', 'superseded']
const KINDS = ['requires', 'recommends', 'optional', 'incompatible', 'extends', 'supersedes']
const SETTINGS = { gfx_unit_quality: 3, gfx_unit_size: 3, gfx_texture_quality: 3 }
const KEY_CACHE = 600 // seconds a resolved key is trusted before the issue is looked at again

class AuthorError extends Error {}

// Letters of every script count: names written only in Chinese, Korean or fancy Unicode must stay apart.
export const norm = (s) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
const fnv = (s) => { let h = 0x811c9dc5; for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0 } return h.toString(16) }
/** An author's id: their first name in plain letters, or (a name without any) a hash of it – the same in the app's maintainer.ts. */
export const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || `author-${fnv(String(s).trim().toLowerCase())}`
const random = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => ALPHABET[b % ALPHABET.length]).join('')
const groups = (s) => s.match(/.{4}/g).join('-')
export const sha256 = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))]
  .map((b) => b.toString(16).padStart(2, '0')).join('')
const owner = (env) => (env.MAINTAINER || env.REPO.split('/')[0]).toLowerCase()
const block = (body) => {
  const m = /```json\s*(\{[\s\S]*?\})\s*```/.exec(body ?? '')
  try { return m ? JSON.parse(m[1]) : null } catch { return null }
}
// Text that becomes part of a public issue: no mentions, nothing that breaks the JSON block, no control characters.
const clean = (v, max) => (typeof v === 'string' ? v : '').replace(/[\u0000-\u0009\u000b-\u001f]/g, '').replace(/`/g, "'").replace(/@/g, '@​').trim().slice(0, max)
const link = (v) => (typeof v === 'string' && /^https:\/\/[^\s"<>]{3,300}$/.test(v) ? v : null)

/** The catalog the apps read, cached for ten minutes. */
async function catalog(env) {
  const url = env.CATALOG_URL || `https://raw.githubusercontent.com/${env.REPO}/main/catalog/catalog.json`
  const cache = globalThis.caches?.default
  const hit = cache && (await cache.match(url))
  const res = hit ?? (await fetch(url))
  if (!res.ok) throw new AuthorError('The catalog could not be read; please try again later.')
  if (cache && !hit) await cache.put(url, new Response(res.clone().body, { headers: { 'cache-control': 'max-age=600' } }))
  return res.json()
}

/** Catalog mods of an author: listed under one of their names, or already marked as theirs by the build. */
export function modsOf(cat, author) {
  const names = new Set(author.names.map(norm))
  return (cat.mods ?? []).filter((m) => (m.makers ?? []).includes(author.id) || (m.authors ?? []).some((a) => names.has(norm(a))))
}

async function issues(env, github, query) {
  const res = await github(env, `/issues?${query}&per_page=100`)
  return res.ok ? res.json() : []
}

/** The author a key belongs to (null when unknown or revoked). */
export async function resolveKey(env, github, key) {
  if (typeof key !== 'string' || !KEY.test(key)) return null
  const hash = await sha256(key)
  const cached = JSON.parse((await env.REPORTS.get(`authorkey:${hash}`)) ?? 'null')
  if (cached && Date.now() - cached.checked < KEY_CACHE * 1000) return cached.author
  let author = null
  for (const i of await issues(env, github, 'labels=author-key&state=all')) {
    const b = block(i.body)
    if (b?.type !== 'author-key' || b.keyHash !== hash) continue
    if ((i.user?.login ?? '').toLowerCase() !== owner(env)) continue // only the owner can hand out keys
    author = i.state === 'open' ? { id: b.authorId, names: b.names, issue: i.number } : null
    break
  }
  await env.REPORTS.put(`authorkey:${hash}`, JSON.stringify({ author, checked: Date.now() }), { expirationTtl: 86400 })
  return author
}

async function keyed(env, github, b) {
  const author = await resolveKey(env, github, b?.key)
  if (!author) throw new AuthorError('This author key is not known or was revoked.')
  return author
}

function namesFrom(cat, raw) {
  if (!Array.isArray(raw) || !raw.length || raw.length > 5) throw new AuthorError('Which name is yours? is missing.')
  const known = new Map()
  for (const m of cat.mods ?? []) for (const a of m.authors ?? []) known.set(norm(a), a)
  const names = [...new Set(raw.map((n) => known.get(norm(n))).filter(Boolean))]
  if (names.length !== raw.length) throw new AuthorError('That name is not in the catalog.')
  return names.map((n) => n.trim().slice(0, NAME_MAX))
}

/** The pages a claim code may be put on: the catalog's pages of the author's mods and their own profile pages. */
export function claimPages(cat, names) {
  // Steam first: its pages answer a server. LoversLab and Nexus Mods usually show automatic visitors a challenge page
  // instead, so they are only tried last.
  const profiles = [], items = [], others = []
  for (const m of modsOf(cat, { id: '', names })) {
    for (const p of m.authorPages ?? []) {
      const sp = /^https:\/\/steamcommunity\.com\/(profiles\/\d+|id\/[^/?#]+)/.exec(p.url ?? '')
      if (sp) profiles.push(`https://steamcommunity.com/${sp[1]}/`) // the profile itself: its summary is where a code goes
      else if (/^https:\/\//.test(p.url ?? '')) others.push(p.url)
    }
    for (const s of m.sources?.steam ?? []) items.push(`https://steamcommunity.com/sharedfiles/filedetails/?id=${s.id}`)
    if (m.sources?.loverslab?.url) others.push(m.sources.loverslab.url)
    if (m.sources?.nexus?.url) others.push(m.sources.nexus.url)
  }
  return [...new Set([...profiles, ...items, ...others])]
}

export async function claim(request, env) {
  const b = await request.json()
  const names = namesFrom(await catalog(env), b.names)
  const code = `wh3lmm-claim-${groups(random(8))}`
  await env.REPORTS.put(`authorclaim:${code}`, JSON.stringify({ names, at: new Date().toISOString() }), { expirationTtl: 14 * 86400 })
  return { ok: true, code, message: 'Put this code on one of your mod pages, then check.' }
}

export async function claimCheck(request, env, github) {
  const b = await request.json()
  if (typeof b.code !== 'string' || !CODE.test(b.code)) throw new AuthorError('Unknown code.')
  const raw = await env.REPORTS.get(`authorclaim:${b.code}`)
  if (!raw) throw new AuthorError('This code is not known (any more); ask for a new one.')
  const { names } = JSON.parse(raw)
  const pages = claimPages(await catalog(env), names).slice(0, 30)
  let proof = null
  for (const url of pages) {
    const res = await fetch(url, {
      headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36' },
      signal: AbortSignal.timeout?.(8000)
    }).catch(() => null)
    if (res?.ok && (await res.text()).includes(b.code)) { proof = url; break }
  }
  if (!proof) return { ok: false, found: false, pages, message: 'The code was not found yet. Put it in your Steam profile’s summary or a public Workshop item. LoversLab and Nexus Mods pages and adult Workshop items usually cannot be read by the app; if your mods are only there, ask for an invite instead.' }
  const key = `wh3lmm-author-${groups(random(20))}`
  const author = await issueKey(env, github, names, await sha256(key), `claimed: code found on ${proof}`)
  await env.REPORTS.delete(`authorclaim:${b.code}`)
  return { ok: true, found: true, key, author, message: 'Found – you are now the author of your mods in the app. Keep the key: it is shown only once.' }
}

/** Opens the `author-key` issue for a key (as the repository's owner, through the relay's token). */
async function issueKey(env, github, names, keyHash, how) {
  const authorId = slug(names[0])
  const body = [
    `**Mod author:** ${names.map((n) => clean(n, NAME_MAX)).join(' / ')}`, `**How:** ${clean(how, 400)}`, '',
    'This issue holds the author key (as a hash). Close it to revoke the key; the app then shows their changes as before, but they cannot make new ones.', '',
    '```json', JSON.stringify({ type: 'author-key', authorId, names, keyHash, how: how.startsWith('claimed') ? 'claimed' : 'invited' }), '```'
  ].join('\n')
  const res = await github(env, '/issues', { method: 'POST', body: JSON.stringify({ title: `Mod author: ${names[0]}`.slice(0, 200), body, labels: ['author-key'] }) })
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`)
  return { id: authorId, names }
}

export async function me(request, env, github) {
  const author = await keyed(env, github, await request.json())
  return { ok: true, author: { id: author.id, names: author.names }, mods: modsOf(await catalog(env), author).map((m) => m.id) }
}

/** Checks one change and returns it as stored: only fields an author may set, in the shapes the build expects. */
export function checkOp(op, ownMods) {
  if (!op || typeof op !== 'object') throw new AuthorError('Unknown change.')
  if (op.set) {
    const { field, value } = op.set
    const strings = (v, n, len) => Array.isArray(v) && v.length <= n && v.every((s) => typeof s === 'string' && s.trim() && s.length <= len)
    const ok = {
      summary: () => typeof value === 'string' && value.trim().length >= 10 && value.length <= 600,
      description: () => typeof value === 'string' && value.length <= 6000,
      status: () => STATUS.includes(value),
      knownIssues: () => strings(value, 40, 600),
      installNotes: () => strings(value, 30, 600),
      // The characters a play-as pack of theirs is for (Mod.onlyFor); an empty list takes the mark away.
      onlyFor: () => Array.isArray(value) && value.length <= 4 && value.every((s) => typeof s === 'string' && s.trim().length >= 2 && s.length <= 60),
      gameSettings: () => Array.isArray(value) && value.length <= 3 && value.every((g) => g?.key in SETTINGS && Number.isInteger(g.min) && g.min >= 0 && g.min <= SETTINGS[g.key] && typeof g.reason === 'string' && g.reason.length <= 300),
      images: () => Array.isArray(value) && value.length <= 12 && value.every((u) => link(u)),
      // Only for a mod the start page leads with (Mod.featured.headline; checked in `edit`): its title and text there.
      headline: () => typeof value?.title === 'string' && value.title.trim().length >= 3 && value.title.length <= 60 && typeof value.text === 'string' && value.text.trim().length >= 10 && value.text.length <= 240,
      support: () => Array.isArray(value) && value.length <= 8 && value.every((s) => typeof s?.platform === 'string' && s.platform.length <= 40 && link(s.url)),
      credits: () => Array.isArray(value) && value.length <= 12 && value.every((p) => typeof p?.name === 'string' && p.name.trim() && p.name.length <= NAME_MAX && typeof p.role === 'string' && p.role.trim() && p.role.length <= 40 && (p.url === undefined || link(p.url))),
      packs: () => Array.isArray(value) && value.length >= 1 && value.length <= 60 && value.every((p) => typeof p?.file === 'string' && /^[^\\/:*?"<>|]{1,200}\.pack$/i.test(p.file)
        && (p.exclusiveGroup === undefined || (typeof p.exclusiveGroup === 'string' && p.exclusiveGroup.length <= 40)) && (p.note === undefined || (typeof p.note === 'string' && p.note.length <= 300)))
    }[field]
    if (!ok || !ok()) throw new AuthorError(`The new ${field ?? 'value'} is not valid.`)
    const v = field === 'packs'
      ? value.map((p) => ({ file: p.file, ...(p.optional ? { optional: true } : {}), ...(p.exclusiveGroup ? { exclusiveGroup: p.exclusiveGroup } : {}), ...(p.note ? { note: clean(p.note, 300) } : {}) }))
      : typeof value === 'string' ? clean(value, field === 'description' ? 6000 : 600)
      : field === 'knownIssues' || field === 'installNotes' ? value.map((s) => clean(s, 600))
      : field === 'onlyFor' ? value.map((s) => clean(s, 60))
      : field === 'gameSettings' ? value.map((g) => ({ key: g.key, min: g.min, reason: clean(g.reason, 300) }))
      : field === 'credits' ? value.map((p) => ({ name: clean(p.name, NAME_MAX), role: clean(p.role, 40), ...(p.url ? { url: link(p.url) } : {}) }))
      : field === 'headline' ? { title: clean(value.title, 60), text: clean(value.text, 240) }
      : field === 'support' ? value.map((s) => ({ platform: clean(s.platform, 40), url: link(s.url) }))
      : value
    // The warnings the author saw: ones the catalog adds later (players' reports) are kept next to theirs.
    const before = (field === 'knownIssues' || field === 'installNotes') && strings(op.set.before ?? [], 80, 600) ? { before: op.set.before } : {}
    return { set: { field, value: v, ...before } }
  }
  const target = (t) => (t && typeof t.mod === 'string' && MOD_ID.test(t.mod) ? { mod: t.mod } : t && typeof t.external === 'string' && MOD_ID.test(t.external) ? { external: t.external } : t && /^\d{6,12}$/.test(t.steamId ?? '') ? { steamId: t.steamId } : null)
  if (op.addRelation || op.removeRelation) {
    const r = op.addRelation ?? op.removeRelation
    const t = target(r.target)
    if (!KINDS.includes(r.kind) || !t) throw new AuthorError('Unknown requirement or conflict.')
    if (op.removeRelation) return { removeRelation: { kind: r.kind, target: t } }
    return { addRelation: { kind: r.kind, target: t, ...(r.note ? { note: clean(r.note, 400) } : {}), ...(typeof r.pack === 'string' && r.pack.length <= 200 ? { pack: r.pack } : {}) } }
  }
  if (op.loadOrder) {
    const { side, target: raw, remove } = op.loadOrder
    const t = target(raw)
    if (!['above', 'below'].includes(side) || !t) throw new AuthorError('Unknown load-order rule.')
    return { loadOrder: { side, target: t, ...(remove ? { remove: true } : {}), ...(op.loadOrder.note ? { note: clean(op.loadOrder.note, 300) } : {}) } }
  }
  if (op.currentPacks === true) return { currentPacks: true }
  if (op.answer) {
    // A quick question the catalog asked about the mod (Mod.questions): yes, no or "I don't know".
    const { question, value } = op.answer
    if (typeof question !== 'string' || !/^q-[a-f0-9]{10}$/.test(question) || !['yes', 'no', 'unknown'].includes(value)) throw new AuthorError('Unknown answer.')
    return { answer: { question, value } }
  }
  if (op.update) {
    const u = op.update
    if (!link(u.link)) throw new AuthorError('The link to the new version is missing.')
    return { update: { link: u.link, ...(u.version ? { version: clean(u.version, 40) } : {}), ...(u.note ? { note: clean(u.note, 600) } : {}),
      ...(typeof u.works === 'string' && /^\d{1,2}\.\d{1,2}(\.\d{1,2})?$/.test(u.works) ? { works: u.works } : {}) } }
  }
  throw new AuthorError('Unknown change.')
}

function describe(op) {
  if (op.set) return `${op.set.field} → ${typeof op.set.value === 'string' ? op.set.value.slice(0, 200) : JSON.stringify(op.set.value).slice(0, 200)}`
  if (op.addRelation) return `adds: ${op.addRelation.kind} ${JSON.stringify(op.addRelation.target)}${op.addRelation.note ? ` – ${op.addRelation.note}` : ''}`
  if (op.removeRelation) return `removes: ${op.removeRelation.kind} ${JSON.stringify(op.removeRelation.target)}`
  if (op.loadOrder) return `${op.loadOrder.remove ? 'drops' : 'sets'} load order: ${op.loadOrder.side} ${JSON.stringify(op.loadOrder.target)}`
  if (op.currentPacks) return 'uses its current files in every playset'
  if (op.answer) return `answers ${op.answer.question}: ${op.answer.value}`
  if (op.update) return `new version${op.update.version ? ` ${op.update.version}` : ''}: ${op.update.link}${op.update.works ? ` (works with game ${op.update.works})` : ''}`
  return ''
}

export async function edit(request, env, github) {
  const b = await request.json()
  const author = await keyed(env, github, b)
  const cat = await catalog(env)
  const own = modsOf(cat, author)
  const mod = own.find((m) => m.id === b.mod)
  if (!mod) throw new AuthorError('This mod is not one of yours in the catalog.')
  if (!Array.isArray(b.ops) || !b.ops.length || b.ops.length > 30) throw new AuthorError('Nothing to change.')
  const ops = b.ops.map((o) => checkOp(o, own))
  for (const o of ops) {
    if (o.set?.field === 'headline' && !mod.featured?.headline) throw new AuthorError('The start page does not lead with this mod.')
    if (o.answer && !(mod.questions ?? []).some((q) => q.id === o.answer.question)) throw new AuthorError('This question is not asked (any more).')
  }
  const why = clean(b.note, 600)
  const body = [
    `**${author.names[0]}** changes **${clean(mod.name, 200)}** (\`${mod.id}\`) as its author:`, '',
    ...ops.map((o) => `- ${clean(describe(o), 600)}`), ...(why ? ['', `Why: ${why}`] : []), '',
    'Applied to the catalog without review. To undo it, close this issue as not planned.', '',
    '```json', JSON.stringify({ type: 'author', authorId: author.id, mod: mod.id, ops, ...(why ? { note: why } : {}) }), '```'
  ].join('\n')
  const res = await github(env, '/issues', { method: 'POST', body: JSON.stringify({ title: `Author: ${mod.name}`.slice(0, 200), body, labels: ['author'] }) })
  if (!res.ok) return { ok: false, message: 'The catalog repository did not accept it; please try again later.', status: 502 }
  const issue = await res.json()
  return { ok: true, url: issue.html_url, message: 'Saved – it reaches every player with the next catalog update.' }
}

const target = (t) => (t && typeof t.mod === 'string' && MOD_ID.test(t.mod) ? { mod: t.mod } : t && typeof t.external === 'string' && MOD_ID.test(t.external) ? { external: t.external } : t && /^\d{6,12}$/.test(t.steamId ?? '') ? { steamId: t.steamId } : null)
const PACK = /^[^\\/:*?"<>|]{1,200}$/

/** Checks one change to a playset; `full` = the author manages it, else only their own mods' entries. */
export function checkPlaysetOp(op, full, ownIds) {
  const needFull = () => { if (!full) throw new AuthorError('You can change only the entries of your own mods in this playset.') }
  if (!op || typeof op !== 'object') throw new AuthorError('Unknown change.')
  if (op.setEntries) {
    needFull()
    if (!Array.isArray(op.setEntries) || !op.setEntries.length || op.setEntries.length > 400) throw new AuthorError('The load order is empty or too long.')
    return { setEntries: op.setEntries.map((e) => {
      if (typeof e?.pack !== 'string' || !PACK.test(e.pack)) throw new AuthorError('A pack name is not valid.')
      const t = e.target ? target(e.target) : null
      return { pack: e.pack, ...(t ? { target: t } : {}), from: e.from === 'steam' ? 'steam' : 'download', ...(/^\d{6,12}$/.test(e.steamId ?? '') ? { steamId: e.steamId } : {}) }
    }) }
  }
  for (const [field, needNote] of [['setRecommends', false], ['setAvoid', true]]) {
    if (op[field]) {
      needFull()
      if (!Array.isArray(op[field]) || op[field].length > 100) throw new AuthorError('Too many entries.')
      return { [field]: op[field].map((r) => {
        const t = target(r?.target)
        const note = clean(r?.note, 300)
        if (!t || (needNote && !note)) throw new AuthorError(needNote ? 'Say why players should leave it out.' : 'Unknown mod.')
        return { target: t, ...(note ? { note } : {}) }
      }) }
    }
  }
  if (op.setTips) {
    needFull()
    if (!Array.isArray(op.setTips) || op.setTips.length > 20) throw new AuthorError('Too many notes.')
    return { setTips: op.setTips.map((x) => {
      const t = target(x?.target)
      const text = clean(x?.text, 400)
      if (!t || !text) throw new AuthorError('A note needs its mod and a few words.')
      return { target: t, text }
    }) }
  }
  if (typeof op.setDescription === 'string') {
    needFull()
    return { setDescription: clean(op.setDescription, 6000) }
  }
  if (op.setLook) {
    // How the playset presents itself: its name, the line on its size card, its points, its picture, and "play it as it is first".
    needFull()
    const l = op.setLook, out = {}
    if (l.name !== undefined) { out.name = clean(l.name, 80); if (out.name.length < 3) throw new AuthorError('The playset needs a name.') }
    if (l.pitch !== undefined) out.pitch = clean(l.pitch, 160)
    if (l.highlights !== undefined) {
      if (!Array.isArray(l.highlights) || l.highlights.length > 5) throw new AuthorError('At most five points.')
      out.highlights = l.highlights.map((x) => clean(x, 160)).filter(Boolean)
    }
    if (l.picture !== undefined) {
      if (l.picture !== '' && !link(l.picture)) throw new AuthorError('The picture needs an address that starts with https://.')
      out.picture = l.picture
    }
    if (l.asIs !== undefined) out.asIs = l.asIs === true
    if (l.recommended !== undefined) out.recommended = l.recommended === true // the size the character's page recommends (official lists)
    if (!Object.keys(out).length) throw new AuthorError('Nothing to change.')
    return { setLook: out }
  }
  if (op.own) {
    const mod = op.own.mod
    if (typeof mod !== 'string' || (!full && !ownIds.has(mod))) throw new AuthorError('This is not one of your mods.')
    if (op.own.remove) return { own: { mod, remove: true } }
    if (!Array.isArray(op.own.packs) || !op.own.packs.length || op.own.packs.length > 10 || !op.own.packs.every((p) => typeof p === 'string' && PACK.test(p))) throw new AuthorError('Which files? is missing.')
    return { own: { mod, packs: op.own.packs } }
  }
  if (op.note) {
    const mod = op.note.mod
    if (typeof mod !== 'string' || (!full && !ownIds.has(mod))) throw new AuthorError('This is not one of your mods.')
    return { note: { mod, text: clean(op.note.text, 400) } }
  }
  throw new AuthorError('Unknown change.')
}

export async function playset(request, env, github) {
  const b = await request.json()
  const author = await keyed(env, github, b)
  const cat = await catalog(env)
  const preset = [...(cat.presets ?? []), ...(cat.collections ?? [])].find((p) => p.id === b.preset)
  if (!preset) throw new AuthorError('Unknown playset.')
  const full = (preset.managedBy ?? []).includes(author.id)
  const ownIds = new Set(modsOf(cat, author).map((m) => m.id))
  if (!Array.isArray(b.ops) || !b.ops.length || b.ops.length > 20) throw new AuthorError('Nothing to change.')
  const ops = b.ops.map((o) => checkPlaysetOp(o, full, ownIds))
  const why = clean(b.note, 600)
  const say = (o) => o.setEntries ? `a new list of ${o.setEntries.length} entries` : o.setRecommends ? `${o.setRecommends.length} recommended mods` : o.setAvoid ? `${o.setAvoid.length} mods to leave out`
    : o.setTips ? `${o.setTips.length} notes` : o.setDescription !== undefined ? 'a new description' : o.setLook ? `how it presents itself: ${Object.keys(o.setLook).join(', ')}` : o.own ? (o.own.remove ? `takes out ${o.own.mod}` : `${o.own.mod}: ${o.own.packs.join(', ')}`) : o.note ? `a note on ${o.note.mod}` : ''
  const body = [
    `**${author.names[0]}** changes the playset **${clean(preset.name, 200)}** (\`${preset.id}\`)${full ? ' they manage' : ' (their own entries)'}:`, '',
    ...ops.map((o) => `- ${clean(say(o), 300)}`), ...(why ? ['', `Why: ${why}`] : []), '',
    'Applied to the catalog without review; players of the playset are asked before their profiles take it over. To undo it, close this issue as not planned.', '',
    '```json', JSON.stringify({ type: 'author', authorId: author.id, preset: preset.id, ops, ...(why ? { note: why } : {}) }), '```'
  ].join('\n')
  const res = await github(env, '/issues', { method: 'POST', body: JSON.stringify({ title: `Author: playset ${preset.name}`.slice(0, 200), body, labels: ['author'] }) })
  if (!res.ok) return { ok: false, message: 'The catalog repository did not accept it; please try again later.', status: 502 }
  const issue = await res.json()
  return { ok: true, url: issue.html_url, message: 'Saved – it reaches the playset with the next catalog update; its players are asked before they take it over.' }
}

export async function profile(request, env, github) {
  const b = await request.json()
  const author = await keyed(env, github, b)
  const p = b.profile ?? {}
  const links = (Array.isArray(p.links) ? p.links : []).slice(0, 8).map((l) => ({ label: clean(l?.label, 40), url: link(l?.url) })).filter((l) => l.label && l.url)
  // Their support pages with their own titles, for all their mods; an empty list means none, a page sent without them (an older app) changes nothing.
  const support = Array.isArray(p.support) ? p.support.slice(0, 8).map((s) => ({ platform: clean(s?.platform, 40), url: link(s?.url) })).filter((s) => s.platform && s.url) : undefined
  // Their look in the app (Exalted): their picture, their banner's colour, pictures of their works for banner and gallery.
  const picture = link(p.picture)
  const color = typeof p.color === 'string' && /^#[0-9a-f]{6}$/i.test(p.color) ? p.color.toLowerCase() : undefined
  const images = (Array.isArray(p.images) ? p.images : []).map(link).filter(Boolean).slice(0, 8)
  const value = { bio: clean(p.bio, 2000), links, ...(support ? { support } : {}), ...(picture ? { picture } : {}), ...(color ? { color } : {}), ...(images.length ? { images } : {}) }
  const body = [
    `**${author.names[0]}** updates their page in the app.`, '', value.bio, '', ...links.map((l) => `- ${l.label}: ${l.url}`), ...(support ?? []).map((l) => `- ♥ ${l.platform}: ${l.url}`), '',
    '```json', JSON.stringify({ type: 'author-profile', authorId: author.id, profile: value }), '```'
  ].join('\n')
  const res = await github(env, '/issues', { method: 'POST', body: JSON.stringify({ title: `Author page: ${author.names[0]}`.slice(0, 200), body, labels: ['author'] }) })
  if (!res.ok) return { ok: false, message: 'The catalog repository did not accept it; please try again later.', status: 502 }
  return { ok: true, message: 'Saved – your page shows it with the next catalog update.' }
}

/** Whether an open flag, hint or fix issue is about one of these mods (and which). */
function concerns(i, ids) {
  const b = block(i.body)
  if (!b) return null
  if (b.type === 'flag') {
    const hit = [...ids].find((id) => b.rule.split('|').some((p) => p === id || p === `mod:${id}`))
    return hit ? { kind: 'flag', mod: hit, rule: b.rule, title: b.title, says: b.says, reports: (b.reports ?? []).length } : null
  }
  if ((b.type === 'hint' || b.type === 'fix') && ids.has(b.modId)) return { kind: b.type, mod: b.modId, text: (b.text ?? b.title ?? '').slice(0, 300) }
  return null
}

export async function waiting(request, env, github) {
  const author = await keyed(env, github, await request.json())
  const ids = new Set(modsOf(await catalog(env), author).map((m) => m.id))
  const items = []
  for (const label of ['flag', 'hint', 'fix']) {
    for (const i of await issues(env, github, `labels=${label}&state=open`)) {
      if ((i.labels ?? []).some((l) => l.name === 'accepted')) continue
      const c = concerns(i, ids)
      if (c) items.push({ issue: i.number, url: i.html_url, ...c })
    }
  }
  return { ok: true, items }
}

export async function decide(request, env, github) {
  const b = await request.json()
  const author = await keyed(env, github, b)
  if (!Number.isInteger(b.issue)) throw new AuthorError('Which one? is missing.')
  const res = await github(env, `/issues/${b.issue}`)
  const i = res.ok ? await res.json() : null
  if (!i || i.state !== 'open') throw new AuthorError('This one is decided already.')
  const ids = new Set(modsOf(await catalog(env), author).map((m) => m.id))
  const c = concerns(i, ids)
  if (!c) throw new AuthorError('This is not about one of your mods.')
  const by = `${author.names[0]} (the mod's author)`
  const answer = clean(b.answer, 1500)
  if (c.kind === 'flag') {
    if (!['keep', 'change', 'retire'].includes(b.action)) throw new AuthorError('Keep, change or retire?')
    if (b.action !== 'retire' && !answer) throw new AuthorError('A few words for the players are missing.')
    const data = { ...block(i.body), decision: b.action, ...(answer ? { answer } : {}), by: `author:${author.id}` }
    const body = i.body.replace(/```json\s*\{[\s\S]*?\}\s*```/, '```json\n' + JSON.stringify(data) + '\n```')
    await github(env, `/issues/${i.number}`, { method: 'PATCH', body: JSON.stringify({ body }) })
    await github(env, `/issues/${i.number}/comments`, { method: 'POST', body: JSON.stringify({ body: `Decided by ${by}: **${b.action}**${answer ? ` – ${answer}` : ''}` }) })
    await github(env, `/issues/${i.number}/labels`, { method: 'POST', body: JSON.stringify({ labels: ['accepted'] }) })
    return { ok: true, message: 'Decided – the catalog follows with its next update.' }
  }
  if (!['accept', 'hide'].includes(b.action)) throw new AuthorError('Accept or hide?')
  await github(env, `/issues/${i.number}/comments`, { method: 'POST', body: JSON.stringify({ body: `${b.action === 'accept' ? 'Accepted' : 'Hidden'} by ${by}.${answer ? ` ${answer}` : ''}` }) })
  if (b.action === 'accept') await github(env, `/issues/${i.number}/labels`, { method: 'POST', body: JSON.stringify({ labels: ['accepted'] }) })
  else await github(env, `/issues/${i.number}`, { method: 'PATCH', body: JSON.stringify({ state: 'closed', state_reason: 'not_planned' }) })
  return { ok: true, message: b.action === 'accept' ? 'Accepted – it shows as checked with the next update.' : 'Hidden – it leaves the app with the next update.' }
}

export { AuthorError }
