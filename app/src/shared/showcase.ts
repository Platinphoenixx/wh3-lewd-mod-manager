/**
 * Community → Full Playsets (mocks/ct1–ct3): what players built, each list as its player's. What a card says comes from
 * here: what the player added to the template, the mods few other lists for the character have (their pictures make the
 * card), what other players say about it, and the order.
 */
import type { Catalog, Mod, Preset } from '@catalog/schema'
import { byMaker, isShared, rankPlaysets, ranOf, setupDiff, turnsPlayed, type Subject } from './setups'
import { say, sayN } from './text'

export interface PlaysetCard {
  preset: Preset
  subject?: Subject
  /** The character or theme it stands under. */
  group: string
  /** Mods it has on top of the template it builds on (all its mods for a list of its own). */
  added: number
  /** The lewd ones among them, those few other lists for the character have first. */
  own: Mod[]
  /** The mods whose pictures make the card; the first `ownPics` of them are among the added ones. */
  pics: Mod[]
  ownPics: number
}

export interface PlaysetGroup { name: string; cards: PlaysetCard[] }

/** Kinds whose pictures and names say what a player made of a list; campaigns and progressions say most. */
const TELLS: Partial<Record<Mod['kind'], number>> = { campaign: 0, progression: 0, units: 1, reskin: 1, submod: 2 }
const PICS = 5
const modsOf = (p: Preset): string[] => [...new Set(p.entries.flatMap((e) => (e.target && 'mod' in e.target ? [e.target.mod] : [])))]

/** The template a shared list goes back to, through the shared lists it was made from. */
export function rootTemplate(presets: Map<string, Preset>, p: Preset): Preset | undefined {
  const seen = new Set([p.id])
  let base = p.community?.base ? presets.get(p.community.base) : undefined
  while (base?.origin === 'community') {
    if (seen.has(base.id)) return undefined
    seen.add(base.id)
    base = base.community?.base ? presets.get(base.community.base) : undefined
  }
  return base
}

const failed = (p: Preset): boolean => !!p.votes && p.votes.down > p.votes.up

/**
 * The shared playsets by character: the characters most lists were shared for first, in each what players vouch for
 * first and what fails for most last. `makers`: the lists mod authors shared, apart from the rest. `lead`: the character the
 * start page leads with; their section comes first, with the official list of their campaign's author on top.
 */
export function playsetShowcase(catalog: Catalog, subjects: Subject[], lead?: string): { makers: PlaysetCard[]; groups: PlaysetGroup[] } {
  const mods = new Map(catalog.mods.map((m) => [m.id, m]))
  const presets = new Map(catalog.presets.map((p) => [p.id, p]))
  const leading = lead ? subjects.find((s) => s.name === lead || (s.characters ?? []).includes(lead)) : undefined
  const official = (leading?.presets ?? []).filter((p) => p.official).sort((a, b) => b.entries.length - a.entries.length)
  const ranked = [...official, ...rankPlaysets(catalog.presets.filter(isShared), ranOf(catalog))]
  const placed = ranked.map((preset) => {
    const subject = subjects.find((s) => s.presets.some((x) => x.id === preset.id))
    return { preset, subject, group: subject?.name ?? preset.theme ?? preset.playAs?.[0] ?? say('Other') }
  })
  // In how many lists of its character a mod is.
  const inLists = new Map<string, Map<string, number>>()
  for (const { preset, group } of placed) {
    const n = inLists.get(group) ?? new Map<string, number>()
    for (const id of modsOf(preset)) n.set(id, (n.get(id) ?? 0) + 1)
    inLists.set(group, n)
  }
  const shown = new Set<string>()
  const cards = placed.map(({ preset, subject, group }): PlaysetCard => {
    const all = modsOf(preset)
    const base = rootTemplate(presets, preset)
    const { added } = setupDiff(preset, base)
    const based = new Set(base ? modsOf(base) : [])
    const rare = inLists.get(group)!
    const telling = (ids: string[]) => ids.flatMap((id) => mods.get(id) ?? []).filter((m) => m.kind in TELLS && !m.tags.includes('general'))
      .sort((a, b) => rare.get(a.id)! - rare.get(b.id)! || TELLS[a.kind]! - TELLS[b.kind]!)
    const own = telling(all.filter((id) => !based.has(id)))
    // LoversLab shows its pictures only now and then (its bot check): others first. A mod another card already shows comes last.
    const withPic = [...own, ...telling(all.filter((id) => based.has(id)))].filter((m) => m.images?.length)
    const worth = (m: Mod) => (shown.has(m.id) ? 2 : 0) + (m.images!.every((i) => i.source === 'loverslab') ? 1 : 0)
    const picked = new Set([0, 1, 2, 3].flatMap((w) => withPic.filter((m) => worth(m) === w)).slice(0, PICS))
    const ownSet = new Set(own)
    const pics = withPic.filter((m) => picked.has(m)).sort((a, b) => Number(ownSet.has(b)) - Number(ownSet.has(a)))
    for (const m of pics) shown.add(m.id)
    return { preset, subject, group, added: added.length, own, pics, ownPics: pics.filter((m) => ownSet.has(m)).length }
  })
  const groups = new Map<string, PlaysetCard[]>()
  for (const c of cards) if (!byMaker(c.preset)) groups.set(c.group, [...(groups.get(c.group) ?? []), c])
  return {
    makers: cards.filter((c) => byMaker(c.preset)),
    groups: [...groups].map(([name, list]) => ({ name, cards: [...list].sort((a, b) => Number(!!b.preset.official) - Number(!!a.preset.official) || Number(failed(a.preset)) - Number(failed(b.preset))) }))
      .sort((a, b) => Number(b.name === leading?.name) - Number(a.name === leading?.name) || b.cards.length - a.cards.length)
  }
}

/** The app's own name for a list ("Alarielle – Everything") says nothing about the player's: such a card is named after its size in mods. */
export function playsetTitle(c: Pick<PlaysetCard, 'preset' | 'group'>): string {
  const name = c.preset.name.trim()
  const rest = name.toLowerCase().startsWith(c.group.toLowerCase()) ? name.slice(c.group.length).replace(/^[\s–-]+/, '') : name
  return !rest || /^(essentials|full campaign|extended|everything|looks|lewd add-ons|\(imported list\))$/i.test(rest)
    ? sayN(c.preset.entries.length, '{name}, {n} mod', '{name}, {n} mods').replace('{name}', c.group)
    : name
}

/** A mod's name without what its page adds: "Valkyrie Legions (Multiple Faction Pack)", "Katarin Optional: …", "Dark Elves - Loreful".
 * A maker in front stays where the rest would say too little: "[Endo] Cathay". */
export const plainName = (name: string): string => name.replace(/^\s*[[(【][^\])】]*[\])】]\s*(?=\S+\s+\S)/, '').replace(/\s*[[(【].*$/, '').replace(/(.{4,}?)(\s[-–—]\s|:\s).*$/, '$1').replace(/_/g, ' ').trim() || name

/** What other players say about a shared playset, in words. `ran`: players who had it running 1 h+ (0 with statistics off). */
export function playersSay(p: Preset, ran = 0): { text: string; mood: 'good' | 'mixed' | 'bad' | 'none' } {
  const { up = 0, down = 0 } = p.votes ?? {}
  if (failed(p)) return { text: up ? say('{up} of {n} say it works', { up, n: up + down }) : sayN(down, "{n} player: it didn't work", "{n} players: it didn't work"), mood: 'bad' }
  if (down) return { text: say('{up} of {n} say it works', { up, n: up + down }), mood: 'mixed' }
  if (ran > up) return { text: sayN(ran, '{n} player ran it 1 h+ without a crash', '{n} players ran it 1 h+ without a crash'), mood: 'good' }
  if (up) return { text: sayN(up, '{n} player says it works', '{n} players say it works'), mood: 'good' }
  return { text: say('Nobody has rated it yet'), mood: 'none' }
}

/** How far its player got, when that says something: the first turns do not. */
export function farLine(far?: string): string {
  const turns = turnsPlayed(far)
  if (!far || !turns || turns < 10) return ''
  return turns >= 200 && !/\d/.test(far) ? say('played to the end') : say('played to turn {n}', { n: turns })
}

/** "shared 3 weeks ago", from a date without a time. */
export function sharedAgo(date: string | undefined, now = Date.now()): string {
  const days = date ? Math.floor((now - Date.parse(date.slice(0, 10))) / 86400000) : NaN
  if (!Number.isFinite(days)) return ''
  if (days < 1) return say('shared today')
  if (days < 2) return say('shared yesterday')
  if (days < 14) return say('shared {n} days ago', { n: days })
  if (days < 60) return say('shared {n} weeks ago', { n: Math.floor(days / 7) })
  return say('shared {n} months ago', { n: Math.floor(days / 30) })
}
