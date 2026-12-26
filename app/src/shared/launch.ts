import type { Mod } from '@catalog/schema'
import type { InstalledPack } from './api'
import { placeApart } from './apart'
import { replacesOld } from './match'
import { inFileOrder } from './modfiles'

/** Name of the mod list this app writes into the game folder (separate from other managers' files). */
export const MOD_LIST_FILE = 'wh3lmm_mods.txt'

export interface LaunchPlan {
  /** Packs in load order, highest priority first. */
  packs: InstalledPack[]
  /** Profile entries that have no installed pack (shown before launching). */
  missing: string[]
  text: string
}

/**
 * The text the game reads at start (`Warhammer3.exe wh3lmm_mods.txt;`): one `add_working_directory`
 * per Workshop folder, then one `mod` line per pack in priority order, the first line winning.
 * Packs in the game's data folder need no working directory.
 */
export function buildModList(packs: InstalledPack[], gamePath: (path: string) => string = (path) => path, save?: string): string {
  const dirs: string[] = []
  for (const p of packs) {
    if (p.source !== 'workshop') continue
    const dir = gamePath(p.path.replace(/[\\/][^\\/]+$/, '')).replace(/\\/g, '/')
    if (!dirs.includes(dir)) dirs.push(dir)
  }
  const seen = new Set<string>()
  const mods: string[] = []
  for (const p of packs) {
    const key = p.file.toLowerCase()
    if (seen.has(key)) continue // the same pack name twice would confuse the game; the higher one wins
    seen.add(key)
    mods.push(`mod "${p.file}";`)
  }
  // In the list, not as an argument: there a name in another script (every save's name in a Chinese game) reaches the game broken, and the
  // main menu opens with hardly any mod (seen in 9.0.6, 2026-12-24).
  return [...dirs.map((d) => `add_working_directory "${d}";`), ...mods, ...(save && !/["\r\n]/.test(save) ? [`game_startup_mode campaign_load "${save}";`] : [])].join('\n') + '\n'
}

/** Pick-one packs of a mod (same `exclusiveGroup`, e.g. with/without futa models, language): group → files in catalog order. */
export function variantGroups(mod: Mod | undefined): Map<string, string[]> {
  const groups = new Map<string, string[]>()
  for (const p of mod?.packs ?? []) {
    if (!p.exclusiveGroup) continue
    groups.set(p.exclusiveGroup, [...(groups.get(p.exclusiveGroup) ?? []), p.file])
  }
  return groups
}

/**
 * What to call the versions of one pick-one group in the version choice. A note that names each version is taken as it is;
 * a note all of them share ("Hair") names the part instead, and what tells them apart is in their file names
 * (2_Morathi_hair_white.pack → "White").
 */
export function variantLabels(mod: Mod | undefined, files: string[]): { caption: string; label(file: string): string } {
  const noteOf = (f: string) => mod?.packs.find((p) => p.file === f)?.note
  const notes = files.map(noteOf)
  if (new Set(notes).size === files.length && notes.every(Boolean)) return { caption: 'Version', label: (f) => noteOf(f)! }
  const tokens = new Map(files.map((f) => [f, f.replace(/\.pack$/i, '').split(/[_\s-]+/).filter(Boolean)]))
  const lists = [...tokens.values()]
  let head = 0
  while (lists.every((t) => t.length > head + 1 && t[head].toLowerCase() === lists[0][head].toLowerCase())) head++
  const names = new Map(files.map((f) => {
    const rest = tokens.get(f)!.slice(head).join(' ')
    return [f, rest[0].toUpperCase() + rest.slice(1)]
  }))
  const shared = notes[0] && notes.every((n) => n === notes[0]) ? notes[0] : 'Version'
  return { caption: shared, label: (f) => (new Set(names.values()).size === files.length ? names.get(f)! : f) }
}

/**
 * Of the installed packs of one mod, keeps one per pick-one group: the player's choice (`chosen`: group → file)
 * when it is installed, else the first installed one in catalog order. Packs outside a group all stay.
 */
export function pickVariants(all: InstalledPack[], groups: Map<string, string[]>, chosen: Record<string, string> = {}): InstalledPack[] {
  const drop = new Set<string>()
  for (const [group, files] of groups) {
    const lower = files.map((f) => f.toLowerCase())
    const present = all.filter((p) => lower.includes(p.file.toLowerCase()))
    if (present.length < 2) continue
    const want = present.find((p) => p.file.toLowerCase() === chosen[group]?.toLowerCase())
      ?? [...present].sort((a, b) => lower.indexOf(a.file.toLowerCase()) - lower.indexOf(b.file.toLowerCase()))[0]
    for (const p of present) if (p !== want) drop.add(p.path)
  }
  return all.filter((p) => !drop.has(p.path))
}

/**
 * Whole editions of a mod (optional packs of a pick-one group, such as Total Warmaidens III's all-in-one conversion next to
 * its resource packs) that stay out when the mod is in the list only because others need it: they need its main packs, and
 * the edition changes the whole game. The player can still choose one (`chosen`).
 */
export function editionsLeftOut(mod: Mod | undefined, chosen: Record<string, string> = {}): string[] {
  return (mod?.packs ?? []).filter((p) => p.optional && p.exclusiveGroup && chosen[p.exclusiveGroup]?.toLowerCase() !== p.file.toLowerCase()).map((p) => p.file)
}

/**
 * Picks the installed packs for profile entries (already in load order). `packsFor` returns the
 * installed packs of one entry, best match first; entries without any are reported as missing.
 * Of a mod's pick-one variants only one is loaded (see `pickVariants`). `listed`: the files of the list as it was played, where packs of one
 * mod can stand apart (apart.ts), except those of mods the player moved.
 */
export function planLaunch(
  entries: { key: string; name: string; pack?: string; packs?: string[]; exact?: string[]; picked?: string[]; groups?: Map<string, string[]>; chosen?: Record<string, string>; leaveOut?: string[]; mod?: Mod }[],
  packsFor: (key: string) => InstalledPack[],
  listed: string[] = [],
  moved?: Record<string, unknown>
): LaunchPlan {
  const inOrder: { key: string; file: string; pack: InstalledPack }[] = []
  const missing: string[] = []
  for (const e of entries) {
    // A community fix's copy comes before the Workshop pack of the same name (the first line of a name wins).
    const here = packsFor(e.key)
    // The player's own working copy of a pack whose Workshop file stops the game stands for it: nothing to repair.
    const mine = new Set(here.filter((p) => replacesOld(p, here)).map((p) => p.file.toLowerCase()))
    const all = here.filter((p) => !(p.source === 'workshop' && p.old && mine.has(p.file.toLowerCase()))).sort((a, b) => Number(!!b.fix) - Number(!!a.fix))
    // A template names the exact packs; other installed packs of the same mod (variants) stay out.
    const named = (e.packs ?? (e.pack ? [e.pack] : [])).map((p) => p.toLowerCase())
    // In the order the list names them: the installed ones come as they were found on disk.
    const own = all.filter((p) => named.includes(p.file.toLowerCase()))
    // Another version of a named pack that is not here stands in for it (the install step counts it as that pack).
    const stands = new Map<string, string>()
    if (own.length) for (const [, files] of e.groups ?? []) {
      const group = files.map((f) => f.toLowerCase())
      const want = named.find((n) => group.includes(n))
      // An edition the player picked (Total Warmaidens III's Original Females Edition) is not another one (its full conversion).
      if (!want || e.picked?.some((f) => f.toLowerCase() === want && e.mod?.packs.find((p) => p.file.toLowerCase() === want)?.optional) || own.some((p) => group.includes(p.file.toLowerCase()))) continue
      const other = pickVariants(all.filter((p) => group.includes(p.file.toLowerCase())), new Map([['', files]]), {})[0]
      if (other) { own.push(...all.filter((p) => p.file === other.file)); stands.set(other.file.toLowerCase(), want) }
    }
    const asNamed = (p: InstalledPack) => stands.get(p.file.toLowerCase()) ?? p.file.toLowerCase()
    const exact = own.sort((a, b) => named.indexOf(asNamed(a)) - named.indexOf(asNamed(b)))
    // A pack a mod in the profile needs exactly has to be there itself; another version would stop the game.
    if (e.exact?.some((x) => !all.some((p) => p.file.toLowerCase() === x.toLowerCase()))) { missing.push(e.name); continue }
    const out = new Set(e.leaveOut?.map((p) => p.toLowerCase()))
    // Without named packs everything of the mod that is installed loads: its extras above its main packs, whose files they change.
    const found = exact.length || e.picked ? exact : inFileOrder(e.mod, pickVariants(all.filter((p) => !out.has(p.file.toLowerCase())), e.groups ?? new Map(), e.chosen), (p) => p.file)
    if (e.picked && !named.length) continue // the player switched every file of it off: nothing is missing
    if (found.length) inOrder.push(...found.map((pack) => ({ key: e.key, file: asNamed(pack), pack })))
    else missing.push(e.name)
  }
  const packs = placeApart(inOrder, listed, moved).map((x) => x.pack)
  return { packs, missing, text: buildModList(packs) }
}
