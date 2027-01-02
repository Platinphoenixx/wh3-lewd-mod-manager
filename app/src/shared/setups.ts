import type { Catalog, Mod, Preset } from '@catalog/schema'
import type { CatalogIndex } from './match'
import { isOwnKey, placeOwnMods, type FactsReport } from './own'
import { applyMoves } from './moves'
import { listedFiles, placeApart } from './apart'
import { activeProfile, baseKeys, candidates, conflictsIn, everythingOn, isLoose, resolveProfile, type Profile } from './profile'
import { FACTIONS, isPickOne, suggestForProfile, type PickOne, type Suggestion } from './suggest'
import type { Story } from './story'
import { say, sayN } from './text'

/**
 * The guided way in ("Play"): templates grouped by who you play – a character – or by a theme for lists about a group
 * (Daemons of Slaanesh). Per subject a few sizes to choose from, then the choices of the chosen size as steps.
 */
export interface Subject {
  kind: 'character' | 'theme'
  key: string
  name: string
  /** The characters the subject's lists are for. */
  characters: string[]
  /** For a character: other lords its lists can be played with that have no lists of their own (Azazel's lists are
   * also for Archaon, Be'lakor and a Daemon Prince), so the card names them. */
  alsoAs?: string[]
  presets: Preset[]
  /** Templates that were taken back: in no list, but the playsets on them are this character's. */
  retired?: string[]
  /** Mods whose pictures stand for the subject, best first. */
  coverMods: string[]
  /** A lord played in the game's own campaign: no mod makes the character playable, the lists are what fits them. */
  vanilla?: boolean
  /** The factions the subject's lords lead, as the app names them ("Wood Elves"). */
  factions?: string[]
  /** How much lewd content its lists bring (`depthOf`): the start page groups by it. */
  depth: Depth
}

/**
 * How far a subject's lists go, deepest first: several campaign and progression mods working together ("full"), one
 * such mod for one lord ("story"), a faction played differently without one ("faction"), the game's own campaign with
 * looks and add-ons ("looks"), no adult content ("none": not on the start page, found by searching).
 */
export type Depth = 'full' | 'story' | 'faction' | 'looks' | 'none'
export const DEPTHS: Depth[] = ['full', 'story', 'faction', 'looks']

/**
 * The depth of a subject, from what its lists hold (the community's own lists count only where nothing else exists);
 * a template's `depth` from the catalog wins.
 */
export function depthOf(s: Pick<Subject, 'kind' | 'presets' | 'vanilla'>, index: CatalogIndex): Depth {
  const set = s.presets.find((p) => p.depth)?.depth
  if (set) return set
  if (s.vanilla) return 'looks'
  const own = s.presets.filter((p) => p.origin !== 'community' && p.origin !== 'vanilla')
  const lists = own.length ? own : s.presets
  const story = new Set(lists.flatMap((p) => p.entries.flatMap((e) => e.target && 'mod' in e.target ? [e.target.mod] : []))
    .filter((id) => ['campaign', 'progression'].includes(index.mods.get(id)?.kind ?? '')))
  return story.size >= 2 ? 'full' : story.size === 1 || s.kind === 'character' ? 'story' : 'faction'
}

const letters = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '')
const STORY: Mod['kind'][] = ['progression', 'campaign', 'reskin', 'units', 'submod']

/** Canonical character names: the catalog's spellings, most common first ("Miao" → "Miao Ying", "N'kari" → "N'Kari"). */
export function characterNames(catalog: Catalog): (raw: string) => string {
  const counts = new Map<string, Map<string, number>>()
  const all = [...catalog.mods.flatMap((m) => (m.playAs ?? []).map((p) => p.character)), ...catalog.presets.flatMap((p) => p.playAs)]
  for (const raw of all) for (const c of raw.split(/\s*[/,]\s*/).map((x) => x.replace(/\s*\(.*\)$/, '').trim())) {
    if (!c || /^(any|all)\b/i.test(c)) continue
    const m = counts.get(letters(c)) ?? new Map<string, number>()
    counts.set(letters(c), m.set(c, (m.get(c) ?? 0) + 1))
  }
  const total = (k: string) => [...(counts.get(k)?.values() ?? [])].reduce((a, b) => a + b, 0)
  const spelling = (k: string) => [...counts.get(k)!].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)[0][0]
  return (raw) => {
    const k = letters(raw.replace(/\s*\(.*\)$/, ''))
    // Names where one starts with the other are the same character ("Miao" / "Miao Ying", "Valkia" / "Valkia the
    // Bloody"); the one the catalog uses most wins.
    const related = [...counts.keys()].filter((o) => o === k || (Math.min(o.length, k.length) >= 4 && (o.startsWith(k) || k.startsWith(o))))
    const key = related.sort((a, b) => total(b) - total(a))[0]
    return key ? spelling(key) : raw
  }
}

export function subjectsOf(catalog: Catalog, index: CatalogIndex): Subject[] {
  const canon = characterNames(catalog)
  const subjects = new Map<string, Subject>()
  for (const p of catalog.presets) {
    if (p.retired) continue
    const chars = [...new Set(p.playAs.map(canon))]
    const kind = p.theme ? 'theme' : 'character'
    const name = p.theme ?? chars[0] ?? p.name
    const key = `${kind}:${letters(name)}`
    const s = subjects.get(key) ?? { kind, key, name, characters: [], presets: [], coverMods: [], depth: 'story' as Depth }
    s.presets.push(p)
    s.characters = [...new Set([...s.characters, ...(kind === 'character' ? [name] : chars)])]
    s.factions = [...new Set([...(s.factions ?? []), ...(p.factions ?? []).map((f) => FACTIONS[f.toLowerCase()] ?? f)])]
    subjects.set(key, s)
  }
  // A template that was taken back is offered nowhere, but the playsets on it are still this character's.
  for (const p of catalog.presets) {
    const s = p.retired && p.retiredAs?.length ? subjects.get(`character:${letters(canon(p.retiredAs[0]))}`) : undefined
    if (s) s.retired = [...(s.retired ?? []), p.id]
  }
  // Lords a character's lists also play who have no subject of their own: named on the character's card.
  const own = new Set([...subjects.values()].filter((s) => s.kind === 'character').map((s) => s.name))
  for (const s of subjects.values()) {
    if (s.kind !== 'character') continue
    const also = [...new Set(s.presets.filter((p) => p.origin !== 'community').flatMap((p) => p.playAs.map(canon)))]
      .filter((c) => !own.has(c) && !/^(any|all)\b/i.test(c))
    if (also.length) s.alsoAs = also
  }
  // Only lists that need no campaign mod: a lord a mod also makes playable is no vanilla subject.
  for (const s of subjects.values()) s.vanilla = s.presets.some((p) => p.origin === 'vanilla') && s.presets.every((p) => p.origin === 'vanilla' || p.origin === 'community')
  for (const s of subjects.values()) s.depth = depthOf(s, index)
  // A picture per subject: a mod about the character (progression and campaign first), else the lists' covers;
  // a picture another subject already shows is used only when nothing else is left.
  const used = new Set<string>()
  const cover = (m?: Mod) => m?.images?.find((i) => i.kind === 'cover')?.url ?? m?.images?.[0]?.url
  const list = [...subjects.values()].sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name))
  // The story mod a theme of its own is built on (Lewd Stories: one such mod): its pictures stand for that theme, so a
  // character the mod can also be played as takes them only after her own (Khalida's Corruption leads with Azazel).
  const themeOwn = new Map<string, string>()
  for (const s of subjects.values()) if (s.kind === 'theme' && s.depth === 'story') for (const p of s.presets) if (p.origin !== 'community') for (const e of p.entries) {
    const id = e.target && 'mod' in e.target ? e.target.mod : undefined
    if (id && ['campaign', 'progression'].includes(index.mods.get(id)?.kind ?? '')) themeOwn.set(id, s.key)
  }
  // Characters pick their picture first: a theme can do with another of its characters' mods.
  for (const s of [...list].sort((a, b) => Number(a.kind === 'theme') - Number(b.kind === 'theme'))) {
    // For a theme: mods about its characters, those its lists use first.
    const inLists = new Set(s.presets.flatMap((p) => p.entries.flatMap((e) => (e.target && 'mod' in e.target ? [e.target.mod] : []))))
    // A mod about fewer other characters says more (Khalida's campaign lists five lords it can be played with).
    const charsOf = (m: Mod) => new Set([...(m.playAs ?? []).flatMap((p) => p.character.split(/\s*[/,]\s*/)).map(canon), ...m.tags.map(canon)]
      .filter((c) => c !== '' && c[0] === c[0].toUpperCase()))
    const outside = (m: Mod) => [...charsOf(m)].filter((c) => !s.characters.includes(c)).length
    const about = catalog.mods
      .filter((m) => !['superseded', 'abandoned'].includes(m.status ?? '') && !m.tags.includes('general') && cover(m) &&
        [...charsOf(m)].some((c) => s.characters.includes(c)))
      .sort((a, b) => {
        const listed = Number(inLists.has(b.id)) - Number(inLists.has(a.id))
        // The character is the mod's lead (first playable character) – not one of five lords it can also be played with.
        const lead = (m: Mod) => Number(!!m.playAs?.[0] && canon(m.playAs[0].character.split(/\s*[/,]\s*/)[0]) === s.name)
        // A character: the mods she leads, then her lists' story mods. A theme: the mods about its characters alone first.
        const leadStory = (m: Mod) => lead(m) * Number(rank(m) <= 2) // her own campaign, progression or reskin
        const elsewhere = (m: Mod) => Number(!!themeOwn.get(m.id) && themeOwn.get(m.id) !== s.key)
        const order = s.kind === 'character'
          ? [elsewhere(a) - elsewhere(b), leadStory(b) - leadStory(a), rank(a) - rank(b), listed, outside(a) - outside(b)]
          : [outside(a) - outside(b), listed, rank(a) - rank(b)]
        return order.find((x) => x !== 0) ?? (b.images?.length ?? 0) - (a.images?.length ?? 0)
      })
    const fromLists = s.presets.flatMap((p) => p.coverMods ?? []).map((id) => index.mods.get(id)).filter((m): m is Mod => !!m && !!cover(m))
    const ordered = [...new Set([...about, ...fromLists])]
    const fresh = ordered.filter((m) => !used.has(cover(m)!))
    s.coverMods = [...fresh, ...ordered.filter((m) => used.has(cover(m)!))].map((m) => m.id)
    if (fresh[0]) used.add(cover(fresh[0])!)
  }
  return list
}

/** Whose playset it is: the character or theme of the template it builds on, or whom an own (imported) list plays (`Profile.playAs`). */
export function subjectOf(subjects: Subject[], profile: Pick<Profile, 'presetId' | 'playAs'>): Subject | undefined {
  const who = profile.playAs?.[0]
  const plays = (s: Subject) => s.presets.some((p) => p.origin !== 'community' && p.playAs[0] === who)
  return subjects.find((s) => s.presets.some((p) => p.id === profile.presetId) || s.retired?.includes(profile.presetId))
    ?? (who ? subjects.find((s) => s.name === who) ?? subjects.find(plays) ?? subjects.find((s) => s.characters.includes(who)) : undefined)
}

const rank = (m: Mod) => { const i = STORY.indexOf(m.kind); return i < 0 ? STORY.length : i }
/** Subjects with tested lists first, then guides, then lists built from a mod page. */
const score = (s: Subject) => s.presets.reduce((n, p) => n + (p.origin === 'tested' ? 100 : p.origin === 'guide' ? 10 : 1), 0)

export type TierId = 'essentials' | 'full' | 'extended' | 'everything' | 'community' | 'official'

export interface Tier {
  id: TierId
  name: string
  /** The size's English name: a playset's stored name uses it, so names stay the same in every language and when shared. */
  en?: string
  preset: Preset
  /** Switched-on mods on top of the template. */
  extras: string[]
  /** Mods in the profile, dependencies included. */
  size: number
  lines: string[]
  /** What vouches for it, in a few words. */
  proof: string
  /** The list was played or launch-tested as it is. */
  tested: boolean
  recommended: boolean
}

const fresh: Pick<Profile, 'extras' | 'removed'> = { extras: [], removed: [] }
const SUGGESTED = 10 // per column, as the editor's "Add the suggested"

function firstSentence(text?: string): string | undefined {
  const t = text?.replace(/[*_]/g, '').split(/\n\n/)[0]
  return t?.match(/^.*?[.!?](\s|$)/)?.[0].trim() ?? t
}

function proofOf(p: Preset): string {
  const launch = p.launchTest?.result === 'main menu' ? say('launch-tested with game {game}', { game: p.launchTest.game }) : ''
  const origin = say(p.origin === 'tested' ? 'Played as it is by its author' : p.origin === 'guide' ? (p.managedBy?.length ? "From its author's guide" : 'From a community guide') : p.origin === 'vanilla' ? "The game's own campaign" : 'Built from the mod page')
  return [origin, launch].filter(Boolean).join(' · ')
}

/** Singles (not pick-one) suggested for a template: lewd and general, best first. */
export function suggestedFor(catalog: Catalog, index: CatalogIndex, preset: Preset, profile = fresh) {
  const s = suggestForProfile(catalog, index, preset, profile, candidates(catalog, index, preset, profile))
  const singles = (l: typeof s.lewd) => l.filter((e): e is Suggestion => !isPickOne(e))
  return { lewd: singles(s.lewd), general: singles(s.general), picks: [...s.lewd, ...s.general].filter(isPickOne) }
}

const FOREIGN = ['chinese', 'korean', 'russian']

/**
 * The mods of a size plus the catalog's English translations of those written in another language (the app and its
 * lists are English): Lin's Summon Servant comes with the Lin AllInOne translation, not with Chinese texts.
 */
export function withEnglish(catalog: Catalog, index: CatalogIndex, preset: Preset, keys: string[]): string[] {
  const has = new Set([...baseKeys(preset), ...keys])
  const foreign = (id: string) => has.has(`mod:${id}`) && !!index.mods.get(id)?.tags.some((t) => FOREIGN.includes(t.toLowerCase()))
  const texts = catalog.mods.filter((t) => t.kind === 'translation' && !has.has(`mod:${t.id}`) && !['abandoned', 'superseded'].includes(t.status ?? '')
    && t.tags.some((x) => x.toLowerCase() === 'english') && t.relations.some((r) => r.kind === 'extends' && 'mod' in r.target && foreign(r.target.mod)))
  return [...keys, ...texts.map((t) => `mod:${t.id}`)]
}

export function tiersFor(catalog: Catalog, index: CatalogIndex, subject: Subject): Tier[] {
  const by = (o: Preset['origin']) => subject.presets.filter((p) => p.origin === o)
  const size = (p: Preset, extras: string[]) => resolveProfile(catalog, index, p, { extras, removed: [] }).entries.length
  const largest = (ps: Preset[]) => [...ps].sort((a, b) => b.entries.length - a.entries.length)[0]
  const smallest = (ps: Preset[]) => [...ps].sort((a, b) => a.entries.length - b.entries.length)[0]
  const full = largest(by('tested').filter((p) => p.phase !== 'late'))
  const essentials = smallest([...by('guide'), ...by('derived')].filter((p) => !full || p.entries.length < full.entries.length))
  const vanilla = by('vanilla')[0]
  const base = full ?? essentials ?? vanilla ?? subject.presets[0]
  const tiers: Tier[] = []
  // A lord in the game's own campaign: the smallest size is just the looks (chosen on the way), nothing else.
  if (vanilla && base === vanilla) {
    tiers.push({ id: 'essentials', name: say('Looks'), en: 'Looks', preset: vanilla, extras: [], size: 0,
      lines: [say("The game's own campaign"), say("{name}'s look and the army's look, one choice each", { name: subject.name })],
      proof: say('Nothing else changes'), tested: false, recommended: false })
  }
  // What a size is, in the setup's own words, stands before what the app would say about it.
  const lines = (p: Preset) => (p.highlights?.length ? p.highlights.slice(0, 3) : [firstSentence(p.description) ?? p.name])
  if (essentials) {
    tiers.push({ id: 'essentials', name: say('Essentials'), en: 'Essentials', preset: essentials, extras: [], size: size(essentials, []), lines: lines(essentials),
      proof: proofOf(essentials), tested: !!essentials.launchTest, recommended: !full })
  }
  if (full) {
    tiers.push({ id: 'full', name: say('Full campaign'), en: 'Full campaign', preset: full, extras: [], size: size(full, []),
      lines: full.pitch ? [full.pitch, ...lines(full).slice(0, 2)] : essentials ? [say(essentials.entries.length < full.entries.length ? 'More than Essentials: the list as its author plays it' : 'More than the guide: the list as its author plays it'), ...lines(full).slice(0, 2)] : lines(full),
      proof: proofOf(full), tested: true, recommended: true })
  }
  const s = suggestedFor(catalog, index, base)
  // Each suggestion fits the list; together some may not (two that exclude each other): the better one stays.
  const together = (xs: Suggestion[]) => xs.reduce<Suggestion[]>((kept, x) => {
    const keys = [...kept.map((k) => k.key), x.key]
    return resolveProfile(catalog, index, base, { extras: keys, removed: [] }).conflicts.length ? kept : [...kept, x]
  }, [])
  // The Looks size has one choice for the lord and one for the army: at most that many mods.
  const looksTier = tiers.find((t) => t.id === 'essentials' && t.preset === vanilla)
  if (looksTier) looksTier.size = s.picks.filter((g) => {
    return g.army ? g.army.split(', ').some((f) => subject.factions?.includes(f)) : subject.characters.includes(g.look ?? '')
  }).length
  // What merely works with every faction (an all-faction hero, loading screens) fills the sizes of a lord in the game's
  // own campaign, which has no list of its own; a setup's sizes stay what its community plays, and the editor offers the rest.
  // Nor one that does not work with an option of a choice (Female Auxiliaries with Endo's Combined pack): it would take
  // that option away instead of leaving the choice to the player.
  const optionKeys = s.picks.flatMap((g) => g.pick.map((x) => x.key))
  const clashesWithOption = (x: Suggestion) => conflictsIn(index, [x.key, ...optionKeys]).some((c) => c.a === x.key || c.b === x.key)
  // A mod the catalog keeps for the editor's suggestions (`Mod.suggestOnly`: gameplay changes a player adds by choice) is in no size.
  // A theme built on one story (Khalida's Corruption) takes in nobody else's campaign by itself: that is another playset.
  const isStory = (k: string) => { const m = index.mods.get(k.slice(4)); return m?.kind === 'campaign' && !!m.playAs?.length }
  const ownStory = new Set(resolveProfile(catalog, index, base, fresh).entries.map((e) => e.key))
  const otherStory = (x: Suggestion) => subject.kind === 'theme' && subject.depth === 'story' &&
    resolveProfile(catalog, index, base, { extras: [x.key], removed: [] }).entries.some((e) => isStory(e.key) && !ownStory.has(e.key))
  const sized = (x: Suggestion) => !x.mod.suggestOnly && !otherStory(x)
  s.lewd = together(s.lewd.filter((x) => sized(x) && (base === vanilla || !x.anyFaction) && !(x.anyFaction && clashesWithOption(x))))
  s.general = together(s.general.filter(sized))
  // Extended is the template's own world: everything built on or recommended by its mods, then the best of what is
  // for its character or faction or used in lists for that character. A mod that is only popular in other characters'
  // lists (a camera mod in every Alarielle list) is no reason to add it to a Beastmen list.
  const belongs = (x: Suggestion) => x.strong || x.fits
  const topLewd = (xs: Suggestion[]) => [...xs.filter((x) => x.tied), ...xs.filter((x) => !x.tied && belongs(x)).slice(0, SUGGESTED)]
  // A general mod (gameplay, units, campaign, UI) comes along only when players of this list want it: the template's mods or
  // the setup's community recommend it or it builds on one of them, community lists for the same character use it, or it is
  // made for the character. Only fitting the faction is no reason – Bestial Gunners fits the Beastmen and rearms all of them;
  // such mods stay suggestions in the editor, for the player to add by choice. A reskin changes only a look, never how the
  // game plays, so fitting the list is enough for it as before.
  const wanted = (x: Suggestion) => x.strong || (x.mod.kind === 'reskin' && belongs(x))
  const topGeneral = (xs: Suggestion[]) => [...xs.filter((x) => x.tied), ...xs.filter((x) => !x.tied && wanted(x)).slice(0, SUGGESTED)]
  const top = (xs: Suggestion[]) => (xs === s.general ? topGeneral(xs) : topLewd(xs))
  // A lord in the game's own campaign has no list of its own: Lewd add-ons are what the setup names (its recommends),
  // everything else that fits is for Everything.
  const more = base === vanilla ? together([...s.lewd, ...s.general].filter((x) => x.tied)) : together([...top(s.lewd), ...top(s.general)])
  const recommended = more.filter((x) => x.recommended).length
  const label = tiers[tiers.length - 1]?.name ?? base.name
  if (more.length) {
    const extras = withEnglish(catalog, index, base, more.map((x) => x.key))
    tiers.push({ id: 'extended', name: say(base === vanilla ? 'Lewd add-ons' : 'Extended'), en: base === vanilla ? 'Lewd add-ons' : 'Extended', preset: base, extras, size: size(base, extras),
      lines: [say('Everything in {size}', { size: label }),
        // A setup whose community names what goes with it says so: that is what Extended is made of.
        base === vanilla ? sayN(more.length, "{n} add-on recommended for the game's own campaign: events and animations", "{n} add-ons recommended for the game's own campaign: events and animations")
          : recommended ? say(more.length === 1 ? '{n} more mod, recommended by its community' : '{n} more mods, {r} of them recommended by its community', { n: more.length, r: recommended })
          : say(more.length === 1 ? '{n} more mod that fits {name}' : '{n} more mods that fit {name}, most used first', { n: more.length, name: subject.name }),
        s.lewd.slice(0, 3).map((x) => x.mod.name).join(', ')].filter(Boolean),
      proof: say('Each add-on checked against the list · not played together yet'), tested: false, recommended: base === vanilla })
  }
  const everything = together([...s.lewd, ...top(s.general)]).map((x) => x.key)
  // Only when it adds something: a setup whose community names everything it goes with has no bigger size.
  if ((s.lewd.length > SUGGESTED || base === vanilla) && everything.length > more.length) {
    const extras = withEnglish(catalog, index, base, everything)
    tiers.push({ id: 'everything', name: say('Everything'), en: 'Everything', preset: base, extras, size: size(base, extras),
      lines: [say('Everything in {size}', { size: base === vanilla ? tiers[tiers.length - 1].name : label }), say('Every lewd mod that works with it ({n})', { n: s.lewd.length }), say('You pick one look per character on the way')],
      proof: say('No known conflicts · nobody has played all of it together'), tested: false, recommended: false })
  }
  return tiers
}

/** The late-game list of a subject's full campaign, if there is one (switched to mid-campaign). */
export function lateListOf(subject: Subject): Preset | undefined {
  return subject.presets.find((p) => p.origin === 'tested' && p.phase === 'late')
}

export interface Step {
  id: string
  title: string
  subtitle?: string
  question: string
  kind: 'story' | 'pick' | 'others' | 'qol' | 'review'
  groups: PickOne[]
  /** What choosing none of a look's options keeps: the look the list already has, or the game's own. */
  keep?: 'list' | 'game'
}


/** Another character's story the list has only files of (story.ts), asked before anything else. */
export const storyStep = (story: Story): Step => ({
  id: 'story', title: say("{name}'s story", { name: story.character }), subtitle: say('{mod} by {name}', { mod: story.mod.story!.short, name: story.of.authors[0] ?? '' }),
  question: say("Do you want {name}'s story too?", { name: story.character }), kind: 'story', groups: []
})

/**
 * The choices of a profile as steps, in a player's words: the main character's look first, then the add-ons and
 * heroes to choose between, the looks of characters the list already changes, the other characters' looks in one
 * step, then quality-of-life mods to keep or drop, then the review.
 */
export function stepsFor(subject: Subject, picks: PickOne[], hasQol: boolean, looksOnly = false): Step[] {
  // An army's look: the subject's own army right after the character's look, other armies with the other looks.
  const army = (g: PickOne) => g.army
  const ownArmy = picks.filter((g) => army(g) && army(g)!.split(', ').some((f) => subject.factions?.includes(f)))
  // Looks of one character can also be joined by an incompatibility; a stage mod still says whose they are.
  const looks = (g: PickOne) => (army(g) ? undefined : g.look ?? g.stage?.character)
  const own = picks.filter((g) => looks(g) && subject.characters.includes(looks(g)!))
  const replacing = picks.filter((g) => looks(g) && !own.includes(g) && g.pick.some((x) => x.replaces))
  const others = picks.filter((g) => looks(g) && !own.includes(g) && !replacing.includes(g))
  const rest = picks.filter((g) => !looks(g) && !ownArmy.includes(g))
  const steps: Step[] = []
  // A mod in the list that changes her look by stage is the answer already; the looks are only about her start.
  const lookOf = (g: PickOne) => say("{name}'s look", { name: looks(g) ?? '' })
  const staged = (g: PickOne): Step => ({ id: g.pick[0].key, title: lookOf(g), subtitle: say(g.stage!.campaign ? 'Her campaign changes it by stage' : 'Your list changes it by stage'), question: say('{name} already changes as she falls', { name: looks(g) ?? '' }), kind: 'pick', groups: [g], keep: 'game' })
  for (const g of own) steps.push(g.stage ? staged(g) : { id: g.pick[0].key, title: lookOf(g), subtitle: say('Optional'), question: say('How should {name} look?', { name: looks(g) ?? '' }), kind: 'pick', groups: [g], keep: 'game' })
  for (const g of ownArmy) {
    const replacing = g.pick.some((x) => x.replaces)
    steps.push({ id: g.pick[0].key, title: say("Your army's look"), subtitle: replacing ? say('Already in your list') : army(g), question: say('How should your {army} army look?', { army: army(g) ?? '' }), kind: 'pick', groups: [g], keep: replacing ? 'list' : 'game' })
  }
  const review: Step = { id: 'review', title: say('Review and install'), question: say('What you get'), kind: 'review', groups: [] }
  if (looksOnly) {
    steps.push(review)
    return steps
  }
  for (const g of rest) {
    const otherArmy = army(g)
    if (otherArmy) {
      steps.push({ id: g.pick[0].key, title: say('{army} army', { army: otherArmy }), subtitle: say('They overwrite the same units'), question: say('How should the {army} army look?', { army: otherArmy }), kind: 'pick', groups: [g] })
      continue
    }
    const addOn = g.addOnFor
    const short = (n: string) => n.replace(/\s*\(.*$/, '').slice(0, 40)
    const [a, b] = g.pick.slice(0, 2).map((x) => short(x.mod.name))
    const title = (b ? say('{a} or {b}', { a, b }) : a) + (g.pick.length > 2 ? ' …' : '')
    steps.push(addOn
      ? { id: g.pick[0].key, title, subtitle: say('Versions of an add-on for {name}', { name: addOn }), question: say('Which version do you want, if any?'), kind: 'pick', groups: [g] }
      : g.multi
        ? { id: g.pick[0].key, title, subtitle: say('Some do not work together'), question: say('Which of these do you want?'), kind: 'pick', groups: [g] }
        : { id: g.pick[0].key, title, subtitle: say('They do not work together'), question: say('Which one do you want, if any?'), kind: 'pick', groups: [g] })
  }
  for (const g of replacing) {
    if (g.stage) { steps.push(staged(g)); continue }
    steps.push({ id: g.pick[0].key, title: lookOf(g), subtitle: say('Already in your list'), question: say("{name} is in your campaign. Keep the list's look or change it?", { name: looks(g) ?? '' }), kind: 'pick', groups: [g], keep: 'list' })
  }
  if (others.length) {
    steps.push({ id: 'others', title: say('Other characters'), subtitle: sayN(others.length, '{n} more', '{n} more'), question: say('Looks for characters you may meet'), kind: 'others', groups: others })
  }
  if (hasQol) steps.push({ id: 'qol', title: say('Quality of life'), subtitle: say('Camera, UI, sound …'), question: say('Which of these do you want?'), kind: 'qol', groups: [] })
  steps.push(review)
  return steps
}

/** The profile a guided setup makes: the tier's template and extras, the chosen options, the dropped extras and template mods. */
/**
 * The name Play gives a profile: "<character> – <size>", without repeating the character when the size already starts with it
 * (a community setup named "Alarielle – Everything" made "Alarielle – Alarielle – Everything").
 */
export function profileName(subject: string, size: string, pinned?: string): string {
  const s = size.trim()
  const base = s.toLowerCase().startsWith(subject.trim().toLowerCase() + ' – ') ? s : `${subject} – ${s}`
  return pinned ? `${base} + ${pinned}` : base
}

export function guidedProfile(tier: Tier, chosen: Record<string, string | string[]>, picks: PickOne[], dropped: Set<string>, name: string, index?: CatalogIndex): Profile {
  const now = new Date().toISOString()
  // A choice holds one key ("none" for nothing) or, where options go together, the list of picked ones.
  const picked = picks.flatMap((g) => {
    const c = chosen[g.pick[0].key] ?? g.preselects ?? g.preselect ?? 'none'
    return Array.isArray(c) ? c : [c]
  }).filter((k) => k !== 'none')
  const declined = picks.flatMap((g) => g.pick.map((x) => x.key)).filter((k) => !picked.includes(k))
  const base = new Set(baseKeys(tier.preset))
  const extras = [...new Set([...tier.extras, ...picked])].filter((k) => !dropped.has(k))
  // An added mod with versions gets its usual one (the first of each pick-one group) written down, so another installed
  // version (Community Beastmen's Steam full version next to the Light one this list means) is not loaded instead.
  const variants: Record<string, Record<string, string>> = {}
  for (const k of extras) {
    const mod = k.startsWith('mod:') ? index?.mods.get(k.slice(4)) : undefined
    for (const p of mod?.packs ?? []) {
      if (!p.exclusiveGroup || p.optional || variants[k]?.[p.exclusiveGroup]) continue
      variants[k] = { ...variants[k], [p.exclusiveGroup]: p.file }
    }
  }
  return {
    id: crypto.randomUUID(), name, presetId: tier.preset.id, extras,
    removed: [...dropped].filter((k) => base.has(k)),
    declined, ...(Object.keys(variants).length ? { variants } : {}), createdAt: now, updatedAt: now
  }
}

/** "▲ 92% of 13 players" – how many of the players who played it said it worked. */
export function voteLine(v?: { up: number; down: number }): string | undefined {
  const n = (v?.up ?? 0) + (v?.down ?? 0)
  return v && n ? say(n === 1 ? '▲ {p}% of {n} player' : '▲ {p}% of {n} players', { p: Math.round((100 * v.up) / n), n }) : undefined
}

/** Lower bound of the share of "it worked" (Wilson, 95 %): a few votes rank below many good ones. */
export function voteScore(v?: { up: number; down: number }): number {
  const n = (v?.up ?? 0) + (v?.down ?? 0)
  if (!v || !n) return 0
  const p = v.up / n
  const z = 1.96
  return (p + (z * z) / (2 * n) - z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n)) / (1 + (z * z) / n)
}

/**
 * The community favourite, shown next to the sizes: the shared setup most players said worked, once at least 10 did and
 * more said it worked than that it did not (ties: the surer share of "it worked").
 */
export function favouriteOf(shared: Preset[]): Preset | undefined {
  return shared.filter((p) => !!p.votes && p.votes.up >= 10 && p.votes.up > p.votes.down)
    .sort((a, b) => b.votes!.up - a.votes!.up || voteScore(b.votes) - voteScore(a.votes))[0]
}

/** A list players share: not the official one of a campaign's author, which is a size of its character's page. */
export const isShared = (p: Preset): boolean => p.origin === 'community' && !p.official

/** A setup a mod author shared from their app with their key (the build makes it theirs while the key stands). */
export const byMaker = (p: Preset): boolean => isShared(p) && !!p.managedBy?.length

/**
 * What a character's page offers: the official lists, then the app's sizes. "Everything" (every lewd mod that fits) is left out
 * where an official list is bigger: next to it the name would be wrong.
 */
export function offeredTiers(catalog: Catalog, index: CatalogIndex, subject: Subject): Tier[] {
  const official = officialTiers(subject)
  const most = Math.max(0, ...official.map((x) => x.size))
  return [...official, ...tiersFor(catalog, index, subject).filter((x) => x.id !== 'everything' || x.size >= most)]
}

/** Whose list a size is, when it is the list its author plays (`tested`, "Readman / Kerberos" for two) and they keep it up to date with their key. */
export function listAuthor(catalog: Catalog, tier: Tier): string | null {
  const p = tier.preset
  if (p.origin !== 'tested' || tier.extras.length || !p.managedBy?.length) return null
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
  const names = (p.source.author ?? '').split('/').map((x) => x.trim()).filter(Boolean)
    .map((n) => catalog.authors?.find((a) => p.managedBy!.includes(a.id) && [a.name, ...(a.names ?? [])].some((x) => same(x, n)))?.name)
  return names.length && names.every(Boolean) ? names.join(' & ') : null
}

/** The official lists of a character's campaign as sizes: each as its author shared it, the biggest first; mods the catalog does not know yet count. */
export function officialTiers(subject: Subject): Tier[] {
  return subject.presets.filter((p) => p.official).sort((a, b) => b.entries.length - a.entries.length)
    .map((p) => ({ id: 'official', name: p.name, preset: p, extras: [], size: new Set(baseKeys(p)).size + (p.community?.own?.length ?? 0), lines: p.pitch ? [p.pitch] : p.description ? [p.description] : p.highlights?.slice(0, 1) ?? [],
      proof: '', tested: false, recommended: !!p.recommended }))
}

/**
 * How far the sharer played, in turns, from their own words: "turn 100 corruption stage 3", "160 turns", "Runde 80";
 * a finished campaign counts as 200. Null when the words name no turn.
 */
export function turnsPlayed(far?: string): number | null {
  if (!far) return null
  if (/\b(finish(ed)?|complete[d]?|won|victory|end ?game|beat (it|the campaign))\b/i.test(far)) return 200
  const m = /(?:turn|round|runde|ход)\s*#?\s*(\d{1,4})|(\d{1,4})\s*\+?\s*(?:turns|rounds|runden)/i.exec(far)
  const n = m ? Number(m[1] ?? m[2]) : NaN
  return Number.isFinite(n) && n > 0 ? n : null
}

/**
 * How much speaks for a shared playset: "It worked" votes (lower bound, so a few votes count for less), how many players
 * use it, how many had it running an hour without a crash (`ran`, from the statistics), and how far its sharer played.
 * More "didn't work" than "worked" pulls it down.
 */
export function playsetScore(p: Preset, ran = 0): number {
  const turns = turnsPlayed(p.community?.far)
  return voteScore(p.votes) * 4
    + Math.log2(1 + (p.uses ?? 0))
    + Math.log2(1 + ran) * 1.5
    + (turns ? Math.min(turns, 200) / 50 : 0)
    - (p.votes && p.votes.down > p.votes.up ? 2 : 0)
}

/** Shared playsets in order: a maker's own first, then by `playsetScore`, the newest first among equals. A list shared twice
 * (same name, same packs in the same order) stands there once, where more speaks for it. */
export function rankPlaysets(list: Preset[], ran: (p: Preset) => number = () => 0): Preset[] {
  const score = new Map(list.map((p) => [p.id, playsetScore(p, ran(p))]))
  const seen = new Set<string>()
  return [...list]
    .sort((a, b) => Number(byMaker(b)) - Number(byMaker(a)) || score.get(b.id)! - score.get(a.id)! || (b.source.date ?? '').localeCompare(a.source.date ?? ''))
    .filter((p) => {
      const same = JSON.stringify([p.name, p.playAs, p.entries.map((e) => e.pack), p.community?.own ?? []])
      return !seen.has(same) && !!seen.add(same)
    })
}

/** Players who had a shared playset running an hour or more without a crash (every game version). */
export const ranOf = (catalog: Catalog) => (p: Preset): number => Object.values(catalog.stats?.played.setups?.[p.id] ?? {}).reduce((a, n) => a + n, 0)

/** The setups players shared for a subject: the ones mod authors shared first, then what speaks most for them. */
export function communityOf(subject: Subject, ran?: (p: Preset) => number): Preset[] {
  return rankPlaysets(subject.presets.filter(isShared), ran)
}

/** For the start page: the shared playsets that stand first, of each character or theme only its best. */
export function topPlaysets(subjects: Subject[], count: number, ran?: (p: Preset) => number): { subject: Subject; preset: Preset }[] {
  const best = new Map<string, { subject: Subject; preset: Preset }>()
  for (const subject of subjects) {
    const preset = communityOf(subject, ran)[0]
    if (preset && !best.has(preset.id)) best.set(preset.id, { subject, preset })
  }
  return rankPlaysets([...best.values()].map((x) => x.preset), ran).slice(0, count).map((p) => best.get(p.id)!)
}

/** "turn 100" out of what the sharer wrote about the playset: how far it was played, when they did not say it apart. */
export function farFromNotes(notes?: string): string | undefined {
  return /(?:turn|round|runde|ход)\s*#?\s*\d{1,4}|\d{1,4}\s*\+?\s*(?:turns|rounds|runden)/i.exec(notes ?? '')?.[0]
}

/** What a shared setup adds to and leaves out of the template it was built on. */
export function setupDiff(setup: Preset, base?: Preset): { added: string[]; dropped: string[] } {
  const mine = new Set(baseKeys(setup))
  const theirs = new Set(base ? baseKeys(base) : [])
  return { added: [...mine].filter((k) => !theirs.has(k)), dropped: [...theirs].filter((k) => !mine.has(k)) }
}

/** What the app sends when a player shares a profile (relay /setup): the mod list in load order and a few words. */
export interface SharedSetup {
  name: string
  shownAs?: string
  far?: string
  notes?: string
  /** "collection": a few mods that belong together, for no character (Community → Collections). */
  kind?: 'collection'
  /** The template it builds on; none for a list of its own. */
  base?: string
  playAs: string[]
  theme?: string
  game?: string
  /** Date of the catalog the list was matched against. */
  catalog?: string
  entries: { pack: string; mod?: string; steamId?: string }[]
  /** Packs the catalog does not know, by name only. */
  own: string[]
  /** Where each of them stands: how many of `entries` are above it. Without this (apps before 1.1.5) their places are lost. */
  ownAt?: number[]
}

/** What the player's disk says about the order: a mod the catalog does not know stands where its files put it. */
export interface DiskFacts {
  paths(key: string): string[]
  facts: FactsReport
}

export function setupFromProfile(
  catalog: Catalog, index: CatalogIndex, preset: Preset, profile: Pick<Profile, 'extras' | 'removed' | 'off' | 'playAs' | 'moved' | 'pins' | 'imported'>,
  words: Pick<SharedSetup, 'name' | 'shownAs' | 'far' | 'notes' | 'game' | 'catalog'>, disk?: DiskFacts
): SharedSetup {
  // Own mods (packs the catalog does not know) are not placed by resolveProfile: they are taken from the extras and stand
  // where the editor shows them (the same rules: their pins, else their files), so the list is shared as it is played.
  const ownName = (key: string) => (key.startsWith('steamId:') ? `Workshop item ${key.slice(8)}` : key.slice(key.indexOf(':') + 1))
  // Only what is switched on is shared, as it is played: mods the player dragged elsewhere stand where they put them (a
  // switched-off mod they were placed above counts by its place in the whole list, as in the editor).
  const played = activeProfile(profile)
  const paths = (key: string) => disk?.paths(key) ?? []
  const placed = (p: typeof played, reference: string[] = []) => {
    const list = resolveProfile(catalog, index, preset, p).entries
    const order = placeOwnMods(list.map((e) => ({ key: e.key, name: e.name, paths: paths(e.key) })),
      p.extras.filter(isOwnKey).map((k) => ({ key: k, name: ownName(k), paths: paths(k) })), disk?.facts ?? { packs: {}, overlaps: [] }, profile.pins ?? {}, reference)
    return { order, byKey: new Map(list.map((e) => [e.key, e])) }
  }
  const everything = placed(everythingOn(profile)).order
  const whole = applyMoves(everything, profile.moved).map((e) => e.key)
  const now = placed(played, everything.map((e) => e.key))
  const listed = listedFiles(preset, profile)
  const list: { key: string; file: string; entry?: SharedSetup['entries'][number] }[] = []
  for (const { key } of applyMoves(now.order, profile.moved, whole)) {
    const [kind, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)]
    if (kind !== 'mod' && kind !== 'external') {
      // Of an item with several packs, the one that stands first in the list.
      const files = paths(key).map((x) => x.split(/[\\/]/).pop()!)
      list.push({ key, file: listed.find((f) => files.some((x) => x.toLowerCase() === f.toLowerCase())) ?? files[0] ?? ownName(key) })
      continue
    }
    const e = now.byKey.get(key)!
    // An entry that names no pack loads the mod's own packs (a pick-one choice stays the player's: then the mod's name).
    const fixed = kind === 'mod' ? (index.mods.get(id)?.packs ?? []).filter((p) => !p.optional && !p.exclusiveGroup).map((p) => p.file) : []
    for (const pack of e.packs?.length || e.picked ? e.packs ?? [] : e.pack ? [e.pack] : fixed.length ? fixed : [e.name]) {
      list.push({ key, file: pack, entry: { pack, mod: id, ...(e.steamId ? { steamId: e.steamId } : {}) } })
    }
  }
  // Every pack where the game gets it: those of one mod can stand apart (apart.ts).
  const entries: SharedSetup['entries'] = []
  const own: string[] = []
  const ownAt: number[] = []
  for (const { key, entry } of placeApart(list, listed, profile.moved)) {
    if (!entry) { if (!own.includes(ownName(key))) { own.push(ownName(key)); ownAt.push(entries.length) } }
    else if (!entries.some((x) => x.pack.toLowerCase() === entry.pack.toLowerCase())) entries.push(entry)
  }
  // A playset that started empty or from a small collection builds on no template.
  return { ...words, ...(isLoose(preset) ? {} : { base: preset.id }), playAs: profile.playAs ?? preset.playAs, ...(preset.theme ? { theme: preset.theme } : {}), entries, own, ...(own.length ? { ownAt } : {}) }
}

/** Who shared a community playset: its maker (an Exalted author who manages it) or the name the player gave when sharing;
 * null when shared anonymously. */
export function sharedBy(catalog: Catalog, p: Preset): string | null {
  if (p.origin !== 'community') return null
  const a = p.managedBy?.length ? catalog.authors?.find((x) => x.id === p.managedBy![0]) : undefined
  if (a) return a.name
  const n = p.source.author?.trim()
  return n && n.toLowerCase() !== 'anonymous' ? n : null
}

/**
 * Tried by players (mocks/ut1–ut2): a size that was played or launch-tested as it is, or that players ran an hour or more without a crash (the public
 * statistics, from 5 players on). A size that is neither is marked on its card, and keeps no "Recommended".
 */
export const triedTier = (ti: Pick<Tier, 'tested'>, players: number): boolean => ti.tested || players > 0
/** A list players shared counts as tried when players ran it an hour without a crash, or at least three say it worked and more than say it did not. */
export const triedSetup = (p: Pick<Preset, 'votes'>, players: number): boolean => players > 0 || (!!p.votes && p.votes.up >= 3 && p.votes.up > p.votes.down)
/** The list players tried that stands next to sizes nobody tried yet: the first of `ranked` (best first) that counts as tried. */
export const triedAlternative = (ranked: Preset[], players: (p: Preset) => number): Preset | undefined => ranked.find((p) => triedSetup(p, players(p)))
