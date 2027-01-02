import type { Catalog, Mod, PackRef } from '@catalog/schema'
import { parseTargetKey, type CatalogIndex } from './match'
import { say } from './text'

export type InstallSource =
  | { kind: 'steam'; id: string }
  | { kind: 'loverslab'; url: string }
  | { kind: 'nexus'; url: string }
  | { kind: 'discord'; url: string }
  | { kind: 'manual'; url?: string }

/** Discord servers that hold posts the catalog links to, with a public invite that does not expire (checked 2026-12-11; the
 * vanity link discord.com/invite/lazyicarus some mod pages name is gone). */
const DISCORD_SERVERS: Record<string, { name: string; invite: string }> = {
  '965342581745668136': { name: "LazyIcarus's Hub", invite: 'https://discord.gg/W4qkrNwUMk' }
}

/** Discord opens a post only for members of its server: the server of a post link and how to join it, when known. */
export function discordServerOf(url: string): { name: string; invite: string } | null {
  const id = /discord\.com\/channels\/(\d+)\//.exec(url)?.[1]
  return id ? DISCORD_SERVERS[id] ?? null : null
}

/**
 * Where to get a missing profile entry. Steam comes first (it updates itself), then LoversLab, then
 * Nexus Mods (opened in the player's own browser), then a Discord post; anything else has to be added by
 * hand from wherever it is linked.
 */
export function installSourceFor(
  catalog: Catalog,
  index: CatalogIndex,
  entry: { key: string; pack?: string; steamId?: string; from?: 'steam' | 'download' }
): InstallSource {
  if (entry.steamId && entry.from !== 'download') return { kind: 'steam', id: entry.steamId }
  const t = parseTargetKey(entry.key)
  if ('steamId' in t) return { kind: 'steam', id: t.steamId }
  if ('external' in t) {
    const ext = catalog.external.find((e) => e.id === t.external)
    return ext?.steamId ? { kind: 'steam', id: ext.steamId } : { kind: 'manual', url: ext?.url }
  }
  if (!('mod' in t)) return { kind: 'manual' }
  const found = index.mods.get(t.mod)
  if (!found) return { kind: 'manual' }
  const mod = found
  // An added mod names no pack: it loads what the mod needs, of a pick-one group the first (Community Beastmen's Light
  // version, a download, not its Steam full version). When all of that is a download, it comes from where that is.
  if (!entry.pack && !entry.from) {
    const groups = new Set<string>()
    const needed = mod.packs.filter((p) => !p.optional && (!p.exclusiveGroup || (!groups.has(p.exclusiveGroup) && !!groups.add(p.exclusiveGroup))))
    if (needed.length && needed.every((p) => p.from === 'download')) entry = { ...entry, pack: needed[0].file, from: 'download' }
  }
  // A pack that lives somewhere else than the mod's pages (a fix posted on Discord) comes from there.
  const elsewhere = entry.pack ? mod.packs.find((p) => p.file.toLowerCase() === entry.pack!.toLowerCase())?.url : undefined
  if (elsewhere) return /discord\.com/.test(elsewhere) ? { kind: 'discord', url: elsewhere } : { kind: 'manual', url: elsewhere }
  const ll = mod.sources.loverslab
  // A file the template loads from data (a download) comes from the mod's LoversLab page even when the
  // mod's main pack is on Steam (e.g. Azazel's Realm's "Play as Azazel" overwrite).
  if (entry.from === 'download' && ll && !ll.externalDownload) return { kind: 'loverslab', url: ll.url }
  const steam = mod.sources.steam?.find((s) => !s.removed && !s.title?.toLowerCase().includes('(removed)'))
  if (steam && mod.status !== 'superseded') return { kind: 'steam', id: steam.id }
  if (ll && !ll.externalDownload) return { kind: 'loverslab', url: ll.url }
  if (mod.sources.nexus) return { kind: 'nexus', url: `${mod.sources.nexus.url}?tab=files` }
  const dc = mod.sources.discord?.find((d) => d.messageUrl)?.messageUrl ?? mod.sources.downloads?.find((d) => d.url.includes('discord.com'))?.url
  if (dc) return { kind: 'discord', url: dc }
  return { kind: 'manual', url: ll?.url ?? mod.sources.downloads?.[0]?.url }
}

/**
 * Packs of a mod that the profile needs and that are not installed: the pack its template names, the mod's
 * packs that are neither optional nor a variant, and of a required pick-one group at least one. A mod with
 * only some of them (e.g. Kerberos' shared assets without the main ATB pack) is not installed. A named pack of a pick-one
 * group is there when any version of that group is installed. `only`: the named packs are all there is to it (an imported
 * list, which loads exactly the packs it names, whatever else the mod has).
 */
export function missingPacks(mod: Mod | undefined, templatePacks: string | string[] | undefined, installed: { file: string }[], exact: string[] = [], only = false): PackRef[] {
  const have = new Set(installed.map((p) => p.file.toLowerCase()))
  const strict = new Set(exact.map((p) => p.toLowerCase()))
  const out: PackRef[] = []
  const listed = (Array.isArray(templatePacks) ? templatePacks : templatePacks ? [templatePacks] : []).filter((p) => /\.pack$/i.test(p))
  let named: PackRef | undefined
  for (const t of listed) {
    const ref = mod?.packs.find((p) => p.file.toLowerCase() === t.toLowerCase())
    named ??= ref
    // Another version of the same pick-one group counts (the Steam copy of a mod the list names from LoversLab):
    // the launch loads the version that is installed. Not for a pack a mod in the profile needs exactly (`exact`).
    const otherVersion = !strict.has(t.toLowerCase()) && !!ref?.exclusiveGroup && !!mod?.packs.some((p) => p.exclusiveGroup === ref.exclusiveGroup && have.has(p.file.toLowerCase()))
    if (!have.has(t.toLowerCase()) && !otherVersion) out.push(ref ?? { file: t, from: 'download' })
  }
  if (only && listed.length) return out
  const groups = new Map<string, PackRef[]>()
  for (const p of mod?.packs ?? []) {
    if (p.optional) continue
    if (p.exclusiveGroup) groups.set(p.exclusiveGroup, [...(groups.get(p.exclusiveGroup) ?? []), p])
    else if (!have.has(p.file.toLowerCase()) && !out.some((o) => o.file.toLowerCase() === p.file.toLowerCase())) out.push(p)
  }
  for (const list of groups.values()) if (!list.some((p) => have.has(p.file.toLowerCase())) && !named) out.push(list[0])
  return out
}

const bare = (name: string) => name.toLowerCase().replace(/^[@!]+/, '')

/**
 * The name a downloaded pack is installed under. Discord drops leading "@" and "!" from the names of attached files
 * ("@Soil_Kislev_Corrupted_Units.pack" arrives as "Soil_Kislev_Corrupted_Units.pack"); the catalog and the templates
 * know the original name, so such a file gets it back. Anything else keeps its name.
 */
export function catalogPackName(file: string, packs: { file: string }[]): string {
  if (packs.some((p) => p.file.toLowerCase() === file.toLowerCase())) return file
  const hits = [...new Set(packs.filter((p) => bare(p.file) === bare(file)).map((p) => p.file))]
  return hits.length === 1 ? hits[0] : file
}

/** One file of a LoversLab download page. */
export interface DownloadRow {
  name: string
  href: string
  /** When it was uploaded (ISO), where the page says so. */
  date?: string
}

const stem = (name: string) => name.replace(/\.(7z|zip|rar|pack)$/i, '').toLowerCase()

/**
 * The LoversLab downloads (archive names without extension, from the pack analysis) that contain the
 * wanted packs. `wanted` = pack names a template asks for; without it, the mod's packs only count when
 * there is a single download anyway. Undefined = unknown, the player has to choose.
 */
export function archivesFor(mod: Mod, wanted?: string[]): string[] | undefined {
  const packs = wanted?.length ? mod.packs.filter((p) => wanted.some((w) => w.toLowerCase() === p.file.toLowerCase())) : []
  const archives = packs.map((p) => archiveOf(mod, p.file, p.archive))
  if (!archives.length || archives.some((a) => !a)) return undefined
  return [...new Set(archives as string[])]
}

/** The download that holds a pack: the analysed archive, or the pack itself when the page offers it directly. */
function archiveOf(mod: Mod, file: string, archive?: string): string | undefined {
  if (archive) return archive
  return mod.sources.downloads?.some((d) => d.name.toLowerCase() === file.toLowerCase()) ? stem(file) : undefined
}

/**
 * The packs of a mod a profile needs: the one its template names, else – for mods with one version per
 * character ("Miao Ying version", "Katarin version") – the versions for the profile's characters. Undefined
 * when that does not narrow it down (no match, or every version matches).
 */
export function wantedPacks(mod: Mod, templatePack: string | undefined, characters: string[] = []): string[] | undefined {
  if (templatePack && mod.packs.some((p) => p.file.toLowerCase() === templatePack.toLowerCase())) return [templatePack]
  const word = (s: string) => s.toLowerCase().replace(/[^a-z' ]/g, ' ').split(/\s+/).filter(Boolean)
  const names = characters.flatMap((c) => word(c).slice(0, 1)).filter((w) => w.length >= 4)
  if (!names.length || mod.packs.length < 2) return undefined
  const describe = (file: string) => [
    mod.packs.find((p) => p.file === file)?.note ?? '',
    ...(mod.sources.downloads ?? []).filter((d) => d.name.toLowerCase() === file.toLowerCase()).map((d) => d.description ?? '')
  ].join(' ')
  // Only the first words of a note count ("Katarin version; needs …"), not characters named as requirements.
  const forChar = mod.packs.filter((p) => {
    const head = word(describe(p.file).split(/[;:(]/)[0]).slice(0, 3)
    return names.some((n) => head.includes(n))
  })
  return forChar.length && forChar.length < mod.packs.length ? forChar.map((p) => p.file) : undefined
}

/**
 * The packs to download for a mod the install step lists: every missing download pack (`need`), with the profile's
 * version of a pick-one group (`wantedPacks`) – so a page with one file per pack (a base pack and six stage packs) is
 * done in one window instead of one round per file. Without `need`, as `wantedPacks`.
 */
export function packsToFetch(mod: Mod, templatePack: string | undefined, need: string[] | undefined, characters: string[] = []): string[] | undefined {
  const base = wantedPacks(mod, templatePack, characters)
  const ref = (f: string) => mod.packs.find((p) => p.file.toLowerCase() === f.toLowerCase())
  const missing = (need ?? []).filter((f) => ref(f))
  if (!missing.length) return base
  // Of a pick-one group: the pack the template names, else the version for the profile's characters.
  const chosen = [...(templatePack && ref(templatePack) ? [templatePack] : []), ...(wantedPacks(mod, undefined, characters) ?? [])]
  const out: string[] = []
  for (const f of missing) {
    const group = ref(f)!.exclusiveGroup
    const pick = group && !ref(f)!.optional ? chosen.find((b) => ref(b)?.exclusiveGroup === group) ?? f : f
    if (!out.includes(pick)) out.push(pick)
  }
  return out
}

/** A note for one file of a mod's download page, shown in the download window. */
export interface FileHint {
  name: string
  note?: string
  /** The profile uses this file. */
  wanted: boolean
  /** Files of one group are versions of the same part: any of them will do. */
  group?: string
}

/**
 * What a mod still lacks, in the player's words: "Hair (one of 4)" for a part that comes in versions, else the file's
 * name. A mod can be installed in part (a skin, but not the hair it needs), and the row has to say so.
 */
export function neededParts(mod: Mod | undefined, need: string[] | undefined, picked: string[] = []): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const f of need ?? []) {
    const ref = mod?.packs.find((p) => p.file.toLowerCase() === f.toLowerCase())
    if (ref?.exclusiveGroup) {
      if (seen.has(ref.exclusiveGroup)) continue
      seen.add(ref.exclusiveGroup)
      const n = mod!.packs.filter((p) => p.exclusiveGroup === ref.exclusiveGroup).length
      const group = mod!.fileGroups?.find((g) => g.group === ref.exclusiveGroup)?.label
      // A version the player picked by its name is wanted itself.
      if (ref.label && (ref.optional || picked.some((p) => p.toLowerCase() === f.toLowerCase()))) out.push(group && group !== 'Version' ? `${group}: ${ref.label}` : ref.label)
      else out.push(n > 1 ? say('{part} (one of {n})', { part: ref.note ?? group ?? f, n }) : ref.note ?? f)
    } else out.push(ref?.label ?? ref?.note ?? f)
  }
  return out
}

/** Of the wanted files of a download window, those still missing: another version of the same part counts as done. */
export function hintsLeft(hints: FileHint[], got: Set<string>): FileHint[] {
  const has = (h: FileHint) => got.has(h.name.toLowerCase())
  return hints.filter((h) => h.wanted && !has(h) && !(h.group && hints.some((x) => x.group === h.group && has(x))))
}

/**
 * What the download window tells the player about the files of a page: which one the profile uses
 * (`wanted` = pack names the template asks for) and what the others are, from the catalog's notes.
 */
export function downloadHints(mod: Mod, wanted?: string[]): FileHint[] {
  const want = new Set(archivesFor(mod, wanted) ?? [])
  const hints = new Map<string, FileHint>()
  const add = (name: string, note?: string) => {
    const key = stem(name)
    const old = hints.get(key)
    hints.set(key, { name: old?.name ?? name, note: old?.note ?? note, wanted: want.has(key) })
  }
  // The page's own size goes with it ("254 MB"), so the player can tell the files apart.
  for (const d of mod.sources.downloads ?? []) if (!/discord\.com/.test(d.url)) add(d.name, [d.description, d.note].filter(Boolean).join(' · ') || undefined)
  for (const p of mod.packs) if (p.archive) add(p.archive, p.note)
  return [...hints.values()]
}

/**
 * The same by pack name, for pages that do not show pack names (Nexus Mods lists files by title; the
 * window looks into each file's preview). Without template packs, the profile uses what the mod needs:
 * packs that are neither optional nor a variant, and of each required pick-one group the first (the usual one).
 */
export function packHints(mod: Mod, wanted?: string[]): FileHint[] {
  const want = new Set((wanted ?? []).map((w) => w.toLowerCase()))
  const useful = mod.packs.some((p) => want.has(p.file.toLowerCase()))
  const groups = new Set<string>()
  return mod.packs.map((p) => {
    let used: boolean
    if (useful) used = want.has(p.file.toLowerCase())
    else if (p.optional) used = false
    else if (p.exclusiveGroup) used = !groups.has(p.exclusiveGroup) && groups.add(p.exclusiveGroup).size > 0
    else used = true
    return { name: p.file, note: p.note, wanted: used, ...(p.exclusiveGroup ? { group: p.exclusiveGroup } : {}) }
  })
}

/**
 * Of files with the very same name the newest: an author uploaded it again and left the old one on the page
 * (Khalida's Corruption: khalida_corruption.zip twice). By the date the page gives, else by the file's number in its
 * link (r=…), which counts up with every upload. Null when neither tells them apart.
 */
function newestOf(hits: DownloadRow[]): DownloadRow | null {
  if (hits.length < 2) return hits[0] ?? null
  if (new Set(hits.map((r) => rowFile(r.name).toLowerCase())).size > 1) return null // "x.zip" and "x.pack" are no two uploads of one file
  for (const of of [(r: DownloadRow) => Date.parse(r.date ?? ''), (r: DownloadRow) => Number(/[?&]r=(\d+)/.exec(r.href)?.[1])]) {
    const [first, second] = [...hits].sort((a, b) => of(b) - of(a))
    if (hits.every((r) => !Number.isNaN(of(r))) && of(first) > of(second)) return first
  }
  return null
}

/**
 * The file name in a row's text: LoversLab's download list can put the size and date next to it in one line
 * ("khalida_corruption.zip 72.68 MB / October 12"), which then is no name the catalog knows.
 */
export const rowFile = (text: string): string => /^.*?\.(?:7z|zip|rar|pack)(?![\w.])/i.exec(text.trim())?.[0] ?? text.trim()

const rowsOf = (rows: DownloadRow[], archive: string) => rows.filter((r) => stem(rowFile(r.name)) === stem(archive))

/**
 * Which rows of a download page to fetch. A page with one file needs no choice; with several, every
 * wanted archive has to match one row (of several uploads of one file the newest), otherwise null (the player picks).
 */
export function pickDownloads(rows: DownloadRow[], archives?: string[]): DownloadRow[] | null {
  if (rows.length === 1) return rows
  if (!archives?.length) return null
  const picked: DownloadRow[] = []
  for (const a of archives) {
    const hit = newestOf(rowsOf(rows, a))
    if (!hit) return null
    picked.push(hit)
  }
  return picked
}

/**
 * Whether an archive without a pack means the catalog's source is broken: it is the one the catalog names for the mod, or the mod's
 * downloads are named nowhere. A page can offer other files too (samples, pictures, Blender sources) that never held one.
 */
export function shouldHoldPack(file: string, packs: { from?: string; archive?: string }[]): boolean {
  const downloads = packs.filter((p) => p.from !== 'steam')
  const named = downloads.flatMap((p) => (p.archive ? [stem(p.archive)] : []))
  return named.length ? named.includes(stem(rowFile(file))) : downloads.length > 0
}

/** Source files for modders (Blender models): nothing the game loads, so nothing to install. */
export const isResource = (mod: { tags: string[] } | undefined): boolean => !!mod?.tags.includes('modder-resource')

/** In the catalog for who looks for it, but the app recommends it nowhere (new and untried, with a known catch: its page says which). */
export const notSuggested = (mod: { tags: string[] } | undefined): boolean => !!mod?.tags.includes('not suggested')

/** Whether a file the catalog names is not on the page at all: then the catalog's source is out of date. */
export const missingOnPage = (rows: DownloadRow[], archives?: string[]): boolean => !!archives?.some((a) => !rowsOf(rows, a).length)
