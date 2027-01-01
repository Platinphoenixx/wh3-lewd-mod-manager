import { readdir, rm, stat, writeFile } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'
import { join } from 'node:path'
import { app, net } from 'electron'
import type { InstalledPack } from '@shared/api'
import type { ModRule } from '@shared/modrules'
import { bestOf, langOf, linesToShare, mergeLines, scriptLang, sourceHash, takesFor, type ModTextInfo, type MySuggestion, type Origin, type SourceText, type TextDraft, type TextLines, type TextSuggestion } from '@shared/modtexts'
import { openLoc, writeLoc } from './dbtable'
import { readPackFiles } from './pack'
import { readJson, writeJson } from './store'

/**
 * Translation Hub on this PC (shared/modtexts.ts): the relay's list of translations, their texts once fetched, the player's own drafts and choices,
 * and the texts a start gives the game. Everything under userData/mod-texts.
 */

const DIR = 'mod-texts'
const INDEX = `${DIR}/index.json`
const CHOICE = `${DIR}/choice.json`
const DAY_PARTS = 2 * 3600_000
const safeName = (s: string) => s.replace(/[^a-z0-9._-]+/gi, '_').slice(0, 180)
const draftFile = (mod: string, lang: string, to?: string) => `${DIR}/drafts/${safeName(`${mod}__${lang}${to ? `__${to}` : ''}`)}.json`

export interface TextCtx { relayBase(): Promise<string>; installId(): Promise<string> }

async function getJson<T>(url: string, ms = 5000): Promise<T | null> {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), ms)
  try {
    const res = await net.fetch(url, { signal: ctl.signal })
    return res.ok ? ((await res.json()) as T) : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}
async function post(ctx: TextCtx, path: string, body: object): Promise<{ ok: boolean; message: string; id?: string; at?: string }> {
  const base = await ctx.relayBase()
  if (!base) return { ok: false, message: 'Sending is not set up yet.' }
  try {
    const res = await net.fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const r = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string; id?: string; at?: string }
    return { ok: res.ok && !!r.ok, message: r.message ?? `The relay answered ${res.status}.`, ...(r.id ? { id: r.id } : {}), ...(r.at ? { at: r.at } : {}) }
  } catch (e) {
    return { ok: false, message: `Could not reach the relay: ${(e as Error).message}` }
  }
}

/** The shared translations: asked at most every two hours (or at once with `fresh`); offline the last list. */
export async function textIndex(ctx: TextCtx, fresh = false): Promise<ModTextInfo[]> {
  const saved = await readJson<{ fetched: number; list: ModTextInfo[] }>(INDEX, { fetched: 0, list: [] })
  if (!fresh && Date.now() - saved.fetched < DAY_PARTS) return saved.list
  const base = await ctx.relayBase()
  const r = base ? await getJson<{ ok: boolean; list: ModTextInfo[] }>(`${base}/modtext/index`, 4000) : null
  if (!r?.ok || !Array.isArray(r.list)) return saved.list
  await writeJson(INDEX, { fetched: Date.now(), list: r.list })
  return r.list
}

/** A shared translation's texts, fetched again when it changed since. */
async function textsOf(ctx: TextCtx, t: ModTextInfo): Promise<TextLines | null> {
  const file = `${DIR}/${safeName(t.id)}.json`
  const have = await readJson<{ at: string; lines: TextLines } | null>(file, null)
  if (have && have.at >= t.at) return have.lines
  const base = await ctx.relayBase()
  const r = base ? await getJson<{ ok: boolean; at: string; data: string }>(`${base}/modtext?id=${t.id}`) : null
  if (!r?.ok) return have?.lines ?? null
  const lines = JSON.parse(gunzipSync(Buffer.from(r.data, 'base64')).toString('utf8')) as TextLines
  await writeJson(file, { at: r.at, lines })
  return lines
}

// The texts of a pack, read once per file.
const sources = new Map<string, SourceText[]>()
async function sourceOfPack(p: { file: string; path: string }): Promise<SourceText[]> {
  const s = await stat(p.path).catch(() => null)
  if (!s) return []
  const k = `${p.path}|${s.size}|${s.mtimeMs}`
  const have = sources.get(k)
  if (have) return have
  const out: SourceText[] = []
  for (const f of await readPackFiles(p.path, (x) => x.endsWith('.loc')).catch(() => [])) {
    const loc = f.data && openLoc(f.path, f.data)
    if (loc) for (const x of loc.texts) if (x.text.trim()) out.push({ pack: p.file, file: f.path, key: x.key, text: x.text })
  }
  sources.set(k, out)
  return out
}
/** How many texts each mod's packs have (the hub lists only mods with texts of their own): counted once per file, kept in userData/mod-texts/counts.json. */
export async function textCounts(mods: { key: string; packs: { file: string; path: string }[] }[]): Promise<Record<string, number>> {
  const FILE = `${DIR}/counts.json`
  const saved = await readJson<Record<string, number>>(FILE, {})
  const next: Record<string, number> = {}
  const out: Record<string, number> = {}
  for (const m of mods) {
    let n = 0
    for (const p of m.packs) {
      const s = await stat(p.path).catch(() => null)
      if (!s) continue
      const k = `${p.path}|${s.size}|${s.mtimeMs}`
      next[k] = next[k] ?? saved[k] ?? (await sourceOfPack(p)).length
      n += next[k] // packs of one mod seldom share keys: close enough for a list
    }
    out[m.key] = n
  }
  await writeJson(FILE, next)
  return out
}

/** The texts of a mod's packs, for the translator as the first of them that has a key gives it; `all` for a start: every pack's file with the key. */
export async function sourceOf(packs: { file: string; path: string }[], all = false): Promise<SourceText[]> {
  const seen = new Set<string>()
  const out: SourceText[] = []
  for (const p of packs) for (const s of await sourceOfPack(p)) if (all || !seen.has(s.key)) { seen.add(s.key); out.push(s) }
  return out
}

// Drafts: the player's own translations, shared or not.
export async function drafts(): Promise<TextDraft[]> {
  const dir = join(app.getPath('userData'), DIR, 'drafts')
  const names = await readdir(dir).catch(() => [] as string[])
  const all = await Promise.all(names.filter((n) => n.endsWith('.json')).map((n) => readJson<TextDraft | null>(`${DIR}/drafts/${n}`, null)))
  return all.filter((d): d is TextDraft => !!d?.mod && (hasText(d) || !!d.shared)).sort((a, b) => b.updated.localeCompare(a.updated))
}
export const draftOf = (mod: string, lang: string, to?: string) => readJson<TextDraft | null>(draftFile(mod, lang, to), null)
const hasText = (d: TextDraft) => Object.values(d.lines).some((keys) => Object.values(keys).some((l) => l[0].trim()))
/** A draft with no text in it (all typed away, or only a box ticked) is no draft: it is removed, not kept and listed. */
export const saveDraft = (d: TextDraft) => (hasText(d) || d.shared ? writeJson(draftFile(d.mod, d.lang, d.suggestTo), { ...d, updated: new Date().toISOString() }) : dropDraft(d.mod, d.lang, d.suggestTo))
export const dropDraft = (mod: string, lang: string, to?: string) => rm(join(app.getPath('userData'), draftFile(mod, lang, to)), { force: true })

/** Per mod and language: the translation the player picked, or "off". */
export const textChoices = () => readJson<Record<string, string>>(CHOICE, {})
export async function chooseText(mod: string, lang: string, id: string | null): Promise<void> {
  const all = await textChoices()
  const k = `${mod}|${lang}`
  if (id === null) delete all[k]; else all[k] = id
  await writeJson(CHOICE, all)
}

/** Shares a draft; texts that do not say yet how they were made take `fill`. */
export async function shareDraft(ctx: TextCtx, mod: string, lang: string, by: string, fill: Origin | null, total: number): Promise<{ ok: boolean; message: string; id?: string }> {
  const d = await draftOf(mod, lang)
  if (!d) return { ok: false, message: 'There is nothing to share yet.' }
  const lines = linesToShare(d.lines, fill)
  if (!lines) return { ok: false, message: 'Say how the texts were made.' }
  const r = await post(ctx, '/modtext', { installId: await ctx.installId(), mod, modName: d.modName, lang, by, total, lines })
  if (r.ok && r.id) {
    // What was filled in is the draft's now too; the time is the relay's, to tell a later change there (a suggestion a maintainer took over).
    await saveDraft({ ...d, lines, by, shared: r.id, sharedAt: r.at ?? new Date().toISOString() })
    await textIndex(ctx, true)
  }
  return r
}
export async function withdrawText(ctx: TextCtx, id: string, token: string | null): Promise<{ ok: boolean; message: string }> {
  const r = await post(ctx, '/modtext/withdraw', { id, installId: await ctx.installId(), ...(token ? { token } : {}) })
  if (r.ok) {
    for (const d of await drafts()) if (d.shared === id) await saveDraft({ ...d, shared: undefined, sharedAt: undefined })
    await textIndex(ctx, true)
  }
  return r
}
export async function voteText(ctx: TextCtx, id: string, verdict: string): Promise<{ ok: boolean; message: string }> {
  const r = await post(ctx, '/modtext/vote', { id, verdict, installId: await ctx.installId() })
  const mine = await readJson<Record<string, string>>(`${DIR}/votes.json`, {})
  if (r.ok) { if (verdict === 'none') delete mine[id]; else mine[id] = verdict; await writeJson(`${DIR}/votes.json`, mine) }
  return r
}
export const myTextVotes = () => readJson<Record<string, string>>(`${DIR}/votes.json`, {})

const low = (s: string) => s.toLowerCase()

/**
 * What a start gives the game in the player's language (`lang`; '' when they turned it off): per mod of the list one translation – their own draft
 * when they play with it, the one they picked, else the best shared one – as a rule that gives the mod's .loc files those texts. A translation
 * that cannot be fetched is left out; the start never waits on it for long.
 */
export async function textRules(ctx: TextCtx, packs: InstalledPack[], lang: string, writtenIn: (mod: string) => string | undefined = () => undefined): Promise<ModRule[]> {
  if (!lang) return []
  // Of two packs with one name the first counts, as in the rule engine.
  const files = new Map<string, InstalledPack>()
  for (const p of packs) if (!files.has(low(p.file))) files.set(low(p.file), p)
  const mine = (await drafts()).filter((d) => d.lang === lang && d.use && !d.suggestTo && Object.keys(d.lines).some((f) => files.has(low(f))))
  const index = (await textIndex(ctx).catch(() => [])).filter((t) => t.lang === lang && t.packs.some((f) => files.has(low(f))))
  const choices = await textChoices()
  const byMod = new Map<string, ModTextInfo[]>()
  for (const t of index) byMod.set(t.mod, [...(byMod.get(t.mod) ?? []), t])
  const picks: { id: string; mod: string; modName: string; by: string; lines: TextLines; auto?: boolean }[] = []
  for (const d of mine) picks.push({ id: `draft-${safeName(d.mod)}`, mod: d.mod, modName: d.modName, by: d.by ?? '', lines: d.lines })
  // Fetched side by side: a slow relay delays a start once, not once per mod.
  await Promise.all([...byMod].map(async ([mod, list]) => {
    if (mine.some((d) => d.mod === mod)) return
    const chosen = choices[`${mod}|${lang}`]
    if (chosen === 'off') return
    // Into the language the mod is written in (an English mod "into English") it would only change the author's own words: only when the player picks it.
    const t = list.find((x) => x.id === chosen) ?? (writtenIn(mod) === lang ? undefined : bestOf(list))
    const lines = t && (await textsOf(ctx, t).catch(() => null))
    if (t && lines) picks.push({ id: t.id, mod, modName: t.modName, by: t.by, lines, auto: t.id !== chosen })
  }))
  const name = langOf(lang)?.name ?? lang
  const rules: ModRule[] = []
  for (const p of picks) {
    // The packs are named as the sharer had them; here they may differ in case (takesFor finds them in any case, and a key in another pack of the mod).
    const here = [...new Set(Object.keys(p.lines).map(low))].flatMap((f) => files.get(f) ?? [])
    const source = await sourceOf(here, true)
    // Not chosen by the player, into the language the mod's own texts are in: only when picked (the catalog does not tag every mod's language).
    if (p.auto && scriptLang(source.map((x) => x.text)) === lang) continue
    const take = takesFor(p.lines, source)
    if (take.length) rules.push({ id: `text-${p.id}`, when: { mods: [] }, take, what: `${name} texts of ${p.modName}`, by: p.by, at: '' })
  }
  return rules
}

/** A shared translation's lines (to suggest changes to it, or to take a maintainer's merge into one's own draft). */
export async function linesOf(ctx: TextCtx, id: string): Promise<TextLines | null> {
  const t = (await textIndex(ctx, true)).find((x) => x.id === id)
  return t ? textsOf(ctx, t) : null
}

/** Sends a suggestion draft: only the texts it changes; those that do not say yet how they were made take `fill`. */
export async function sendSuggestion(ctx: TextCtx, mod: string, lang: string, to: string, by: string, fill: Origin | null): Promise<{ ok: boolean; message: string; id?: string }> {
  const d = await draftOf(mod, lang, to)
  if (!d) return { ok: false, message: 'There is nothing to suggest yet.' }
  const lines = linesToShare(d.lines, fill)
  if (!lines) return { ok: false, message: 'Say how the texts were made.' }
  const r = await post(ctx, '/modtext/suggest', { id: to, installId: await ctx.installId(), by, lines })
  if (r.ok) await saveDraft({ ...d, lines, by, shared: r.id, sharedAt: new Date().toISOString() })
  return r
}
export async function suggestionsFor(ctx: TextCtx, id: string, token: string | null): Promise<{ ok: boolean; message?: string; list?: TextSuggestion[] }> {
  const base = await ctx.relayBase()
  if (!base) return { ok: false, message: 'Sending is not set up yet.' }
  try {
    const res = await net.fetch(`${base}/modtext/suggestions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, installId: await ctx.installId(), ...(token ? { token } : {}) }) })
    return (await res.json()) as { ok: boolean; message?: string; list?: TextSuggestion[] }
  } catch (e) {
    return { ok: false, message: `Could not reach the relay: ${(e as Error).message}` }
  }
}
/** The translator takes a suggestion over (into their own draft too) or declines it; after 30 days a maintainer may. */
export async function decideSuggestion(ctx: TextCtx, s: TextSuggestion, take: boolean, own: { mod: string; lang: string } | null, token: string | null): Promise<{ ok: boolean; message: string }> {
  const r = await post(ctx, '/modtext/decide', { sid: s.sid, take, installId: await ctx.installId(), ...(token ? { token } : {}) })
  if (r.ok && take && own) {
    const d = await draftOf(own.mod, own.lang)
    if (d) await saveDraft({ ...d, lines: mergeLines(d.lines, s.lines), sharedAt: r.at ?? new Date().toISOString() })
  }
  if (r.ok) await textIndex(ctx, true)
  return r
}
export async function mySuggestions(ctx: TextCtx): Promise<MySuggestion[]> {
  const base = await ctx.relayBase()
  if (!base) return []
  try {
    const res = await net.fetch(`${base}/modtext/mine`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ installId: await ctx.installId() }) })
    const r = (await res.json()) as { ok: boolean; list?: MySuggestion[] }
    return r.ok ? r.list ?? [] : []
  } catch {
    return []
  }
}

/** A draft as a pack of its own (for a Workshop upload): the mod's .loc files with the translated texts. */
export async function exportPack(packs: InstalledPack[], d: TextDraft, to: string): Promise<{ ok: boolean; message: string }> {
  const files = new Map(packs.map((p) => [low(p.file), p]))
  const out: { path: string; data: Buffer }[] = []
  for (const [f, keys] of Object.entries(d.lines)) {
    const p = files.get(low(f))
    if (!p) continue
    for (const x of await readPackFiles(p.path, (path) => path.endsWith('.loc'))) {
      const loc = x.data && openLoc(x.path, x.data)
      if (!loc) continue
      let changed = false
      const texts = loc.texts.map((t) => { const l = keys[t.key]; if (l?.[0].trim() && l[2] === sourceHash(t.text) && l[0] !== t.text) { changed = true; return { ...t, text: l[0] } } return t })
      if (changed) out.push({ path: x.path, data: writeLoc({ ...loc, texts }) })
    }
  }
  if (!out.length) return { ok: false, message: 'There is nothing translated to save yet.' }
  await writeFile(to, packOf(out))
  return { ok: true, message: '' }
}

/** A plain mod pack (PFH5, no time stamp) of these files. */
function packOf(files: { path: string; data: Buffer }[]): Buffer {
  const names = files.map((f) => Buffer.from(`${f.path.replace(/\//g, '\\')}\0`, 'utf8'))
  const indexSize = names.reduce((n, b) => n + 5 + b.length, 0)
  const head = Buffer.alloc(28)
  head.write('PFH5', 0, 'latin1')
  head.writeUInt32LE(3, 4)
  head.writeUInt32LE(files.length, 16)
  head.writeUInt32LE(indexSize, 20)
  const index = names.flatMap((n, i) => { const s = Buffer.alloc(5); s.writeUInt32LE(files[i].data.length); return [s, n] })
  return Buffer.concat([head, ...index, ...files.map((f) => f.data)])
}
