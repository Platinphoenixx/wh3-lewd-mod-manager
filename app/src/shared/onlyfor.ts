import type { Mod, Preset } from '@catalog/schema'
import type { CatalogIndex } from './match'
import { isLoose, type Profile } from './profile'

/**
 * Play-as overwrites and compat packs (`Mod.onlyFor`: MrDustV's Miao Ying and Pulvis packs) belong only in a campaign as their
 * own character. Elsewhere they replace the story mods' scripts for nothing, and two of them replace the same files.
 */

const STORY: Mod['kind'][] = ['campaign', 'progression']
const low = (s: string) => s.toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim()

/** One character under two spellings: a template may say "Miao" where the catalog says "Miao Ying". */
export const sameCharacter = (a: string, b: string): boolean => {
  const x = low(a), y = low(b)
  return !!x && !!y && (x === y || x.startsWith(y + ' ') || y.startsWith(x + ' '))
}

/** Whom the playset plays: its template's characters, the one an import found, and in a list of the player's own its campaigns'. */
export function playsetCharacters(index: CatalogIndex, preset: Pick<Preset, 'id' | 'kind' | 'playAs'>, profile: Pick<Profile, 'playAs' | 'playAsChosen'>, keys: Iterable<string>): string[] {
  const out = [...preset.playAs, ...(profile.playAs ?? [])]
  // The player said whom the list plays: that counts, not every character its campaigns could play.
  if (isLoose(preset) && !(profile.playAsChosen && profile.playAs?.length)) {
    for (const k of keys) {
      const m = k.startsWith('mod:') ? index.mods.get(k.slice(4)) : undefined
      if (m && STORY.includes(m.kind)) out.push(...(m.playAs ?? []).map((p) => p.character))
    }
  }
  return [...new Set(out)]
}

/** The character a play-as pack is for when the playset plays someone else; null when it fits or nobody is named. */
export function wrongCharacter(mod: Pick<Mod, 'onlyFor'> | undefined, characters: string[]): string | null {
  if (!mod?.onlyFor?.length || !characters.length) return null
  return mod.onlyFor.some((c) => characters.some((x) => sameCharacter(c, x))) ? null : mod.onlyFor[0]
}

export interface OnlyForIssue { key: string; mod: Mod; forWho: string; played?: string }

/**
 * The play-as packs among the loaded mods that do not belong in this campaign: one for another character than the playset
 * plays, or – where the playset names nobody – several for different characters, of which at most one can be right.
 */
export function onlyForIssues(index: CatalogIndex, characters: string[], loaded: Iterable<string>): OnlyForIssue[] {
  const packs = [...new Set(loaded)].flatMap((key) => {
    const mod = key.startsWith('mod:') ? index.mods.get(key.slice(4)) : undefined
    return mod?.onlyFor?.length ? [{ key, mod }] : []
  })
  const wrong: OnlyForIssue[] = packs.flatMap(({ key, mod }) => {
    const forWho = wrongCharacter(mod, characters)
    return forWho ? [{ key, mod, forWho, played: characters[0] }] : []
  })
  // What is left may still be for different characters: a list of the player's own names every character its campaigns play.
  const left = packs.filter((p) => !wrong.some((w) => w.key === p.key))
  const whom = new Set(left.map((p) => low(p.mod.onlyFor![0])))
  return whom.size > 1 ? [...wrong, ...left.map(({ key, mod }) => ({ key, mod, forWho: mod.onlyFor![0] }))] : wrong
}

/**
 * The play-as packs to ask about in a list of the player's own whose player has not said whom it plays: the answer decides whether
 * they belong (`Profile.playAsChosen`). A template's list names its character, so nothing is asked there.
 */
export function askWhom(index: CatalogIndex, preset: Pick<Preset, 'id' | 'kind'>, profile: Pick<Profile, 'playAs' | 'playAsChosen'>, loaded: Iterable<string>): Map<string, string> {
  if (!isLoose(preset) || (profile.playAsChosen && profile.playAs?.length)) return new Map()
  return new Map([...new Set(loaded)].flatMap((key) => {
    const mod = key.startsWith('mod:') ? index.mods.get(key.slice(4)) : undefined
    return mod?.onlyFor?.length ? [[key, mod.onlyFor[0]] as const] : []
  }))
}
