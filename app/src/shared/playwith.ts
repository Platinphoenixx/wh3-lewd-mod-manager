import type { Catalog, Mod } from '@catalog/schema'
import { targetKey, type CatalogIndex } from './match'
import { missingDependencies, onlyPart, resolveProfile } from './profile'
import { goneNeeds, goneWhy, unobtainable } from './gone'
import { offeredTiers, suggestedFor, type Subject, type Tier, type TierId } from './setups'
import { storyFor } from './story'
import { say } from './text'
import { linkIn, modsOfLink } from './addmods'

/**
 * "Play with a mod…": the setups a mod is in or fits, so a player can start from the mod they want instead of a
 * character. Worked out once per catalog for every subject (what each size loads, what it would offer), then looked
 * up per mod.
 */
export interface SubjectFacts {
  subject: Subject
  tiers: Tier[]
  /** Mods each size loads (dependencies included): key → the smallest size that has it. */
  has: Map<string, TierId>
  /** What the subject's main list offers: key → whose look its choice is (Sigvald's, the Wood Elves army's), or {} for an add-on. */
  offers: Map<string, Offer>
}

/** A mod the main list offers: as a character's or an army's look, else as an add-on. */
export interface Offer {
  look?: string
  army?: string
}

export function subjectFacts(catalog: Catalog, index: CatalogIndex, subjects: Subject[]): SubjectFacts[] {
  return subjects.map((subject) => {
    const tiers = offeredTiers(catalog, index, subject)
    const has = new Map<string, TierId>()
    for (const t of [...tiers].sort((a, b) => a.size - b.size)) { // the smallest that has a mod counts
      for (const e of resolveProfile(catalog, index, t.preset, { extras: t.extras, removed: [] }).entries) if (!has.has(e.key) && !onlyPart(index, e.key, e.packs)) has.set(e.key, t.id)
    }
    const offers = new Map<string, Offer>()
    const base = mainTier(tiers)
    if (base) {
      const s = suggestedFor(catalog, index, base.preset, { extras: [], removed: [] })
      for (const g of s.picks) for (const x of g.pick) offers.set(x.key, { ...(g.look ? { look: g.look } : {}), ...(g.army ? { army: g.army } : {}) })
      for (const x of [...s.lewd, ...s.general]) offers.set(x.key, {})
      // The patch for another character's story is asked about before the suggestions (story.ts).
      const story = storyFor(index, base.preset)
      if (story) { offers.set(story.pack, {}); offers.set(story.target, {}) }
    }
    return { subject, tiers, has, offers }
  })
}

/** The list a mod is added to when no size has it: the full campaign, else the first size. */
export const mainTier = (tiers: Tier[]) => tiers.find((t) => t.id === 'full') ?? tiers.find((t) => t.recommended && t.id !== 'official') ?? tiers.find((t) => t.id !== 'official') ?? tiers[0]

export interface PlayWithOption {
  subject: Subject
  /** in = a size of the subject has it already; fits = its list offers it; add = it can go in, nobody suggests it. */
  how: 'in' | 'fits' | 'add'
  /** The setup avoids it, or what it brings along: why (shown; still the player's choice). */
  avoid?: string
  /** For "in": the smallest size that has it. */
  from?: TierId
  /** What it is in that setup ("Sigvald's look"). */
  role?: string
  /** The character whose look it is ("Sigvald"). */
  who?: string
  /** It is about this subject's character (her campaign, her look): the setup to take. */
  own: boolean
  /** Mods of the setup it does not work with; such a setup cannot take it. */
  conflicts: string[]
}

export interface PlayWith {
  mod: Mod
  /** Why it is not offered: the game does not start with it, or it is outdated. */
  blocked?: 'stops-game' | 'outdated' | 'gone'
  /** The mod that replaces an outdated one. */
  successor?: Mod
  /** For "stops-game": the mod it needs that stops the game (itself when that is the mod). */
  blockedBy?: Mod
  /** What nobody can get any more: the mod itself, or what it needs (then it cannot work). */
  gone?: Mod[]
  /** The characters the mod is about (its campaign, its look). */
  characters: string[]
  options: PlayWithOption[]
}

const letters = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '')
const sameCharacter = (a: string, b: string) => {
  const [x, y] = [letters(a.replace(/\s*\(.*\)$/, '')), letters(b.replace(/\s*\(.*\)$/, ''))]
  return x === y || (Math.min(x.length, y.length) >= 4 && (x.startsWith(y) || y.startsWith(x)))
}

export function playWith(catalog: Catalog, index: CatalogIndex, facts: SubjectFacts[], mod: Mod): PlayWith {
  const key = `mod:${mod.id}`
  const successor = catalog.mods.find((m) => m.relations.some((r) => r.kind === 'supersedes' && 'mod' in r.target && r.target.mod === mod.id) && !['superseded', 'abandoned'].includes(m.status ?? ''))
  const characters = [...new Set([
    ...(mod.playAs ?? []).flatMap((p) => p.character.split(/\s*[/,]\s*/)),
    ...(mod.onlyFor ?? []),
    ...facts.flatMap((f) => f.offers.get(key)?.look ?? [])
  ])].filter(Boolean)
  const about = (s: Subject) => s.characters.some((c) => characters.some((x) => sameCharacter(c, x)))
  // It does not start when it or something it needs stops the game.
  // A mod the app can repair for 9.0 is offered like any other: ▶ Play repairs it.
  const blockedBy = mod.stopsGame && !mod.repair ? mod : [...missingDependencies(index, [key], new Set()).keys()]
    .map((k) => (k.startsWith('mod:') ? index.mods.get(k.slice(4)) : undefined)).find((m) => m?.stopsGame && !m.repair)
  const gone = unobtainable(mod) ? [mod] : goneNeeds(index, mod)
  const blocked = blockedBy ? 'stops-game' as const : gone.length ? 'gone' as const : ['superseded', 'abandoned'].includes(mod.status ?? '') ? 'outdated' as const : undefined

  const options: PlayWithOption[] = []
  for (const f of facts) {
    const own = about(f.subject)
    if (blocked) {
      // Without it: the setups of its characters.
      if (own) options.push({ subject: f.subject, how: 'add', own, conflicts: [] })
      continue
    }
    const from = f.has.get(key)
    // A play-as pack belongs only in its own character's campaign.
    if (mod.onlyFor?.length && !own && !from) continue
    const offer = f.offers.get(key)
    const look = offer?.look
    const army = offer?.army
    const role = look ? say("{name}'s look", { name: look }) : army ? say("the {army} army's look", { army }) : undefined
    const who = look ? { who: look } : army ? { who: say('the {army} army', { army }) } : {}
    if (from) { options.push({ subject: f.subject, how: 'in', from, role, ...who, own, conflicts: [] }); continue }
    if (offer) { options.push({ subject: f.subject, how: 'fits', role, ...who, own, conflicts: [] }); continue }
    const base = mainTier(f.tiers)
    if (!base) continue
    const r = resolveProfile(catalog, index, base.preset, { extras: [...base.extras, key], removed: [] })
    // A mod the list has only files of stays that way: adding it again changes nothing (Lazy's Miao Ying mod in Katarin's lists).
    if (r.entries.some((e) => e.key === key && onlyPart(index, key, e.packs))) continue
    const mine = new Set([key, ...r.entries.filter((e) => e.origin === 'dependency').map((e) => e.key)])
    const conflicts = r.conflicts.filter((c) => mine.has(c.a) !== mine.has(c.b)).map((c) => r.entries.find((e) => e.key === (mine.has(c.a) ? c.b : c.a))?.name ?? '')
    const avoid = base.preset.avoid?.find((a) => mine.has(targetKey(a.target)))
    options.push({ subject: f.subject, how: 'add', own, ...(avoid ? { avoid: avoid.note ?? '' } : {}), conflicts: [...new Set(conflicts)].filter(Boolean) })
  }
  // Her own setup is the character's, not a theme that also has her.
  if (options.some((o) => o.own && o.subject.kind === 'character')) for (const o of options) if (o.subject.kind === 'theme') o.own = false
  const SIZE: TierId[] = ['essentials', 'full', 'extended', 'everything']
  const rank = (o: PlayWithOption) => [Number(!!o.conflicts.length), Number(o.avoid !== undefined), Number(!o.own), ['in', 'fits', 'add'].indexOf(o.how), o.from ? SIZE.indexOf(o.from) : 9]
  options.sort((a, b) => rank(a).map((x, i) => x - rank(b)[i]).find((x) => x !== 0) ?? 0)
  return { mod, ...(blocked ? { blocked } : {}), ...(blockedBy ? { blockedBy } : {}), ...(gone.length ? { gone } : {}), ...(successor ? { successor } : {}), characters, options }
}

/** One line for a search result: what the player gets with the mod. */
export function playWithLine(p: PlayWith): { text: string; tone: 'ok' | 'warn' | '' } {
  if (p.blocked === 'stops-game') {
    if (p.blockedBy && p.blockedBy !== p.mod) return { text: say('Needs {name}, which the game does not start with', { name: p.blockedBy.name }), tone: 'warn' }
    return { text: say(p.mod.fixes?.length ? 'Does not start as published. Players shared a fix.' : 'The game does not start with it since the last big update'), tone: 'warn' }
  }
  if (p.blocked === 'gone') {
    const gone = p.gone ?? []
    return {
      text: gone[0] === p.mod || !gone.length ? say('Nobody can get it any more ({why})', { why: goneWhy(p.mod) })
        : say('Needs {names}, which nobody can get any more ({why})', { names: gone.map((m) => m.name.replace(/\s*\(removed\)$/i, '')).join(', '), why: goneWhy(gone[0]) }),
      tone: 'warn'
    }
  }
  if (p.blocked === 'outdated') return { text: p.successor ? say('Outdated, replaced by {name}', { name: p.successor.name }) : say('Outdated'), tone: 'warn' }
  const usable = p.options.filter((o) => !o.conflicts.length)
  const n = (how: PlayWithOption['how']) => new Set(usable.filter((o) => o.how === how).map((o) => o.subject.key)).size
  const role = usable.find((o) => o.role)?.role
  if (n('in')) {
    const vars = { n: n('in'), more: n('fits') }
    return { text: n('fits') ? say(vars.n === 1 ? 'In {n} setup, fits {more} more' : 'In {n} setups, fits {more} more', vars) : say(vars.n === 1 ? 'In {n} setup' : 'In {n} setups', vars), tone: 'ok' }
  }
  if (n('fits')) {
    const vars = { n: n('fits'), role: role ?? '' }
    return { text: role ? say(vars.n === 1 ? 'Fits {n} setup as {role}' : 'Fits {n} setups as {role}', vars) : say(vars.n === 1 ? 'Fits {n} setup' : 'Fits {n} setups', vars), tone: 'ok' }
  }
  if (usable.length) return { text: say('Not in a setup yet. You pick the one it goes into.'), tone: '' }
  return { text: say('Does not work with any setup'), tone: 'warn' }
}

/**
 * Catalog mods for a search: a Steam, LoversLab or Nexus link finds its mod; words match the name (all of them),
 * lewd mods before general ones, names that start with the words first, then the more used. Collections and translations are left out.
 */
export function searchMods(catalog: Catalog, query: string, limit = 8): Mod[] {
  const q = query.trim()
  if (!q) return []
  const mods = catalog.mods.filter((m) => m.kind !== 'collection' && m.kind !== 'translation')
  const link = linkIn(q)
  if (link) return modsOfLink(catalog, link).filter((m) => m.kind !== 'translation').slice(0, limit)
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const used = (m: Mod) => Math.max(0, ...(m.sources.steam ?? []).map((s) => s.subscribers ?? 0)) + (m.sources.loverslab?.downloads ?? 0) + (m.sources.nexus?.downloads ?? 0)
  const outdated = (m: Mod) => Number(['superseded', 'abandoned'].includes(m.status ?? ''))
  const general = (m: Mod) => Number(m.tags.includes('general')) // the lewd mods this app is about come first
  return mods
    .filter((m) => words.every((w) => m.name.toLowerCase().includes(w)))
    .sort((a, b) => outdated(a) - outdated(b) || general(a) - general(b) || Number(!b.name.toLowerCase().startsWith(words[0])) - Number(!a.name.toLowerCase().startsWith(words[0])) || used(b) - used(a))
    .slice(0, limit)
}
