import { plain, type ModEvent } from './events'

/**
 * What changed between two versions of a mod's pack (Modding → Compare versions), told the way a modder would: events,
 * characters and units, buildings, scripts, texts – by their names in the game, with a first draft of the changelog and what
 * to try with a running campaign. main/compare.ts reads the packs.
 */

/** The kinds of things a mod's tables name one by one. */
export type Thing = 'units' | 'characters' | 'skills' | 'traits' | 'items' | 'abilities' | 'factions' | 'buildings' | 'technologies' | 'rites' | 'missions' | 'effects'
export const THINGS: Thing[] = ['characters', 'units', 'skills', 'traits', 'items', 'abilities', 'factions', 'buildings', 'technologies', 'rites', 'missions', 'effects']

export interface PackSide {
  events: ModEvent[]
  /** Key → what its row says, by kind. */
  things: Partial<Record<Thing, Map<string, string>>>
  /** Texts by key (lower case). */
  texts: Map<string, string>
}
export interface FileChanges { added: string[]; removed: string[]; changed: string[] }

export interface Named { key: string; name: string }
export interface ThingChanges { thing: Thing; added: Named[]; removed: Named[]; changed: Named[] }
export type EventPart = 'title' | 'text' | 'picture' | 'choices' | 'next'
export interface EventChange { key: string; name: string; /** The title before, when it changed. */ was?: string; parts: EventPart[] }
/** A changed text: the words that differ, with one before them; `n` texts changed the same way. */
export interface TextChange { before: string; was: string; now: string; n: number }

export interface PackDiff {
  events: { added: Named[]; removed: Named[]; changed: EventChange[] }
  things: ThingChanges[]
  /** Texts that belong to none of the above. */
  texts: { added: number; removed: number; changed: number; changes: TextChange[] }
  scripts: FileChanges
  pictures: FileChanges
  models: FileChanges
  sounds: FileChanges
  /** Tables changed that are not told one by one, by name; and any other files. */
  tables: string[]
  other: FileChanges
  same: boolean
}

// Where the game keeps a thing's name. Buildings have one per faction: the key is the beginning.
const NAME: Record<Thing, string[]> = {
  units: ['land_units_onscreen_name_'], characters: ['agent_subtypes_onscreen_name_override_', 'land_units_onscreen_name_'], skills: ['character_skills_localised_name_'],
  traits: ['character_trait_levels_onscreen_name_'], items: ['ancillaries_onscreen_name_'], abilities: ['unit_abilities_onscreen_name_'], factions: ['factions_screen_name_'],
  buildings: ['building_culture_variants_name_'], technologies: ['technologies_onscreen_name_'], rites: ['rituals_display_name_'], missions: ['missions_localised_title_'],
  effects: ['effect_bundles_localised_title_']
}
const OPEN: Thing[] = ['buildings', 'traits'] // the text's key goes on behind the thing's
/** All beginnings of text keys that name something, to look the names up in the game's texts too. */
export const NAME_KEYS = [...new Set(Object.values(NAME).flat())]

export function nameOf(thing: Thing, key: string, texts: Map<string, string>, game?: (key: string) => string | undefined): string {
  const k = key.toLowerCase()
  for (const start of NAME[thing]) {
    let text = texts.get(start + k) ?? game?.(start + k)
    if (!text && OPEN.includes(thing)) for (const [t, v] of texts) if (v && t.startsWith(start + k)) { text = v; break }
    const name = text && plain(text.replace(/\{\{[^}]*\}\}/g, '')).split('\n')[0]
    if (name) return name
  }
  return key
}

const list = (m: Map<string, string> | undefined) => m ?? new Map<string, string>()
const links = (e: ModEvent) => JSON.stringify([e.next.filter((n) => !n.ref).map((n) => n.key), e.choices.map((c) => [c.key, c.next.filter((n) => !n.ref).map((n) => n.key), c.payloads]), e.payloads])

/** The words two texts differ in, with the word before them. Null when hardly anything is left the same. */
export function wordChange(a: string, b: string): Omit<TextChange, 'n'> | null {
  const x = plain(a).split(/\s+/), y = plain(b).split(/\s+/)
  let i = 0
  while (i < x.length && i < y.length && x[i] === y[i]) i++
  let j = 0
  while (j < x.length - i && j < y.length - i && x[x.length - 1 - j] === y[y.length - 1 - j]) j++
  const was = x.slice(i, x.length - j), now = y.slice(i, y.length - j)
  if (was.length > 8 || now.length > 8) return null
  return { before: i ? x[i - 1] : '', was: was.join(' '), now: now.join(' ') }
}

const kindOf = (p: string): 'scripts' | 'pictures' | 'models' | 'sounds' | 'other' =>
  p.endsWith('.lua') ? 'scripts' : /\.(png|jpe?g|tga)$/.test(p) || (p.startsWith('ui/') && p.endsWith('.dds')) ? 'pictures'
    : /^(variantmeshes|animations|rigidmodels)\//.test(p) || /\.(rigid_model_v2|wsmodel|variantmeshdefinition|anim|dds|material)$/.test(p) ? 'models' : /^audio\/|\.(wem|bnk)$/.test(p) ? 'sounds' : 'other'

/**
 * @param told Tables whose rows are compared one by one; a changed file of any other table is only named.
 * @param game The game's own texts, for the names of its things a mod changes.
 */
export function diffPacks(a: PackSide, b: PackSide, files: FileChanges, told: Set<string>, game?: (key: string) => string | undefined): PackDiff {
  const oldEvents = new Map(a.events.map((e) => [e.id, e])), newEvents = new Map(b.events.map((e) => [e.id, e]))
  const named = (e: ModEvent): Named => ({ key: e.key, name: plain(e.title) || e.key })
  const changed: EventChange[] = []
  for (const e of b.events) {
    const o = oldEvents.get(e.id)
    if (!o) continue
    const parts: EventPart[] = []
    if (o.title !== e.title) parts.push('title')
    if (o.text !== e.text) parts.push('text')
    if (o.image !== e.image) parts.push('picture')
    if (JSON.stringify(o.choices.map((c) => [c.key, c.label, c.text])) !== JSON.stringify(e.choices.map((c) => [c.key, c.label, c.text]))) parts.push('choices')
    if (links(o) !== links(e)) parts.push('next')
    if (parts.length) changed.push({ ...named(e), ...(o.title !== e.title ? { was: plain(o.title) } : {}), parts })
  }

  const things: ThingChanges[] = []
  for (const thing of THINGS) {
    const x = list(a.things[thing]), y = list(b.things[thing])
    const of = (key: string, side: PackSide): Named => ({ key, name: nameOf(thing, key, side.texts, game) })
    const t: ThingChanges = {
      thing, added: [...y.keys()].filter((k) => !x.has(k)).map((k) => of(k, b)), removed: [...x.keys()].filter((k) => !y.has(k)).map((k) => of(k, a)),
      changed: [...y.keys()].filter((k) => x.has(k) && x.get(k) !== y.get(k)).map((k) => of(k, b))
    }
    if (t.added.length || t.removed.length || t.changed.length) things.push(t)
  }

  // Event texts are told with their event.
  const eventText = /^(dilemmas|incidents)_|^cdir_events_dilemma_choice_details_/
  const keys = (m: Map<string, string>) => [...m.keys()].filter((k) => !eventText.test(k))
  const texts: PackDiff['texts'] = { added: keys(b.texts).filter((k) => !a.texts.has(k)).length, removed: keys(a.texts).filter((k) => !b.texts.has(k)).length, changed: 0, changes: [] }
  const seen = new Map<string, TextChange>()
  for (const k of keys(b.texts)) {
    const was = a.texts.get(k), now = b.texts.get(k)!
    if (was === undefined || was === now) continue
    texts.changed++
    const c = wordChange(was, now) ?? { before: '', was: '', now: plain(now).slice(0, 110) }
    const id = `${c.was}\n${c.now}`
    const known = seen.get(id)
    if (known) known.n++
    else if (c.was || c.now) seen.set(id, { ...c, n: 1 })
  }
  texts.changes = [...seen.values()]

  const none = (): FileChanges => ({ added: [], removed: [], changed: [] })
  const out: Record<'scripts' | 'pictures' | 'models' | 'sounds' | 'other', FileChanges> = { scripts: none(), pictures: none(), models: none(), sounds: none(), other: none() }
  const tables = new Set<string>()
  for (const what of ['added', 'removed', 'changed'] as const) {
    for (const p of files[what]) {
      if (p.startsWith('db/')) { const table = p.split('/')[1]; if (!told.has(table)) tables.add(table.replace(/_tables$/, '')) } else if (!(p.startsWith('text/') && p.endsWith('.loc'))) out[kindOf(p)][what].push(p)
    }
  }
  return {
    events: { added: b.events.filter((e) => !oldEvents.has(e.id)).map(named), removed: a.events.filter((e) => !newEvents.has(e.id)).map(named), changed },
    things, texts, ...out, tables: [...tables].sort(), same: !files.added.length && !files.removed.length && !files.changed.length
  }
}

// ---- the changelog's first draft (English, as mod pages are) ----------------------------------------------------------------

const WORD: Record<Thing, [one: string, many: string]> = {
  units: ['unit', 'units'], characters: ['character', 'characters'], skills: ['skill', 'skills'], traits: ['trait', 'traits'], items: ['item', 'items'], abilities: ['ability', 'abilities'],
  factions: ['faction', 'factions'], buildings: ['building', 'buildings'], technologies: ['technology', 'technologies'], rites: ['rite', 'rites'], missions: ['mission', 'missions'], effects: ['effect', 'effects']
}
const some = (l: Named[], max = 4) => {
  const names = [...new Set([...l].sort((a, b) => Number(a.name === a.key) - Number(b.name === b.key)).map((x) => x.name))]
  return names.length > max + 1 ? `${names.slice(0, max).join(', ')} and ${names.length - max} more` : names.join(', ')
}

/** Only what is certain from the packs: what is new, gone or rewritten – the reasons are the modder's to add. */
export function changelog(d: PackDiff): string {
  const out: string[] = []
  const word = (t: Thing, n: number) => WORD[t][n === 1 ? 0 : 1]
  if (d.events.added.length) out.push(`New ${d.events.added.length === 1 ? 'event' : 'events'}: ${some(d.events.added)}`)
  for (const t of d.things) if (t.added.length && t.thing !== 'effects') out.push(t.added.length > 6 ? `${t.added.length} new ${word(t.thing, 2)}: ${some(t.added, 3)}` : `New ${word(t.thing, t.added.length)}: ${some(t.added)}`)
  if (d.pictures.added.length) out.push(`${d.pictures.added.length} new ${d.pictures.added.length === 1 ? 'picture' : 'pictures'}`)
  const revised = d.events.changed.filter((e) => e.parts.some((p) => p !== 'title'))
  if (revised.length) out.push(`Revised ${revised.length === 1 ? 'event' : 'events'}: ${some(revised)}`)
  for (const t of d.things) if (t.changed.length && ['units', 'characters', 'items', 'abilities'].includes(t.thing)) out.push(`Changed ${word(t.thing, t.changed.length)}: ${some(t.changed)}`)
  if (d.events.removed.length) out.push(`Removed ${d.events.removed.length === 1 ? 'event' : 'events'}: ${some(d.events.removed)}`)
  for (const t of d.things) if (t.removed.length && t.thing !== 'effects') out.push(`Removed ${word(t.thing, t.removed.length)}: ${some(t.removed)}`)
  if (d.texts.changes.some((c) => c.was && c.now && c.was.split(' ').length <= 3)) out.push('Corrected texts')
  return out.map((l) => `- ${l}`).join('\n')
}

export interface SaveWarning { thing: Thing | 'events' | 'scripts'; n: number; names: string[] }
/** What a running campaign may still hold that the new version does not have any more. */
export function saveWarnings(d: PackDiff): SaveWarning[] {
  const out: SaveWarning[] = d.things.filter((t) => t.removed.length).map((t) => ({ thing: t.thing, n: t.removed.length, names: t.removed.map((x) => x.name) }))
  if (d.events.removed.length) out.push({ thing: 'events', n: d.events.removed.length, names: d.events.removed.map((x) => x.name) })
  if (d.scripts.removed.length) out.push({ thing: 'scripts', n: d.scripts.removed.length, names: d.scripts.removed.map((p) => p.split('/').pop()!) })
  return out
}

export interface PackInfo { path: string; file: string; size: number; mtime: number }
export interface CompareReport {
  old: PackInfo
  new: PackInfo
  diff: PackDiff
  /** A table from before game 9.0 in the new pack: every start stops on it. */
  stops: boolean
  /** Pictures in the new pack that name a folder of somebody's PC. */
  folders: { path: string; folder: string }[]
}
