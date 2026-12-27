import type { Catalog, Mod, Preset } from '@catalog/schema'
import type { InstalledPack } from './api'
import { fitInProfile, withMod, type Fit } from './fit'
import { unobtainable } from './gone'
import { matchInstalled, type CatalogIndex } from './match'
import { baseKeys, takeModsOut, templateOf, type Profile } from './profile'

/**
 * Mods another one took the place of (`supersedes` in the catalog). A playset that names such a mod gets the newer one by itself
 * when the old one is not on the PC: it could only be asked for, and often nobody can get it any more. One that is installed stays –
 * it may run, and a swap in the middle of a campaign can cost the save –, the load order offers "Replace with …" instead.
 */

const modAt = (index: CatalogIndex, key: string): Mod | undefined => (key.startsWith('mod:') ? index.mods.get(key.slice(4)) : undefined)
const outdated = (m: Mod) => m.status === 'superseded' || m.status === 'abandoned' || unobtainable(m)

/** The current mod that stands in for an outdated one, also over several steps; nothing when the catalog names none or more than one. */
export function successorOf(index: CatalogIndex, key: string): Mod | undefined {
  const seen = new Set<string>()
  let m = modAt(index, key)
  while (m && outdated(m) && !seen.has(m.id)) {
    seen.add(m.id)
    const id = m.id
    // (One that only holds in a case – "when playing as Dechala" – is no general replacement.)
    const by = [...index.mods.values()].filter((x) => x.id !== id && x.relations.some((r) => r.kind === 'supersedes' && !r.condition && !r.whenPack && 'mod' in r.target && r.target.mod === id))
    const now = by.filter((x) => !outdated(x))
    m = now.length ? (now.length === 1 ? now[0] : undefined) : by.length === 1 ? by[0] : undefined
  }
  return m && seen.size && !outdated(m) ? m : undefined
}

/** The playset with `next` in the place of `old`. The new mod goes where the load-order rules put it, off when the old one was off. */
export function replaceMod(profile: Profile, base: string[], old: string, next: string, packsOfOld: string[] = []): Profile {
  const template = new Set(base)
  const wasOff = !!profile.off?.includes(old) || profile.removed.includes(old)
  const has = profile.extras.includes(next) || template.has(next)
  const out = takeModsOut(profile, template, [old])
  const added = withMod(out, next, base)
  const files = new Set([...packsOfOld, ...(profile.imported?.packs[old] ?? [])].map((f) => f.toLowerCase()))
  const { [old]: _place, ...moved } = profile.moved ?? {}
  // An own mod pinned above the old one: in an imported list it keeps its place above what stood below the old one, else the new one.
  const order = profile.imported?.order ?? []
  const below = order.includes(old) ? order.slice(order.indexOf(old) + 1)[0] ?? null : next
  const { [old]: _packs, ...packs } = profile.imported?.packs ?? {}
  return {
    // The new one was there already and is off: that was the player's choice when the old one is off, too.
    ...(wasOff && has ? out : added),
    ...(wasOff && !has ? { off: [...(added.off ?? []), next] } : {}),
    // Only a template's own mod is remembered as taken out: it is still in the template.
    ...(out.takenOut ? { takenOut: out.takenOut.filter((k) => (k !== old || template.has(old)) && k !== next) } : {}),
    ...(profile.pins ? { pins: Object.fromEntries(Object.entries(profile.pins).map(([k, v]) => [k, v === old ? below : v])) } : {}),
    ...(profile.moved ? { moved: Object.fromEntries(Object.entries(moved).filter(([k, v]) => !(v === old && k === next)).map(([k, v]) => [k, v === old ? next : v])) } : {}),
    ...(profile.imported ? {
      imported: {
        ...profile.imported, order: profile.imported.order.filter((k) => k !== old), packs,
        ...(profile.imported.files ? { files: profile.imported.files.filter((f) => !files.has(f.toLowerCase())) } : {})
      }
    } : {}),
    updatedAt: profile.updatedAt
  }
}

/** What takes an outdated mod's place in this playset, and how it goes with the rest of it. */
export function replacementFor(catalog: Catalog, index: CatalogIndex, preset: Preset, profile: Profile, old: string): { mod: Mod; key: string; fit: Fit } | undefined {
  const mod = successorOf(index, old)
  if (!mod) return undefined
  const key = `mod:${mod.id}`
  return { mod, key, fit: fitInProfile(catalog, index, preset, takeModsOut(profile, new Set(baseKeys(preset)), [old]), key) }
}

/** The packs of a mod that are on this PC, whichever mod the scan gives them to. */
function onPc(index: CatalogIndex, mod: Mod, packs: InstalledPack[]): boolean {
  if (matchInstalled(index, packs).known.has(`mod:${mod.id}`)) return true
  const items = new Set((mod.sources.steam ?? []).map((s) => s.id))
  // A file of its name counts too, whichever mod the scan gives it to (a re-upload with the same pack name), unless it is another
  // Workshop item's.
  const files = new Set(mod.packs.map((p) => p.file.toLowerCase()))
  return packs.some((p) => (p.steamId && items.has(p.steamId)) || (files.has(p.file.toLowerCase()) && p.source === 'data'))
}

/**
 * The playset with every outdated mod the player added and does not have replaced by the current one, or taken out when that is in it
 * already (`Profile.replaced` says what happened). Nothing is swapped when the new mod does not go with the playset, when the player
 * put the old one back, or in a friend's playset.
 */
export function withReplaced(catalog: Catalog, index: CatalogIndex, profile: Profile, packs: InstalledPack[]): Profile {
  if (profile.friend) return profile
  const preset = templateOf(catalog, profile.presetId)
  if (!preset) return profile
  let p = profile
  for (const old of profile.extras) {
    const m = modAt(index, old)
    if (!m || !outdated(m) || profile.replaced?.some((r) => r.from === old)) continue
    if (onPc(index, m, packs)) continue
    const r = replacementFor(catalog, index, preset, p, old)
    if (!r) continue
    const base = baseKeys(preset)
    // What the player took out or keeps off stays so (a template's mod switched off is only 'off' and comes to that below).
    if (p.takenOut?.includes(r.key) || p.forcedOff?.includes(r.key)) continue
    const wasOff = !!p.off?.includes(old)
    // Off in the playset already: the old one goes when it was off, too, or when the app put the new one there itself (for another old
    // mod that was off) – then it is switched on in this one's place.
    const ours = !!p.replaced?.some((x) => x.to === r.key)
    if (r.fit.state !== 'in' && r.fit.state !== 'fits' && !(r.fit.state === 'off' && (wasOff || ours))) continue
    const there = r.fit.state !== 'fits'
    const done = replaceMod(p, base, old, r.key, m.packs.map((x) => x.file))
    // In the playset can also mean that another mod brings it along: then it needs no entry of its own.
    const along = there && !p.extras.includes(r.key) && !base.includes(r.key)
    p = {
      ...done,
      ...(along ? { extras: done.extras.filter((k) => k !== r.key), ...(done.off ? { off: done.off.filter((k) => k !== r.key) } : {}) } : {}),
      replaced: [...(p.replaced ?? []), { from: old, to: r.key, ...(there ? { there: true } : {}) }]
    }
  }
  return p
}
