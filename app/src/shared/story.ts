import type { Mod, Preset } from '@catalog/schema'
import { unobtainable } from './gone'
import { targetKey, type CatalogIndex } from './match'
import { sameCharacter } from './onlyfor'
import type { Profile } from './profile'

/**
 * Another character's story in a list that has only the files of its campaign (mocks/as1–as2): Miao Ying's lists load Kerberos' assets, not
 * ATB's campaign, and MrDustV's patch lets Miao Ying go through that campaign. Both belong together, so the player chooses them as one:
 * with it the patch is added and the whole campaign loads (`Profile.storyBy`), without it the list stays as it is. The patch says so
 * itself (`Mod.story`).
 */
export interface Story {
  /** The patch, and the mod it needs all of. */
  pack: string
  mod: Mod
  target: string
  of: Mod
  /** Whose story it is, and who plays it here. */
  character: string
  plays: string
  /** The needed packs of `of` the list does not load. */
  rest: string[]
  /** The list itself has the patch (shared by someone who had it without the campaign). */
  listed: boolean
}

type From = Partial<Pick<Profile, 'imported' | 'playAs'>>

const low = (s: string) => s.toLowerCase()
/** The packs a mod needs, the mod itself first. */
const mainPacks = (mod: Mod) => mod.packs.filter((p) => !p.optional && !p.exclusiveGroup).map((p) => p.file)

/** The story a list – a template, or one the player imported – can take in: null when it has the whole campaign already, or plays someone else. */
export function storyFor(index: CatalogIndex, preset: Pick<Preset, 'entries' | 'playAs'>, profile: From = {}): Story | null {
  const playAs = [...preset.playAs, ...(profile.imported ? profile.playAs ?? [] : [])]
  if (!playAs.length) return null
  const files = new Map(Object.entries(profile.imported?.packs ?? {}).map(([k, l]) => [k, l.map(low)]))
  for (const e of preset.entries) {
    const k = targetKey(e.target ?? (e.steamId ? { steamId: e.steamId } : { pack: e.pack }))
    files.set(k, [...(files.get(k) ?? []), low(e.pack)])
  }
  for (const mod of index.mods.values()) {
    const plays = mod.story && playAs.find((c) => mod.onlyFor?.some((x) => sameCharacter(x, c)))
    const pack = `mod:${mod.id}`
    if (!plays || unobtainable(mod) || ['superseded', 'abandoned'].includes(mod.status ?? '')) continue
    for (const r of mod.relations) {
      const of = r.kind === 'requires' && !r.condition && !r.pack && !r.files?.length && 'mod' in r.target ? index.mods.get(r.target.mod) : undefined
      const has = of && files.get(`mod:${of.id}`)
      if (!of || !has) continue
      const main = mainPacks(of)
      // Only a list that names some of its files and leaves the campaign itself out.
      if (!main.some((f) => has.includes(low(f))) || has.includes(low(main[0]))) continue
      return { pack, mod, target: `mod:${of.id}`, of, character: of.playAs?.[0]?.character ?? of.name, plays, rest: main.filter((f) => !has.includes(low(f))), listed: preset.entries.some((e) => e.target && targetKey(e.target) === pack) }
    }
  }
  return null
}

/** Whether the playset has the story: its patch is in it and on, and the player chose it with all it needs. */
export const hasStory = (story: Story | null, profile: Pick<Profile, 'storyBy'>, loaded: Iterable<string>): boolean =>
  !!story && !!profile.storyBy?.includes(story.pack) && [...loaded].includes(story.pack)

/** The playset with the story, or without it. */
export function withStory<P extends Pick<Profile, 'extras' | 'removed' | 'off' | 'forcedOff' | 'takenOut' | 'storyBy'>>(profile: P, story: Story, on: boolean): P {
  const without = (l: string[]) => l.filter((k) => k !== story.pack)
  return {
    ...profile,
    extras: [...without(profile.extras), ...(on && !story.listed ? [story.pack] : [])],
    removed: [...without(profile.removed), ...(!on && story.listed ? [story.pack] : [])],
    storyBy: [...without(profile.storyBy ?? []), ...(on ? [story.pack] : [])],
    ...(profile.off ? { off: without(profile.off) } : {}),
    ...(profile.forcedOff ? { forcedOff: without(profile.forcedOff) } : {}),
    ...(profile.takenOut ? { takenOut: without(profile.takenOut) } : {})
  }
}

/** The playset after mods were added that were not in it: the patch among them brings its whole campaign. */
export function withStoryOf<P extends Pick<Profile, 'extras' | 'removed' | 'off' | 'forcedOff' | 'takenOut' | 'storyBy'> & From>(index: CatalogIndex, preset: Pick<Preset, 'entries' | 'playAs'>, profile: P, added: string[]): P {
  const story = added.length ? storyFor(index, preset, profile) : null
  return story && added.includes(story.pack) && !profile.storyBy?.includes(story.pack) ? withStory(profile, story, true) : profile
}
