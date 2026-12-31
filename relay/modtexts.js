/**
 * Translation Hub (mocks/tr1–tr3, mocks/translation-hub-konzept.md): players translate the texts of a mod and share them. A translation is a list
 * per pack: text key → [text, how it was made, fingerprint of the original it was made from]. It holds nothing of the mod but the keys. The app
 * builds a small pack from it before a start (app/src/main/modtexts.ts). How each text was made is part of it: 1 by a person, 2 machine translated
 * and checked by a person, 3 machine translated only.
 *
 * Mods' event texts are explicit, so the texts stay here in D1 and never go to the public repository.
 *
 *   POST /modtext            {installId, mod, modName, lang, by, total, lines}  – the same install, mod and language again replaces its translation
 *   GET  /modtext?id=…       its lines (gzip, base64)
 *   GET  /modtext/index      every translation without its lines, with counts and votes (one row of D1: table snapshot, made anew on each change)
 *   POST /modtext/vote       {id, installId, verdict: good | mistakes | machine | none}
 *   POST /modtext/withdraw   {id, installId} by the install that shared it, or {id, token}: a maintainer's GitHub token (the repository's owner)
 *   POST /modtext/suggest    {id, installId, by, lines}  changed texts for somebody else's translation (one open suggestion per install and translation)
 *   POST /modtext/suggestions {id, installId | token}    the open suggestions, for its translator – or for a maintainer once they waited 30 days
 *   POST /modtext/decide     {sid, take, installId | token}  the translator (or after 30 days a maintainer) takes a suggestion over or declines it
 *   POST /modtext/mine       {installId}  what became of this install's suggestions
 */

export class TextError extends Error {}

export const LANGS = ['en', 'de', 'fr', 'es', 'it', 'pl', 'pt-BR', 'ru', 'cs', 'tr', 'zh-CN', 'zh-TW', 'ko', 'ja']
const ID = /^[a-f0-9]{12}$/
const MOD = /^(mod:[a-z0-9][a-z0-9-]{1,119}|steamId:\d{6,12}|pack:[^\\/\u0000-\u001f`]{1,150}\.pack)$/i
const PACK = /^[^\\/\u0000-\u001f`]{1,150}\.pack$/i
const KEY = /^[^\u0000-\u001f]{1,600}$/
const HASH = /^[0-9a-f]{8}$/
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/
const VERDICTS = ['good', 'mistakes', 'machine']
export const LIMITS = { lines: 60000, text: 20000, stored: 1_900_000, suggested: 5000 }
export const WAIT_DAYS = 30
const bad = (m) => { throw new TextError(m) }

async function gzip(s) {
  const out = await new Response(new Blob([s]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()
  let bin = ''
  const b = new Uint8Array(out)
  for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000))
  return btoa(bin)
}

async function gunzip(b64) {
  const bin = atob(b64)
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0))
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
}

/** The lines as sent, checked; with how many of each kind there are. */
export function cleanLines(lines) {
  if (!lines || typeof lines !== 'object' || Array.isArray(lines)) bad('The translation is not readable.')
  const out = {}
  const n = { lines: 0, person: 0, checked: 0, machine: 0 }
  for (const [pack, keys] of Object.entries(lines)) {
    if (!PACK.test(pack) || !keys || typeof keys !== 'object' || Array.isArray(keys)) bad('The translation is not readable.')
    const o = {}
    for (const [key, v] of Object.entries(keys)) {
      if (!KEY.test(key) || key === '__proto__' || !Array.isArray(v) || v.length !== 3) bad('The translation is not readable.')
      const [text, origin, h] = v
      if (typeof text !== 'string' || !text.trim() || text.length > LIMITS.text || CONTROL.test(text)) bad('The translation is not readable.')
      if (![1, 2, 3].includes(origin)) bad('Say for every text how it was made.')
      if (!HASH.test(h)) bad('The translation is not readable.')
      o[key] = [text, origin, h]
      n.lines++
      n[['', 'person', 'checked', 'machine'][origin]]++
    }
    if (Object.keys(o).length) out[pack] = o
  }
  if (!n.lines) bad('Nothing is translated yet.')
  if (n.lines > LIMITS.lines) bad('This is more text than one translation can hold.')
  return { lines: out, n }
}

export async function send(request, env, { hash, str, plain }) {
  const b = await request.json()
  const owner = await hash(env, str(b.installId, 64, 'installId'))
  if (!MOD.test(b.mod ?? '')) bad('The app does not know this mod.')
  if (!LANGS.includes(b.lang)) bad('The app does not know this language.')
  const by = plain(b.by, 40)
  if (!by) bad('Your name is missing (without links).')
  const modName = plain(b.modName, 160) || b.mod
  const total = Number.isSafeInteger(b.total) && b.total > 0 && b.total <= 200000 ? b.total : bad('The translation is not readable.')
  const { lines, n } = cleanLines(b.lines)
  const data = await gzip(JSON.stringify(lines))
  if (data.length > LIMITS.stored) bad('This is more text than one translation can hold.')
  const db = env.STATS
  const at = new Date().toISOString()
  const before = await db.prepare('SELECT id FROM mod_texts WHERE owner = ? AND mod = ? AND lang = ?').bind(owner, b.mod, b.lang).first()
  const id = before?.id ?? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
  const packs = JSON.stringify(Object.keys(lines))
  if (before) {
    await db.prepare('UPDATE mod_texts SET mod_name = ?, by = ?, at = ?, lines = ?, total = ?, person = ?, checked = ?, machine = ?, packs = ?, data = ?, withdrawn = 0 WHERE id = ?')
      .bind(modName, by, at, n.lines, total, n.person, n.checked, n.machine, packs, data, id).run()
  } else {
    await db.prepare('INSERT INTO mod_texts (id, mod, mod_name, lang, by, owner, at, lines, total, person, checked, machine, packs, data, withdrawn) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)')
      .bind(id, b.mod, modName, b.lang, by, owner, at, n.lines, total, n.person, n.checked, n.machine, packs, data).run()
  }
  await remake(env)
  return { ok: true, id, at, message: before ? 'Updated – players get the new texts at their next start.' : 'Thank you – players who choose it get it at their next start.' }
}

export async function get(env, url) {
  const id = url.searchParams.get('id') ?? ''
  if (!ID.test(id)) bad('Unknown translation.')
  const row = await env.STATS.prepare('SELECT data, at FROM mod_texts WHERE id = ? AND withdrawn = 0').bind(id).first()
  return row ? { ok: true, at: row.at, data: row.data } : { ok: false, status: 404, message: 'Not found' }
}

/** One row of D1 per request: the list as made at the last change. */
export async function index(env) {
  const row = await env.STATS.prepare("SELECT json FROM snapshot WHERE id = 'modtexts'").first()
  return row ? JSON.parse(row.json) : await remake(env)
}

/** The list as one row: read by every app every two hours. A failure here never undoes the change it follows; the list is made again with the next. */
async function remake(env) {
  try { return await remakeNow(env) } catch (e) { console.error(e); return { ok: true, at: new Date().toISOString(), list: [] } }
}
async function remakeNow(env) {
  const db = env.STATS
  const rows = (await db.prepare('SELECT id, mod, mod_name, lang, by, at, lines, total, person, checked, machine, packs, helpers, good, mistakes, machine_votes FROM mod_texts WHERE withdrawn = 0 ORDER BY at DESC').all()).results
  const open = (await db.prepare("SELECT id, COUNT(*) AS n FROM mod_text_suggestions WHERE status = 'open' GROUP BY id").all()).results
  const waiting = new Map(open.map((x) => [x.id, x.n]))
  const list = rows.map((r) => ({
    id: r.id, mod: r.mod, modName: r.mod_name, lang: r.lang, by: r.by, at: r.at, lines: r.lines, total: r.total,
    origin: { person: r.person, checked: r.checked, machine: r.machine }, packs: JSON.parse(r.packs), helpers: JSON.parse(r.helpers ?? '[]'), suggestions: waiting.get(r.id) ?? 0, votes: { good: r.good, mistakes: r.mistakes, machine: r.machine_votes }
  }))
  const out = { ok: true, at: new Date().toISOString(), list }
  if (JSON.stringify(out).length > 1_900_000) throw new Error('the list of translations is too large for one row')
  await db.prepare("INSERT INTO snapshot (id, at, json) VALUES ('modtexts', ?, ?) ON CONFLICT(id) DO UPDATE SET at = excluded.at, json = excluded.json").bind(Date.now(), JSON.stringify(out)).run()
  return out
}

export async function vote(request, env, { hash, str }) {
  const b = await request.json()
  if (!ID.test(b.id ?? '')) bad('Unknown translation.')
  if (b.verdict !== 'none' && !VERDICTS.includes(b.verdict)) bad('Unknown answer.')
  const who = await hash(env, str(b.installId, 64, 'installId'))
  const db = env.STATS
  if (!(await db.prepare('SELECT id FROM mod_texts WHERE id = ? AND withdrawn = 0').bind(b.id).first())) bad('Unknown translation.')
  const was = await db.prepare('SELECT verdict FROM mod_text_votes WHERE id = ? AND who = ?').bind(b.id, who).first()
  if ((was?.verdict ?? 'none') === b.verdict) return { ok: true }
  if (b.verdict === 'none') await db.prepare('DELETE FROM mod_text_votes WHERE id = ? AND who = ?').bind(b.id, who).run()
  else await db.prepare('INSERT INTO mod_text_votes (id, who, verdict) VALUES (?, ?, ?) ON CONFLICT(id, who) DO UPDATE SET verdict = excluded.verdict').bind(b.id, who, b.verdict).run()
  // The counts go with the translation, so the list reads no vote.
  const col = { good: 'good', mistakes: 'mistakes', machine: 'machine_votes' }
  if (was) await db.prepare(`UPDATE mod_texts SET ${col[was.verdict]} = MAX(0, ${col[was.verdict]} - 1) WHERE id = ?`).bind(b.id).run()
  if (b.verdict !== 'none') await db.prepare(`UPDATE mod_texts SET ${col[b.verdict]} = ${col[b.verdict]} + 1 WHERE id = ?`).bind(b.id).run()
  await remake(env)
  return { ok: true }
}

/** Who may take a translation out: the install that shared it, or a maintainer (a GitHub token of the repository's owner or of MAINTAINERS). */
export async function withdraw(request, env, { hash, str, githubUser }) {
  const b = await request.json()
  if (!ID.test(b.id ?? '')) bad('Unknown translation.')
  const db = env.STATS
  const row = await db.prepare('SELECT owner, withdrawn FROM mod_texts WHERE id = ?').bind(b.id).first()
  if (!row || row.withdrawn) return { ok: true, message: 'It was taken back before.' }
  let allowed = typeof b.installId === 'string' && b.installId && row.owner === (await hash(env, str(b.installId, 64, 'installId')))
  if (!allowed && typeof b.token === 'string' && b.token) {
    const login = (await githubUser(b.token))?.toLowerCase()
    const maintainers = [env.REPO.split('/')[0], ...String(env.MAINTAINERS ?? '').split(',')].map((x) => x.trim().toLowerCase()).filter(Boolean)
    allowed = !!login && maintainers.includes(login)
  }
  if (!allowed) bad('Only the app that shared it or a maintainer can take it back.')
  await db.prepare('UPDATE mod_texts SET withdrawn = 1, data = ?, good = 0, mistakes = 0, machine_votes = 0 WHERE id = ?').bind('', b.id).run()
  await db.prepare('DELETE FROM mod_text_votes WHERE id = ?').bind(b.id).run()
  await remake(env)
  return { ok: true, message: 'Taken back – it goes from players’ apps within a few hours.' }
}

/** Who asks: the translation's own install, or a maintainer (a GitHub token of the repository's owner or of MAINTAINERS). */
async function whoIs(env, b, row, { hash, str, githubUser }) {
  if (typeof b.installId === 'string' && b.installId && row && row.owner === (await hash(env, str(b.installId, 64, 'installId')))) return 'owner'
  if (typeof b.token === 'string' && b.token) {
    const login = (await githubUser(b.token))?.toLowerCase()
    const maintainers = [env.REPO.split('/')[0], ...String(env.MAINTAINERS ?? '').split(',')].map((x) => x.trim().toLowerCase()).filter(Boolean)
    if (login && maintainers.includes(login)) return 'maintainer'
  }
  return null
}
const waited = (at) => Date.now() - Date.parse(at) >= WAIT_DAYS * 86400_000

export async function suggest(request, env, { hash, str, plain }) {
  const b = await request.json()
  if (!ID.test(b.id ?? '')) bad('Unknown translation.')
  const who = await hash(env, str(b.installId, 64, 'installId'))
  const by = plain(b.by, 40)
  if (!by) bad('Your name is missing (without links).')
  const db = env.STATS
  const row = await db.prepare('SELECT owner FROM mod_texts WHERE id = ? AND withdrawn = 0').bind(b.id).first()
  if (!row) bad('Unknown translation.')
  if (row.owner === who) bad('This is your own translation: change it and share it again.')
  const { lines, n } = cleanLines(b.lines)
  if (n.lines > LIMITS.suggested) bad('This is more text than one suggestion can hold.')
  const data = await gzip(JSON.stringify(lines))
  if (data.length > LIMITS.stored) bad('This is more text than one suggestion can hold.')
  const at = new Date().toISOString()
  const before = await db.prepare("SELECT sid FROM mod_text_suggestions WHERE id = ? AND who = ? AND status = 'open'").bind(b.id, who).first()
  const sid = before?.sid ?? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
  if (before) await db.prepare('UPDATE mod_text_suggestions SET by = ?, at = ?, lines = ?, data = ? WHERE sid = ?').bind(by, at, n.lines, data, sid).run()
  else await db.prepare("INSERT INTO mod_text_suggestions (sid, id, who, by, at, lines, data, status) VALUES (?, ?, ?, ?, ?, ?, ?, 'open')").bind(sid, b.id, who, by, at, n.lines, data).run()
  await remake(env)
  return { ok: true, id: sid, message: 'Thank you – the translator sees your suggestion when they open it.' }
}

export async function suggestions(request, env, ctx) {
  const b = await request.json()
  if (!ID.test(b.id ?? '')) bad('Unknown translation.')
  const db = env.STATS
  const row = await db.prepare('SELECT owner FROM mod_texts WHERE id = ? AND withdrawn = 0').bind(b.id).first()
  const role = await whoIs(env, b, row, ctx)
  if (!role) bad('Only its translator or a maintainer sees the suggestions.')
  const all = (await db.prepare("SELECT sid, by, at, lines, data FROM mod_text_suggestions WHERE id = ? AND status = 'open' ORDER BY at").bind(b.id).all()).results
  const list = role === 'owner' ? all : all.filter((x) => waited(x.at))
  return { ok: true, list: await Promise.all(list.map(async (x) => ({ sid: x.sid, by: x.by, at: x.at, count: x.lines, lines: JSON.parse(await gunzip(x.data)) }))) }
}

export async function decide(request, env, ctx) {
  const b = await request.json()
  if (!ID.test(b.sid ?? '')) bad('Unknown suggestion.')
  const db = env.STATS
  const s = await db.prepare('SELECT * FROM mod_text_suggestions WHERE sid = ?').bind(b.sid).first()
  if (!s || s.status !== 'open') return { ok: true, message: 'It was decided before.' }
  const row = await db.prepare('SELECT * FROM mod_texts WHERE id = ? AND withdrawn = 0').bind(s.id).first()
  if (!row) bad('This translation was taken back.')
  const role = await whoIs(env, b, row, ctx)
  if (!role || (role === 'maintainer' && !waited(s.at))) bad('Only its translator decides, or a maintainer once it waited 30 days.')
  const at = new Date().toISOString()
  if (b.take === true) {
    // Packs by their name in any case: a suggestion may name one as the suggester's PC has it.
    const lines = JSON.parse(await gunzip(row.data))
    for (const [pack, keys] of Object.entries(JSON.parse(await gunzip(s.data)))) {
      const name = Object.keys(lines).find((f) => f.toLowerCase() === pack.toLowerCase()) ?? pack
      lines[name] = { ...(lines[name] ?? {}), ...keys }
    }
    const { lines: clean, n } = cleanLines(lines)
    const data = await gzip(JSON.stringify(clean))
    if (data.length > LIMITS.stored) bad('This is more text than one translation can hold.')
    const helpers = [...new Set([...JSON.parse(row.helpers ?? '[]'), s.by])].slice(0, 50)
    await db.prepare('UPDATE mod_texts SET at = ?, lines = ?, person = ?, checked = ?, machine = ?, packs = ?, data = ?, helpers = ? WHERE id = ?')
      .bind(at, n.lines, n.person, n.checked, n.machine, JSON.stringify(Object.keys(clean)), data, JSON.stringify(helpers), row.id).run()
  }
  await db.prepare('UPDATE mod_text_suggestions SET status = ?, decided = ?, data = ? WHERE sid = ?').bind(b.take === true ? 'taken' : 'declined', at, b.take === true ? '' : s.data, b.sid).run()
  await remake(env)
  return { ok: true, message: b.take === true ? 'Taken over – players get it at their next start.' : 'Declined.' }
}

export async function mine(request, env, { hash, str }) {
  const b = await request.json()
  const who = await hash(env, str(b.installId, 64, 'installId'))
  const list = (await env.STATS.prepare('SELECT s.sid, s.id, s.at, s.lines, s.status, s.decided, t.mod, t.mod_name, t.lang, t.by FROM mod_text_suggestions s JOIN mod_texts t ON t.id = s.id WHERE s.who = ? ORDER BY s.at DESC LIMIT 100').bind(who).all()).results
  return { ok: true, list: list.map((x) => ({ sid: x.sid, id: x.id, at: x.at, count: x.lines, status: x.status, decided: x.decided, mod: x.mod, modName: x.mod_name, lang: x.lang, to: x.by })) }
}
