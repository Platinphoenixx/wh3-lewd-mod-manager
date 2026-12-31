import type { CommunityRule, Mod, ModRule, RuleMod, RuleSet, RuleTake } from '@catalog/schema'

/**
 * Rules for mods that do not go together as they are (Modding → Recipes → Rules; mocks/ru1–ru4): "when these mods are loaded together, take
 * these files or rows out of that pack", or give single values of its rows another one. A rule holds only names and the values its maker typed, nothing of a mod. No pack is changed: before a start the app loads what the
 * game would take without them in a small pack of its own on top (main/modrules.ts).
 */

/**
 * Who may make and share rules: everyone since 2026-12-31 (first only mod authors with a key). A rule without a key behind it is offered to players,
 * never switched on by itself (`ruleState`). The relay has the same switch (relay/modrules.js).
 */
export const RULES_FOR_ALL = true

export type { CommunityRule, ModRule, RuleMod, RuleRows, RuleSet, RuleTake } from '@catalog/schema'

/** On this PC only (userData/my-rules.json). `shared`: the id it has in the catalog. */
export interface MyRule extends ModRule {
  shared?: string
  url?: string
  /** The day it reached the main menu as it is now. */
  tested?: string
  /** It applies to the player's own playsets. */
  use?: boolean
}

export const RULE_LIMITS = { mods: 12, packs: 12, files: 4000, rows: 6000, bytes: 400_000 }

/** A rule as text, to hand it to somebody before it is shared; and back. Null when the text is none. */
export const ruleAsText = (r: ModRule): string => JSON.stringify({ wh3lmmRule: 1, when: r.when, take: r.take, ...(r.solves ? { solves: true } : {}), what: r.what, by: r.by }, null, 1)
export function ruleFromText(text: string): Pick<ModRule, 'when' | 'take' | 'what' | 'by' | 'solves'> | null {
  try {
    const x = JSON.parse(text) as { wh3lmmRule?: number; when: ModRule['when']; take: RuleTake[]; what?: string; by?: string; solves?: boolean }
    const ok = x.wh3lmmRule === 1 && Array.isArray(x.when?.mods) && x.when.mods.every((m) => typeof m.key === 'string' && typeof m.name === 'string') && Array.isArray(x.take) && x.take.every((t) => /^[^\\/]+\.pack$/i.test(t.pack) && (t.set ?? []).every((s) => typeof s.file === 'string' && typeof s.key === 'string' && Object.values(s.values).every((v) => typeof v === 'string')))
    return ok && !ruleProblem(x) ? { when: x.when, take: x.take, what: String(x.what ?? ''), by: String(x.by ?? ''), ...(x.solves ? { solves: true } : {}) } : null
  } catch {
    return null
  }
}

/** What a list loads, for `rulesFor`: each mod's key with the packs that are really started. */
export interface LoadedMod { key: string; packs: { file: string; size: number }[] }

const low = (s: string) => s.toLowerCase()
/** What a start loads as `rulesFor` wants it: each pack under every key it may be named by – the mods it belongs to, its Workshop item, its file name. */
export function loadedMods(packs: { file: string; size: number; steamId?: string }[], keysOf: (p: { file: string }) => Iterable<string>): LoadedMod[] {
  const by = new Map<string, { file: string; size: number }[]>()
  for (const p of packs) for (const k of new Set([...keysOf(p), `pack:${p.file}`, ...(p.steamId ? [`steamId:${p.steamId}`] : [])])) by.set(k, [...(by.get(k) ?? []), p])
  return [...by].map(([key, l]) => ({ key, packs: l }))
}
/** The player's word on a rule; one on an earlier version of it holds on. */
export const choiceOf = (r: ModRule, choices?: Record<string, boolean>): boolean | undefined => { for (const id of [r.id, ...(r.replaced ?? [])]) if (choices?.[id] !== undefined) return choices[id]; return undefined }
/** Only for two mods, always: with a third mod or an exception the rule would not run in every list that has the two. */
export const canSolve = (w: ModRule['when']): boolean => w.mods.length === 2 && !w.any && !w.not?.length && !w.mods.some((m) => m.packs?.length)
const isMod = (m: RuleMod, l: LoadedMod) => low(m.key) === low(l.key) && (!m.packs?.length || m.packs.every((p) => l.packs.some((x) => low(x.file) === low(p.file) && x.size === p.size)))

/** The rules whose mods are loaded together here, and that find something to take out of. */
export function rulesFor<R extends ModRule>(rules: R[], loaded: LoadedMod[]): R[] {
  const packs = new Set(loaded.flatMap((l) => l.packs.map((p) => low(p.file))))
  const here = (m: RuleMod) => loaded.some((l) => isMod(m, l))
  return rules.filter((r) => (r.when.any ? r.when.mods.some(here) : r.when.mods.length > 0 && r.when.mods.every(here)) && !(r.when.not ?? []).some(here) && r.take.some((t) => packs.has(low(t.pack))))
}

/**
 * Does it apply in a playset? The player's own word first (`choice`). Without one: what they made themselves and what comes with a mod author's key
 * is on; anybody else's is offered, and each player switches it on. One most say does not work is off.
 */
export function ruleState(r: ModRule & { votes?: { up: number; down: number }; offerVotes?: { up: number; down: number } }, choice: boolean | undefined, mine: boolean): 'on' | 'off' | 'offered' {
  if (choice !== undefined) return choice ? 'on' : 'off'
  const v = r.votes ?? r.offerVotes
  if (!mine && v && v.down >= 3 && v.down > v.up) return 'off'
  if (mine || r.author) return 'on'
  // A rule nobody with a key stands for is only offered, however many say it works: a vote needs no more than a made-up install id.
  return 'offered'
}

/**
 * The catalog as shared rules leave it: two mods a rule makes go together (`solves`, made by a mod author and not voted down) are no conflict any more. Each
 * such pair names the rule instead.
 */
export function withoutSolved<C extends { mods: Mod[]; rules?: CommunityRule[] }>(catalog: C): C {
  const solved = new Set<string>()
  for (const r of catalog.rules ?? []) {
    if (!r.solves || !r.author || ruleState(r, undefined, false) !== 'on' || !canSolve(r.when)) continue
    for (const a of r.when.mods) for (const b of r.when.mods) if (a !== b) solved.add(`${a.key}|${b.key}`)
  }
  if (!solved.size) return catalog
  return { ...catalog, mods: catalog.mods.map((m) => (m.relations.some((r) => r.kind === 'incompatible' && 'mod' in r.target && solved.has(`mod:${m.id}|mod:${r.target.mod}`))
    ? { ...m, relations: m.relations.filter((r) => !(r.kind === 'incompatible' && 'mod' in r.target && solved.has(`mod:${m.id}|mod:${r.target.mod}`))) } : m)) }
}

export const ruleVoteId = (id: string): string => `rule-${id}`

export interface TakeCount { files: number; folders: number; rows: number; needs: number; values: number }
export function countTakes(take: RuleTake[]): TakeCount {
  const n = { files: 0, folders: 0, rows: 0, needs: 0, values: 0 }
  for (const t of take) {
    for (const f of t.files ?? []) f.endsWith('/') ? n.folders++ : n.files++
    for (const r of t.rows ?? []) n.rows += r.keys.length
    n.needs += t.needs?.length ?? 0
    n.values += valuesOf(t.set ?? [])
  }
  return n
}
export const isEmpty = (take: RuleTake[]): boolean => { const n = countTakes(take); return !(n.files + n.folders + n.rows + n.needs + n.values) }
const valuesOf = (set: RuleSet[]) => set.reduce((n, s) => n + Object.keys(s.values).length, 0)


/** Is this path taken out by these entries (files, or a folder above it)? */
export function takesPath(files: Iterable<string>): (path: string) => boolean {
  const exact = new Set<string>()
  const folders: string[] = []
  for (const f of files) f.endsWith('/') ? folders.push(low(f)) : exact.add(low(f))
  return (path) => { const p = low(path); return exact.has(p) || folders.some((f) => p.startsWith(f)) }
}

/**
 * Marked files as a rule keeps them: a large folder of which every file of the pack is marked becomes the folder itself, so that the rule stays short; it
 * then also holds for what an update of the mod adds there. Never a folder at the top of the pack (that would be the mod itself).
 */
export function foldFiles(marked: Iterable<string>, all: string[], from = 25): string[] {
  const set = new Set(marked)
  const total = new Map<string, number>()
  const mine = new Map<string, number>()
  const above = (p: string) => { const out: string[] = []; for (let i = p.indexOf('/'); i >= 0; i = p.indexOf('/', i + 1)) out.push(p.slice(0, i + 1)); return out }
  for (const p of all) for (const d of above(p)) { total.set(d, (total.get(d) ?? 0) + 1); if (set.has(p)) mine.set(d, (mine.get(d) ?? 0) + 1) }
  const whole = [...mine].filter(([d, n]) => n >= from && n === total.get(d) && d.split('/').length > 2).map(([d]) => d).sort((a, b) => a.length - b.length)
  const folders: string[] = []
  for (const d of whole) if (!folders.some((f) => d.startsWith(f))) folders.push(d)
  return [...folders, ...[...set].filter((p) => !folders.some((f) => p.startsWith(f)))].sort()
}

/** Kinds of files as the builder's filters name them. */
export type RuleKind = 'table' | 'text' | 'script' | 'picture' | 'model' | 'ui' | 'sound' | 'other'
export function ruleKind(path: string): RuleKind {
  const p = low(path)
  if (/^db\//.test(p)) return 'table'
  if (p.endsWith('.loc')) return 'text'
  if (p.endsWith('.lua')) return 'script'
  if (/\.(dds|png|jpg|tga)$/.test(p)) return 'picture'
  if (/\.(rigid_model_v2|variantmeshdefinition|wsmodel|material|cloth|rmv2)$/.test(p)) return 'model'
  if (p.startsWith('ui/') || /\.twui\.xml$/.test(p)) return 'ui'
  return /\.(wem|bnk)$/.test(p) ? 'sound' : 'other'
}
/** Left out, these can be replaced by an empty one: the game reads every file of their folders. Anything else is only gone when nobody names it. */
export const canBeEmpty = (path: string): boolean => ['table', 'text', 'script'].includes(ruleKind(path))

/** One search field: words (all of them), or several searches with commas between. */
export function searchFor(text: string): ((s: string) => boolean) | null {
  const alts = text.toLowerCase().split(',').map((a) => a.trim().split(/\s+/).filter(Boolean)).filter((a) => a.length)
  return alts.length ? (s) => { const x = s.toLowerCase(); return alts.some((a) => a.every((w) => x.includes(w))) } : null
}

/** One file of a pack in the builder. `others`: the packs of the list that have the same path, highest first; `game`: the game has it. */
export interface RuleFile { path: string; size: number; game?: true; others?: { pack: string; above: boolean }[] }
/** `movie`: a pack of the kind the game always loads itself; nothing can lie above it. */
export interface RuleFiles { pack: string; size: number; files: RuleFile[]; needs: string[]; movie?: true }
/**
 * A value as a table's field can hold it, or null. `kind`: the field's type as main/anytable.ts names them. Fractions may have a comma; "" is "none" where
 * the field may be missing.
 */
export function valueFor(kind: string, typed: string): string | null {
  const v = typed.trim()
  if (/[swoq]/.test(kind)) return typed.length <= 4000 && !/[\u0000-\u001f`]/.test(typed) ? typed : null
  if (kind === 'b') return v === 'yes' || v === 'no' ? v : null
  if (/[HpP]/.test(kind) && !v) return ''
  if (/[hilHpP]/.test(kind)) {
    if (!/^-?\d{1,19}$/.test(v)) return null
    const n = BigInt(v), top = 1n << (/h/i.test(kind) ? 15n : /[ip]/.test(kind) ? 31n : 63n)
    return n >= -top && n < top ? String(n) : null
  }
  if (/[fd]/.test(kind)) { const n = v.replace(',', '.'); return /^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(n) && Math.abs(Number(n)) < 3e38 ? String(Number(n)) : null }
  return /^[0-9a-f]{8}$/i.test(v) ? v.toLowerCase() : null
}

/** The rows of a table or .loc file. `kinds`: a letter per field (`valueFor`), `keys`: which fields are the key. `game`: the game's own row of that key, when it has one. */
export interface RuleTable { fields: string[]; kinds?: string; keys?: number[]; keyed: boolean; rows: { key: string; name?: string; values: string[]; game?: string[] }[]; error?: string }
/** What the checks of a rule found (main/modrules.ts `checkRule`). */
export interface RuleCheck {
  /** Marked, but no longer in the pack. */
  gone: { pack: string; path: string }[]
  /** Marked, but another mod above has it too: nothing changes. */
  idle: { pack: string; path: string; by: string }[]
  /** Only this pack has it, and it can be no empty file: the app loads a copy of the pack without it. */
  copies: { pack: string; size: number; files: string[]; needs: string[] }[]
  /** Another mod has a row with the same key in a table file the game prefers, so a changed value does not count. */
  over: { pack: string; path: string; by: string }[]
  /** Changed so that two rows of the file would have the same key. */
  twice: { pack: string; path: string }[]
  /** What counts instead ("=": a value the rule sets). */
  instead: { from: string; files: number; rows: number }[]
  /** Marked, but what counts instead holds the same: nothing changes. */
  same: { pack: string; path: string }[]
  /** Size of the small pack on top. */
  size: number
}
/** What the app can show of a file: a picture, a texture (one of its sizes, for the graphics card), or text. */
export interface RuleSide { size: number; shown?: { png: Uint8Array } | { text: string } | { dds: { format: number; w: number; h: number; data: Uint8Array } | null; w: number; h: number } }
/** A file and what counts without it. `from`: a pack, "" for the game, "-" for nothing. `idle`: `from` counts already, it loads above. */
export interface RulePreview { mine: RuleSide; instead: RuleSide & { from: string }; idle?: boolean; same?: boolean }
export interface RuleTest { ok: boolean; menu: boolean; message: string; stop?: { pack?: string; table?: string }; ranMs?: number }

/** What the relay and the build ask of a rule too; the reason when it is none. */
export function ruleProblem(r: Pick<ModRule, 'when' | 'take'>): string | null {
  if (!r.when.mods.length) return 'Choose the mods the rule is for.'
  if (isEmpty(r.take)) return 'Mark what is to be taken out.'
  const files = r.take.reduce((n, t) => n + (t.files?.length ?? 0), 0), rows = r.take.reduce((n, t) => n + (t.rows ?? []).reduce((m, x) => m + x.keys.length, 0) + valuesOf(t.set ?? []), 0)
  if (r.when.mods.length + (r.when.not?.length ?? 0) > RULE_LIMITS.mods || r.take.length > RULE_LIMITS.packs || files > RULE_LIMITS.files || rows > RULE_LIMITS.rows || JSON.stringify(r).length > RULE_LIMITS.bytes) return 'Too much is marked for one rule. Mark whole folders or a whole table instead of single files and rows.'
  return null
}
