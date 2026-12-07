import type { Mod } from '@catalog/schema'
import type { CatalogIndex } from './match'
import { say } from './text'

/**
 * Mods nobody can get any more: every Workshop item is gone (removed or made private), the LoversLab page is gone, and
 * there is no other page or file. Read from the catalog's sources alone, which the weekly catalog job keeps current
 * (a Workshop item the public API no longer shows is marked removed), so no one has to mark such mods by hand.
 */
export function unobtainable(mod: Mod): boolean {
  const s = mod.sources
  // Only what is known to be gone: a mod without any known source is not one of them.
  const removedSteam = (x: { removed?: boolean; title?: string }) => !!x.removed || !!x.title?.toLowerCase().includes('(removed)')
  if (!s.steam?.some(removedSteam) && !s.loverslab?.removed) return false
  if (s.steam?.some((x) => !removedSteam(x))) return false
  if (s.loverslab && !s.loverslab.removed) return false
  if (s.nexus) return false
  if (s.discord?.length || s.downloads?.length) return false
  if (mod.packs.some((p) => p.url)) return false
  return true
}

/** Why it is gone, in a few words for the player. */
export function goneWhy(mod: Mod): string {
  return mod.sources.steam?.length ? say('removed from the Steam Workshop') : mod.sources.loverslab ? say('its LoversLab page was removed') : say('no longer offered anywhere')
}

/** The successor of a mod (a mod that supersedes it), which then stands in for it. */
function successorOf(index: CatalogIndex, id: string): Mod | undefined {
  for (const m of index.mods.values()) {
    if (m.relations.some((r) => r.kind === 'supersedes' && 'mod' in r.target && r.target.mod === id) && !unobtainable(m)) return m
  }
  return undefined
}

/**
 * What a mod needs (strictly: an unconditional requirement, also through what it needs) that nobody can get any more and
 * nothing replaces: the mod cannot work. Empty when it can.
 */
export function goneNeeds(index: CatalogIndex, mod: Mod): Mod[] {
  const out = new Map<string, Mod>()
  const seen = new Set<string>([mod.id])
  const walk = (m: Mod) => {
    for (const r of m.relations) {
      if (r.kind !== 'requires' || r.condition || r.whenPack || !('mod' in r.target)) continue
      const id = r.target.mod
      if (seen.has(id)) continue
      seen.add(id)
      const t = index.mods.get(id)
      if (!t) continue
      if (unobtainable(t)) {
        if (!successorOf(index, id)) out.set(id, t)
        continue
      }
      walk(t)
    }
  }
  walk(mod)
  return [...out.values()]
}

/** The names of mods nobody can get any more, for a sentence. */
export const goneNames = (needs: Mod[]) => needs.map((m) => m.name.replace(/\s*\(removed\)$/i, '')).join(', ')

/** Two sentences for a mod that cannot work because of what it needs. */
export function goneText(needs: Mod[]): string {
  const vars = { mods: goneNames(needs), why: goneWhy(needs[0]) }
  return needs.length === 1
    ? say('Needs {mods}, which nobody can get any more ({why}). It cannot work without it.', vars)
    : say('Needs {mods}, which nobody can get any more ({why}). It cannot work without them.', vars)
}
