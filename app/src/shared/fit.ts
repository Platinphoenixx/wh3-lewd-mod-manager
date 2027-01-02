import type { Catalog, Mod, Preset } from '@catalog/schema'
import { targetKey, type CatalogIndex } from './match'
import { activeProfile, candidates, everythingOn, isLoose, nameOf, onlyPart, resolveProfile, type Profile } from './profile'
import { goneNames, goneNeeds, goneWhy, unobtainable } from './gone'
import { say, sayN } from './text'
import { wrongCharacter } from './onlyfor'
import { storyFor } from './story'

/**
 * How a catalog mod would fit one of the player's profiles ("Add to profile ▾" in the catalog): already in it, fits (and
 * what comes along), or why not – the same rules the editor's suggestions and its conflict check use.
 */
export type FitState = 'in' | 'off' | 'fits' | 'avoided' | 'conflict' | 'alternative' | 'other-story' | 'stops' | 'outdated' | 'gone'

export interface Fit {
  state: FitState
  text: string
  /** Whether "Add" is offered (for 'avoided' as "Add anyway", for 'off' as "Switch on"). */
  canAdd: boolean
  /** Mods that come along (what it needs that the profile does not have). */
  adds: string[]
}

const STORY_KINDS: Mod['kind'][] = ['campaign', 'progression']
const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '')

export function fitInProfile(catalog: Catalog, index: CatalogIndex, preset: Preset, profile: Profile, key: string): Fit {
  const mod = key.startsWith('mod:') ? index.mods.get(key.slice(4)) : undefined
  const names = (keys: string[]) => keys.map((k) => nameOf(catalog, index, k))
  const all = resolveProfile(catalog, index, preset, everythingOn(profile))
  const there = all.entries.find((e) => e.key === key)
  const off = { state: 'off' as const, text: say('in this profile, switched off'), canAdd: true, adds: [] }
  const on = !!there && resolveProfile(catalog, index, preset, activeProfile(profile)).entries.some((e) => e.key === key)
  if (there && !on) return off
  if (there && onlyPart(index, key, there.packs)) {
    // Only files of it are here: its campaign comes as a story with its patch, or – where it only came along – as a mod of the player's own.
    const story = storyFor(index, preset, profile)
    if (story?.target === key) return { state: 'fits', canAdd: true, adds: [story.mod.name], text: say("only its files are here; added, it brings {name}'s story with {mod}", { name: story.character, mod: story.mod.name }) }
    if (there.origin === 'dependency') return { state: 'fits', canAdd: true, adds: [], text: say('only its files are here; added, all of it loads') }
    return { state: 'in', text: say('only the files this list needs of it'), canAdd: false, adds: [] }
  }
  if (there) return { state: 'in', text: say('already in this profile'), canAdd: false, adds: [] }
  if (mod?.stopsGame && !mod.repair) return { state: 'stops', text: say('the game does not start with it'), canAdd: false, adds: [] }
  if (mod && unobtainable(mod)) return { state: 'gone', text: say('nobody can get it any more ({why})', { why: goneWhy(mod) }), canAdd: false, adds: [] }
  const gone = mod ? goneNeeds(index, mod) : []
  if (gone.length) return { state: 'gone', text: say('needs {mods}, which nobody can get any more ({why})', { mods: goneNames(gone), why: goneWhy(gone[0]) }), canAdd: false, adds: [] }
  const avoid = (preset.avoid ?? []).find((a) => targetKey(a.target) === key)
  const c = candidates(catalog, index, preset, profile).find((x) => x.key === key)
  // A list of the player's own (empty or imported) has no setup that says whom it plays: the campaigns in it count too, and
  // one more is the player's choice – the note says whose it is.
  const loose = isLoose(preset)
  const inList = loose ? all.entries.flatMap((e) => (e.key.startsWith('mod:') ? [index.mods.get(e.key.slice(4))] : [])) : []
  const played = [...preset.playAs, ...(profile.playAs ?? [])]
  const characters = new Set([...played, ...inList.flatMap((m) => (m && STORY_KINDS.includes(m.kind) ? (m.playAs ?? []).map((p) => p.character) : []))].map(norm))
  const otherStory = !!mod && STORY_KINDS.includes(mod.kind) && !!mod.playAs?.length && !mod.playAs.some((p) => characters.has(norm(p.character)))
  if (c?.conflicts.length) {
    const mods = names(c.conflicts).join(', ')
    return { state: otherStory ? 'other-story' : 'conflict', canAdd: false, adds: [],
      text: otherStory ? say('another character’s campaign; conflicts with {mods}', { mods }) : say('conflicts with {mods}', { mods }) }
  }
  if (otherStory && !loose) return { state: 'other-story', text: say('another character’s campaign'), canAdd: false, adds: [] }
  // A play-as overwrite or compat pack belongs only in a campaign as its character; a list of the player's own may still take it.
  // Where the player said whom the list plays ("Plays as"), that alone counts.
  const chosen = loose && profile.playAsChosen && profile.playAs?.length
  const listChars = chosen ? played : [...played, ...inList.flatMap((m) => (m && STORY_KINDS.includes(m.kind) ? (m.playAs ?? []).map((p) => p.character) : []))]
  const wrongFor = wrongCharacter(mod, listChars)
  if (wrongFor && !loose) return { state: 'other-story', text: say('only for a campaign as {character}', { character: wrongFor }), canAdd: false, adds: [] }
  if (wrongFor) return { state: 'other-story', canAdd: true, adds: names(c?.addsDependencies ?? []), text: say('only for a campaign as {character}; this list plays {played}', { character: wrongFor, played: listChars[0] }) }
  if (c?.alternativeTo.length) {
    return { state: 'alternative', canAdd: false, adds: [], text: say('an alternative to {mods}: use only one', { mods: names(c.alternativeTo).join(', ') }) }
  }
  if (c?.superseded || ['superseded', 'abandoned'].includes(mod?.status ?? '')) {
    const by = catalog.mods.find((m) => m.relations.some((r) => r.kind === 'supersedes' && 'mod' in r.target && r.target.mod === mod?.id))
    return { state: 'outdated', canAdd: false, adds: [], text: by ? say('outdated: {mod} replaces it', { mod: by.name }) : say('outdated') }
  }
  const adds = names(c?.addsDependencies ?? [])
  const along = adds.length ? [sayN(adds.length, '+ {n} it needs comes along', '+ {n} it needs come along')] : []
  const bad = (preset.avoid ?? []).find((a) => c?.addsDependencies.includes(targetKey(a.target)))
  if (!avoid && bad) return { state: 'avoided', canAdd: true, adds, text: [say('needs {mod}, which the setup avoids: {why}', { mod: nameOf(catalog, index, targetKey(bad.target)), why: bad.note }), ...along].join(' · ') }
  if (otherStory && characters.size) {
    const text = say('{character}’s campaign; this list plays {played}', { character: mod!.playAs![0].character, played: played[0] ?? inList.find((m) => m && STORY_KINDS.includes(m.kind) && m.playAs?.length)!.playAs![0].character })
    return { state: 'other-story', canAdd: true, adds, text: [text, ...along].join(' · ') }
  }
  if (avoid) return { state: 'avoided', canAdd: true, adds, text: [say('the setup avoids it: {why}', { why: avoid.note }), ...along].join(' · ') }
  return { state: 'fits', canAdd: true, adds, text: [say('fits'), ...along].join(' · ') }
}

/** The profile with the mod added (switched back on when it was there, switched off). */
export function withMod(profile: Profile, key: string, base: string[] = []): Profile {
  return {
    ...profile,
    // A template's own mod is only switched on again, never added a second time.
    extras: profile.extras.includes(key) || base.includes(key) ? profile.extras : [...profile.extras, key],
    removed: profile.removed.filter((k) => k !== key),
    off: profile.off?.filter((k) => k !== key),
    ...(profile.forcedOff ? { forcedOff: profile.forcedOff.filter((k) => k !== key) } : {}),
    ...(profile.takenOut ? { takenOut: profile.takenOut.filter((k) => k !== key) } : {}),
    updatedAt: new Date().toISOString()
  }
}

/** What a mod still needs that is not installed, by strict requirement, for the catalog's "+ N it needs". */
export function missingNeeds(index: CatalogIndex, mod: Mod, installed: (key: string) => boolean): Mod[] {
  const out = new Map<string, Mod>()
  const walk = (m: Mod) => {
    for (const r of m.relations) {
      if (r.kind !== 'requires' || r.condition || r.whenPack || !('mod' in r.target)) continue
      const dep = index.mods.get(r.target.mod)
      if (!dep || out.has(dep.id) || dep.id === mod.id) continue
      // A requirement another catalog mod supersedes is met by that one (the profile builder does the same).
      const successor = index.mods.get([...index.mods.values()].find((x) => x.relations.some((s) => s.kind === 'supersedes' && 'mod' in s.target && s.target.mod === dep.id))?.id ?? '')
      const need = successor ?? dep
      if (installed(`mod:${need.id}`) || out.has(need.id) || unobtainable(need)) continue // nothing to get for one that is gone
      out.set(need.id, need)
      walk(need)
    }
  }
  walk(mod)
  return [...out.values()]
}
