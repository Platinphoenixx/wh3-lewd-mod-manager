import type { Catalog } from '@catalog/schema'
import type { InstalledPack } from './api'
import { editionsLeftOut, planLaunch, variantGroups } from './launch'
import { matchInstalled, type CatalogIndex } from './match'
import { EMPTY_PRESET, resolveProfile } from './profile'

/**
 * The shortest list to try a repair with: the mod and what it strictly needs (the repaired packs always among them). `missing`: what it needs
 * and is not installed – the game may stop for that alone.
 */
export function testList(catalog: Catalog, index: CatalogIndex, packs: InstalledPack[], modId: string | undefined, repaired: InstalledPack[]): { paths: string[]; missing: string[] } {
  const own = repaired.map((p) => p.path)
  if (!modId || !index.mods.has(modId)) return { paths: own, missing: [] }
  const { entries } = resolveProfile(catalog, index, EMPTY_PRESET, { extras: [`mod:${modId}`], removed: [] })
  const here = matchInstalled(index, packs).known
  const plan = planLaunch(entries.map((e) => {
    const mod = index.mods.get(e.key.slice(4))
    return { key: e.key, name: e.name, pack: e.pack, packs: e.packs, exact: e.exact, groups: variantGroups(mod), leaveOut: e.origin === 'dependency' ? editionsLeftOut(mod) : [] }
  }), (k) => here.get(k) ?? [])
  const paths = plan.packs.map((p) => p.path)
  const left = own.filter((p) => !paths.includes(p))
  // A pack the plan left out (a version not picked) goes where the mod's others are.
  const at = Math.max(0, paths.findIndex((p) => here.get(`mod:${modId}`)?.some((x) => x.path === p)))
  return { paths: [...paths.slice(0, at), ...left, ...paths.slice(at)], missing: plan.missing.filter((n) => n !== index.mods.get(modId)!.name) }
}
