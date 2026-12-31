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
export const LIMITS = { lines: 60000, text: 20000, stored: 1_900_000 }
const bad = (m) => { throw new TextError(m) }

async function gzip(s) {
  const out = await new Response(new Blob([s]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()
  let bin = ''
  const b = new Uint8Array(out)
  for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000))
  return btoa(bin)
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
  return { ok: true, id, message: before ? 'Updated – players get the new texts at their next start.' : 'Thank you – players who choose it get it at their next start.' }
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

async function remake(env) {
  const db = env.STATS
  const rows = (await db.prepare('SELECT id, mod, mod_name, lang, by, at, lines, total, person, checked, machine, packs FROM mod_texts WHERE withdrawn = 0 ORDER BY at DESC').all()).results
  const votes = (await db.prepare('SELECT id, verdict, COUNT(*) AS n FROM mod_text_votes GROUP BY id, verdict').all()).results
  const v = new Map()
  for (const x of votes) v.set(x.id, { ...(v.get(x.id) ?? {}), [x.verdict]: x.n })
  const list = rows.map((r) => ({
    id: r.id, mod: r.mod, modName: r.mod_name, lang: r.lang, by: r.by, at: r.at, lines: r.lines, total: r.total,
    origin: { person: r.person, checked: r.checked, machine: r.machine }, packs: JSON.parse(r.packs), votes: { good: 0, mistakes: 0, machine: 0, ...(v.get(r.id) ?? {}) }
  }))
  const out = { ok: true, at: new Date().toISOString(), list }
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
  await db.prepare('UPDATE mod_texts SET withdrawn = 1, data = ? WHERE id = ?').bind('', b.id).run()
  await db.prepare('DELETE FROM mod_text_votes WHERE id = ?').bind(b.id).run()
  await remake(env)
  return { ok: true, message: 'Taken back – it goes from players’ apps within a few hours.' }
}
