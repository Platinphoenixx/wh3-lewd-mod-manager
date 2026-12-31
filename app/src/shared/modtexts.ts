import type { RuleTake } from '@catalog/schema'
import { mark } from './text'

/**
 * Translation Hub (Modding → Translations, mocks/tr1–tr3, mocks/translation-hub-konzept.md): players translate a mod's texts and share them. A
 * translation is a list per pack: text key → [text, how it was made, fingerprint of the original]. Before a start the app gives the mod's own .loc
 * files those texts in a small pack on top, the way rules change texts (main/modtexts.ts, main/modrules.ts). A line whose original has changed since
 * (the mod was updated) is left out: the game shows the new original until somebody translates it again.
 */

/** How a text was made: 1 by a person, 2 machine translated and checked by a person, 3 machine translated only; 0 not said yet (a draft). */
export type Origin = 0 | 1 | 2 | 3
export type TextLine = [text: string, origin: Origin, source: string]
export type TextLines = Record<string, Record<string, TextLine>>

/** The languages a translation can be in, with their own names (the relay knows the same codes). */
export const TEXT_LANGS: { code: string; name: string; own: string }[] = [
  { code: 'en', name: mark('English'), own: 'English' }, { code: 'de', name: mark('German'), own: 'Deutsch' }, { code: 'fr', name: mark('French'), own: 'Français' },
  { code: 'es', name: mark('Spanish'), own: 'Español' }, { code: 'it', name: mark('Italian'), own: 'Italiano' }, { code: 'pl', name: mark('Polish'), own: 'Polski' },
  { code: 'pt-BR', name: mark('Portuguese (Brazil)'), own: 'Português (Brasil)' }, { code: 'ru', name: mark('Russian'), own: 'Русский' }, { code: 'cs', name: mark('Czech'), own: 'Čeština' },
  { code: 'tr', name: mark('Turkish'), own: 'Türkçe' }, { code: 'zh-CN', name: mark('Chinese (Simplified)'), own: '简体中文' }, { code: 'zh-TW', name: mark('Chinese (Traditional)'), own: '繁體中文' },
  { code: 'ko', name: mark('Korean'), own: '한국어' }, { code: 'ja', name: mark('Japanese'), own: '日本語' }
]
export const langOf = (code: string) => TEXT_LANGS.find((l) => l.code === code)
/**
 * The language a mod's own texts are written in, by their script: Chinese, Japanese, Korean, Russian, else Latin letters (taken as English). Undefined when
 * no script stands out (mixed, or almost no text). The catalog does not tag every mod's language (Slaanesh Expedition, Generic Framework).
 */
export function scriptLang(texts: string[]): string | undefined {
  const n = { 'zh-CN': 0, ja: 0, ko: 0, ru: 0, en: 0 }
  let all = 0
  for (const t of texts) {
    const x = t.replace(/\[\[[^\]]*\]\]|\{\{[^}]*\}\}|%[+-]?n%?/g, '')
    if (!x.trim()) continue
    all++
    if (/[\u3040-\u30ff]/.test(x)) n.ja++
    else if (/[\u3400-\u9fff]/.test(x)) n['zh-CN']++
    else if (/[\uac00-\ud7af]/.test(x)) n.ko++
    else if (/[\u0400-\u04ff]/.test(x)) n.ru++
    else if (/[a-z]{3}/i.test(x)) n.en++
  }
  const [lang, count] = Object.entries(n).sort((a, b) => b[1] - a[1])[0]
  return all >= 5 && count / all >= 0.6 ? lang : undefined
}

/** The catalog's language tags as language codes. */
export const TAG_LANG: Record<string, string> = { english: 'en', german: 'de', french: 'fr', spanish: 'es', italian: 'it', polish: 'pl', portuguese: 'pt-BR', russian: 'ru', czech: 'cs', turkish: 'tr', chinese: 'zh-CN', korean: 'ko', japanese: 'ja' }
/** The language a catalog mod is written in: its tag, else English (as nearly all are). */
export const modLang = (tags: string[]): string => TAG_LANG[tags.find((x) => TAG_LANG[x] && x !== 'english') ?? ''] ?? 'en'

/** A shared translation as the relay lists it (GET /modtext/index), without its lines. */
export interface ModTextInfo {
  id: string
  /** The mod's key: mod:<catalog id>, steamId:<item> or pack:<file>. */
  mod: string
  modName: string
  lang: string
  by: string
  at: string
  lines: number
  /** How many texts the mod had when it was shared. */
  total: number
  origin: { person: number; checked: number; machine: number }
  packs: string[]
  votes: { good: number; mistakes: number; machine: number }
  /** Who helped through suggestions its translator took over. */
  helpers?: string[]
  /** Suggestions waiting for its translator. */
  suggestions?: number
}

/** A suggestion to somebody else's translation, as its translator (or a maintainer) sees it. */
export interface TextSuggestion { sid: string; by: string; at: string; count: number; lines: TextLines }
/** What became of one's own suggestion. */
export interface MySuggestion { sid: string; id: string; at: string; count: number; status: 'open' | 'taken' | 'declined'; decided?: string; mod: string; modName: string; lang: string; to: string }

/** A translation on this PC, shared or not (userData/mod-texts/drafts). `use`: its maker plays with it. */
export interface TextDraft {
  mod: string
  modName: string
  lang: string
  lines: TextLines
  by?: string
  shared?: string
  sharedAt?: string
  use?: boolean
  updated: string
  /** A suggestion to somebody else's translation (its id): `lines` holds only what is changed. */
  suggestTo?: string
  /** Whose translation it is. */
  toBy?: string
}

/** A text of the mod as its pack has it. */
export interface SourceText { pack: string; file: string; key: string; text: string }

/** The fingerprint of an original text (FNV-1a over its UTF-16 units): a translation made from another text no longer fits. */
export function sourceHash(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0 }
  return h.toString(16).padStart(8, '0')
}

const TOKEN = /\[\[\/?[a-z_]+(?::[^\]]*)?\]\]|\{\{[^}]*\}\}|%[+-]?n%?|%s|%d|\\n|\\t/gi
/** The parts of a text the game fills in or reads as markup: colour tags, links to other texts, numbers. */
export const tokensOf = (text: string): string[] => [...text.matchAll(TOKEN)].map((m) => m[0]).sort()

/** What a translation lacks or has too many of compared with its original; empty when it keeps them all. */
export function tokenProblem(original: string, translated: string): { missing: string[]; extra: string[] } {
  const a = tokensOf(original), b = tokensOf(translated)
  const left = [...b]
  const missing = a.filter((x) => { const i = left.indexOf(x); if (i < 0) return true; left.splice(i, 1); return false })
  return { missing: [...new Set(missing)], extra: [...new Set(left)] }
}

export type Area = 'events' | 'missions' | 'effects' | 'buildings' | 'units' | 'characters' | 'other'
export const AREAS: Area[] = ['events', 'missions', 'effects', 'buildings', 'units', 'characters', 'other']

/** Where a text belongs, by its key (the table it names) and, failing that, by its file. */
export function areaOf(key: string, file = ''): Area {
  const k = key.toLowerCase()
  if (/^(dilemmas|incidents|cdir_events|event_feed|message_event)/.test(k)) return 'events'
  if (/^(missions|campaign_payload|quests|mission_)/.test(k)) return 'missions'
  if (/^effects_/.test(k)) return 'effects'
  if (/^(building|settlement|landmark)/.test(k)) return 'buildings'
  if (/^(land_units|unit_|main_units|battle_entities|projectiles|unit_abilities)/.test(k)) return 'units'
  if (/^(agent|character|ancillar|names_|trait|character_skills|frontend_faction_leaders)/.test(k)) return 'characters'
  if (/dilemma|incident|event/.test(file.toLowerCase())) return 'events'
  if (/mission/.test(file.toLowerCase())) return 'missions'
  return 'other'
}

/** The parts of a scene, as the translator's list names them. */
export const PART_NAMES = [mark('Title'), mark('Text'), mark('Choice'), mark('Goal'), mark('Done')]
const PARTS: [RegExp, string, number][] = [
  [/^dilemmas_localised_title_(.+)$/i, 'Title', 0], [/^incidents_localised_title_(.+)$/i, 'Title', 0], [/^missions_localised_title_(.+)$/i, 'Title', 0],
  [/^dilemmas_localised_description_(.+)$/i, 'Text', 1], [/^incidents_localised_description_(.+)$/i, 'Text', 1], [/^missions_localised_description_(.+)$/i, 'Text', 1],
  [/^cdir_events_dilemma_choice_details_localised_choice_title_(.+?)(FIRST|SECOND|THIRD|FOURTH)$/, 'Choice', 2],
  [/^cdir_events_dilemma_choice_details_localised_choice_label_(.+?)(FIRST|SECOND|THIRD|FOURTH)$/, 'Choice', 3],
  [/^campaign_payload_ui_details_description_(.+?)(_text)?$/i, 'Goal', 4], [/^missions_localised_mission_completed_text_(.+)$/i, 'Done', 5]
]
const NTH: Record<string, number> = { FIRST: 1, SECOND: 2, THIRD: 3, FOURTH: 4 }

/** A scene: the texts of one event or mission together, in the order a player reads them; other texts stand alone. */
export function sceneOf(key: string): { scene: string; part: string; order: number } {
  for (const [re, part, order] of PARTS) {
    const m = re.exec(key)
    if (m) return { scene: m[1].toLowerCase(), part: m[2] && NTH[m[2]] ? `${part} ${NTH[m[2]]}` : part, order: order * 10 + (m[2] ? NTH[m[2]] ?? 0 : 0) }
  }
  return { scene: '', part: '', order: 0 }
}

/** A translation's line for a text: by the pack's name in any case, else from another pack of the mod with the same key (a key some editions share). */
export function lineFor(lines: TextLines, pack: string, key: string): TextLine | undefined {
  const own = (o: Record<string, TextLine> | undefined) => (o && Object.prototype.hasOwnProperty.call(o, key) ? o[key] : undefined)
  const p = pack.toLowerCase()
  for (const [f, keys] of Object.entries(lines)) if (f.toLowerCase() === p) { const l = own(keys); if (l) return l }
  for (const keys of Object.values(lines)) { const l = own(keys); if (l) return l }
  return undefined
}

/** Two sets of lines as one: packs by their name in any case, the second's texts over the first's. */
export function mergeLines(a: TextLines, b: TextLines): TextLines {
  const out: TextLines = {}
  const name = new Map<string, string>()
  for (const [f, keys] of [...Object.entries(a), ...Object.entries(b)]) {
    const n = name.get(f.toLowerCase()) ?? f
    name.set(f.toLowerCase(), n)
    out[n] = { ...out[n], ...keys }
  }
  return out
}

/** How far a translation is for the mod's texts as they are now. */
export function progressOf(lines: TextLines, source: SourceText[]): { done: number; outdated: number; missing: number; total: number; origin: Record<Origin, number> } {
  const r = { done: 0, outdated: 0, missing: 0, total: source.length, origin: { 0: 0, 1: 0, 2: 0, 3: 0 } as Record<Origin, number> }
  for (const s of source) {
    const l = lineFor(lines, s.pack, s.key)
    if (!l?.[0].trim()) r.missing++
    else if (l[2] !== sourceHash(s.text)) r.outdated++
    else { r.done++; r.origin[l[1]]++ }
  }
  return r
}

/**
 * What the game gets: per pack the texts whose original is still the one they were made from, in every file of the mod that has the key. A text that lost
 * or added markup against the original (a colour tag, a number) is left out: whoever made it, it would show wrong.
 */
export function takesFor(lines: TextLines, source: SourceText[]): RuleTake[] {
  const byPack = new Map<string, RuleTake>()
  for (const s of source) {
    const l = lineFor(lines, s.pack, s.key)
    if (!l?.[0].trim() || l[2] !== sourceHash(s.text) || l[0] === s.text) continue
    const bad = tokenProblem(s.text, l[0])
    if (bad.missing.length || bad.extra.length) continue
    const t = byPack.get(s.pack) ?? { pack: s.pack, set: [] }
    t.set!.push({ file: s.file, key: s.key, values: { text: l[0] } })
    byPack.set(s.pack, t)
  }
  return [...byPack.values()]
}

/** Of several translations of a mod into one language: what players liked, then the most complete, then the most written by people. */
export function bestOf(list: ModTextInfo[]): ModTextInfo | undefined {
  const score = (x: ModTextInfo) => {
    const v = x.votes, n = v.good + v.mistakes + v.machine
    const liked = n ? (v.good - v.mistakes - v.machine) / n : 0
    const share = x.lines ? (x.origin.person + x.origin.checked * 0.6) / x.lines : 0
    return liked * 2 + Math.min(1, x.lines / Math.max(1, x.total)) * 3 + share
  }
  return [...list].sort((a, b) => score(b) - score(a) || b.at.localeCompare(a.at))[0]
}

/** "by a person 70 %, machine and checked 20 %, machine 10 %": only the kinds there are. */
export function originShares(o: { person: number; checked: number; machine: number }): { person: number; checked: number; machine: number } {
  const n = o.person + o.checked + o.machine
  if (!n) return { person: 0, checked: 0, machine: 0 }
  const p = Math.round((o.person / n) * 100), c = Math.round((o.checked / n) * 100)
  return { person: p, checked: c, machine: Math.max(0, 100 - p - c) }
}

/** The lines as they are shared: every text that says how it was made; `fill` for those that do not say it yet. */
export function linesToShare(lines: TextLines, fill: Origin | null): TextLines | null {
  const out: TextLines = {}
  for (const [pack, keys] of Object.entries(lines)) {
    for (const [key, [text, origin, h]] of Object.entries(keys)) {
      if (!text.trim()) continue
      const o = origin || fill
      if (!o) return null
      ;(out[pack] ??= {})[key] = [text, o, h]
    }
  }
  return out
}

/** Players' word on a translation, when it says enough: "reads like machine translation" from three players on, more than say it is good. */
export const soundsMachine = (x: ModTextInfo): boolean => x.votes.machine >= 3 && x.votes.machine > x.votes.good && x.origin.person + x.origin.checked > x.origin.machine
