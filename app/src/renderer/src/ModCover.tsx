import { useState } from 'react'
import type { Mod, Preset } from '@catalog/schema'
import { isLoose, type Profile } from '@shared/profile'

/** Candidate image URLs for a mod's cover: the cover first, then every other image. */
export function coverCandidates(mod: Mod): string[] {
  const imgs = [...(mod.images ?? [])].sort((a, b) => Number(b.kind === 'cover') - Number(a.kind === 'cover'))
  return [...new Set(imgs.filter((i) => i.kind !== 'loadorder').flatMap((i) => [i.thumb, i.url]).filter((u): u is string => !!u))]
}

/**
 * The mod followed by the mods it extends or requires: patches, fixes and translations rarely have
 * pictures of their own, so their card falls back to the picture of the mod they belong to.
 */
export function withParents(mods: Map<string, Mod>, mod: Mod): Mod[] {
  const parents = mod.relations
    .filter((r) => r.kind === 'extends' || r.kind === 'requires')
    .map((r) => ('mod' in r.target ? mods.get(r.target.mod) : undefined))
    .filter((m): m is Mod => !!m)
  return [mod, ...parents]
}

/**
 * A mod's cover image that never shows a broken icon: when an image fails to load it tries the
 * mod's next image, and shows the placeholder only when none works.
 */
export function ModCover({ mods, placeholder, onClick }: { mods: (Mod | undefined)[]; placeholder?: string; onClick?(): void }) {
  const urls = mods.flatMap((m) => (m ? coverCandidates(m) : []))
  const [i, setI] = useState(0)
  if (i >= urls.length) return <span className="placeholder" onClick={onClick}>{placeholder ?? ''}</span>
  return <img src={urls[i]} loading="lazy" referrerPolicy="no-referrer" onError={() => setI(i + 1)} onClick={onClick} />
}

/** The mods whose pictures stand for a playset: its template's cover mods and entries, or – for a playset of no character – its own mods. */
export function playsetMods(mods: Map<string, Mod>, preset: Preset, profile?: Pick<Profile, 'extras' | 'removed'>): Mod[] {
  const inBase = preset.entries.flatMap((e) => (e.target && 'mod' in e.target ? [e.target.mod] : []))
  const ids = profile && isLoose(preset)
    ? [...inBase.filter((id) => !profile.removed.includes(`mod:${id}`)), ...profile.extras.filter((k) => k.startsWith('mod:')).map((k) => k.slice(4))]
    : [...(preset.coverMods ?? []), ...inBase]
  const list = [...new Set(ids)].map((id) => mods.get(id)).filter((m): m is Mod => !!m)
  if (!isLoose(preset)) return list
  // Translations, patches and tools come last: their pictures say little about the list, when they have any.
  const aside = (m: Mod) => ['translation', 'patch', 'utility', 'framework', 'assets'].includes(m.kind)
  const first = [...list.filter((m) => !aside(m)), ...list.filter(aside).flatMap((m) => withParents(mods, m)).filter((m) => !aside(m)), ...list]
  return [...new Set(first)]
}

/** The big pictures of some mods (a character's, a playset's): full images first, a thumbnail only as a fallback. */
export function bigImages(mods: (Mod | undefined)[]): string[] {
  return [...new Set(mods.flatMap((x) => [...(x?.images ?? [])].filter((i) => i.kind !== 'loadorder')
    .sort((a, b) => Number(b.kind === 'cover') - Number(a.kind === 'cover')).flatMap((i) => [i.url, i.thumb]).filter((u): u is string => !!u)))]
}

/** A big picture that tries the next one when one does not load (behind a page's title). */
export function BigArt({ mods }: { mods: (Mod | undefined)[] }) {
  const urls = bigImages(mods)
  const [i, setI] = useState(0)
  return i < urls.length ? <img key={urls[i]} className="art" src={urls[i]} referrerPolicy="no-referrer" onError={() => setI(i + 1)} /> : null
}
