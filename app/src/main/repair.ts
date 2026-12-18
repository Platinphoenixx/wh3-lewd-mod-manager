import { mkdir, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { InstalledPack } from '@shared/api'
import { REPAIR_PREFIX } from '@shared/repair'
import { cachedPackIndex, readPackFiles } from './pack'
import { applyRecipe, fittingRecipes, packsFor, recipeFor } from './recipe'
import { readJson, writeJson } from './store'

/**
 * Mods from before game 9.0 that stop the game while it loads. Game 9.0 gave the table land_units_to_unit_abilites_junctions
 * a third column (culture, "*" for all); a mod that still has it in version 0 stops every start, whatever else it holds
 * (20 of 20 packs, launch tests 2026-12-12). The same rows as version 1 load again (13 of those 20): the app writes
 * them from the player's own file into a small pack of its own, under the same table file names, and loads it right above
 * the mod, so it takes the place of the old table. The mod's file stays as it is.
 * Mods that need more than that can have a recipe (recipe.ts): a whole tested repair, put together from the player's own copy.
 */

const OLD = 'land_units_to_unit_abilites_junctions_tables'
/** A table that stops the game in its old version too and is not only missing a column: the repair does not help. */
const WORSE = { table: 'cdir_military_generator_unit_qualities_tables', version: 1 }
/** The folder in the game's folder the repairs are written to (the mod list names it as a working directory). */
export const REPAIR_FOLDER = 'wh3lmm_repairs'

export interface TableHead { version: number; rows: number; at: number }

/** A db table's version, number of rows and where they start. */
export function tableHead(b: Buffer): TableHead | null {
  let i = 0
  let version = 0
  if (b.length >= 6 && b.readUInt32LE(0) === 0xfffcfefd) i = 6 + 2 * b.readUInt16LE(4) // the GUID
  if (b.length >= i + 8 && b.readUInt32LE(i) === 0xfffefdfc) {
    version = b.readInt32LE(i + 4)
    i += 8
  }
  if (b.length < i + 5) return null
  return { version, rows: b.readUInt32LE(i + 1), at: i + 5 }
}

/** The table in version 1: the rows of version 0 (ability, unit), each with "*" for the culture. Null when it is not version 0. */
export function repairTable(b: Buffer): Buffer | null {
  const h = tableHead(b)
  if (!h || h.version !== 0) return null
  const head = Buffer.alloc(13)
  head.writeUInt32LE(0xfffefdfc, 0)
  head.writeInt32LE(1, 4)
  head[8] = 1
  head.writeUInt32LE(h.rows, 9)
  const out: Buffer[] = [head]
  const star = Buffer.from([1, 0, 0x2a])
  let i = h.at
  for (let r = 0; r < h.rows; r++) {
    const from = i
    for (let f = 0; f < 2; f++) {
      if (i + 2 > b.length) return null
      i += 2 + b.readUInt16LE(i)
    }
    if (i > b.length) return null
    out.push(b.subarray(from, i), star)
  }
  return i === b.length ? Buffer.concat(out) : null // bytes left over: not the table this reads
}

/** A mod pack of the given files. No time stamp and no random ids: the same tables give the same pack on every PC. */
export function buildPack(files: { path: string; data: Buffer }[]): Buffer {
  const index = Buffer.concat(files.map((f) => {
    const size = Buffer.alloc(5)
    size.writeUInt32LE(f.data.length)
    return Buffer.concat([size, Buffer.from(`${f.path.replace(/\//g, '\\')}\0`, 'utf8')])
  }))
  const head = Buffer.alloc(28)
  head.write('PFH5', 0, 'latin1')
  head.writeUInt32LE(3, 4) // a mod
  head.writeUInt32LE(files.length, 16)
  head.writeUInt32LE(index.length, 20)
  return Buffer.concat([head, index, ...files.map((f) => f.data)])
}

const inTable = (table: string) => (path: string) => path.startsWith(`db/${table}/`)

/** What a pack's tables say: nothing old, an old table the app can write again, or more that stops the game. */
export async function inspectPack(path: string): Promise<'repairable' | 'broken' | null> {
  const { files } = await cachedPackIndex(path)
  if (!files.some((f) => inTable(OLD)(f.path) || inTable(WORSE.table)(f.path))) return null
  const read = await readPackFiles(path, (p) => inTable(OLD)(p) || inTable(WORSE.table)(p))
  const has = (table: string, version: number) => read.some((f) => {
    const h = inTable(table)(f.path) && f.data ? tableHead(f.data) : null
    return !!h && h.version === version && h.rows > 0
  })
  if (has(WORSE.table, WORSE.version)) return 'broken'
  return has(OLD, 0) ? 'repairable' : null
}

interface Seen { size: number; mtime: number; old: 'repairable' | 'broken' | null }
/** What the player had repaired, by file; it holds for exactly that file (an update of the mod ends it). */
interface Repair { size: number; mtime: number; failed?: boolean; /** Repaired with this recipe; a mark from before it existed counts for nothing. */ recipe?: string }
let seen: Record<string, Seen> | null = null
const REPAIRS = 'repairs.json'

/** Does the installed game want the new table? A game from before 9.0 still reads the old one. */
async function gameWantsNew(dataPath: string): Promise<boolean> {
  const [own] = await readPackFiles(join(dataPath, 'db.pack'), (p) => p === `db/${OLD}/data__`).catch(() => [])
  return !!own?.data && tableHead(own.data)?.version === 1
}

/** Marks the packs that stop the game (`old`) and those the player had repaired (`repaired`). Each file is looked at once. */
export async function markOldPacks(packs: InstalledPack[], dataPath: string | null): Promise<void> {
  if (!dataPath || !packs.length) return
  seen ??= await readJson<Record<string, Seen>>('old-tables.json', {})
  const known = seen
  const next: Record<string, Seen> = {}
  let changed = Object.keys(known).length !== packs.length
  for (const p of packs) {
    let k: Seen | undefined = known[p.path]
    if (!k || k.size !== p.size || k.mtime !== p.mtime) {
      k = { size: p.size, mtime: p.mtime, old: await inspectPack(p.path).catch(() => null) }
      changed = true
    }
    next[p.path] = k
  }
  seen = next
  if (changed) await writeJson('old-tables.json', next).catch(() => {})
  const withRecipe = packs.filter((p) => recipeFor(p))
  if ((!withRecipe.length && !packs.some((p) => next[p.path].old)) || !(await gameWantsNew(dataPath))) return
  for (const { recipe, packs: own } of await fittingRecipes(withRecipe)) for (const p of own) p.recipe = { id: recipe.id, game: recipe.game }
  const repairs = await readJson<Record<string, Repair>>(REPAIRS, {})
  for (const p of packs) {
    const old = p.recipe ? 'repairable' : next[p.path].old
    if (!old) continue
    const r = repairs[p.path]
    const holds = !!r && r.size === p.size && r.mtime === p.mtime && r.recipe === p.recipe?.id
    p.old = holds && r.failed ? 'broken' : old
    if (holds && !r.failed && old === 'repairable') p.repaired = true
  }
}

/** Repairs the packs from now on, or (`on` false) loads them as they are again. */
export async function setRepair(packs: InstalledPack[], on: boolean): Promise<void> {
  const repairs = await readJson<Record<string, Repair>>(REPAIRS, {})
  for (const p of packs) {
    if (on) repairs[p.path] = { size: p.size, mtime: p.mtime, recipe: p.recipe?.id }
    else delete repairs[p.path]
  }
  await writeJson(REPAIRS, repairs)
}

/** The game stopped on a pack although it was repaired: it has more faults, so the app does not offer the repair again. */
export async function repairFailed(packs: InstalledPack[]): Promise<void> {
  const repairs = await readJson<Record<string, Repair>>(REPAIRS, {})
  for (const p of packs) repairs[p.path] = { size: p.size, mtime: p.mtime, recipe: p.recipe?.id, failed: true }
  await writeJson(REPAIRS, repairs)
}

/** Before a start: writes the repairs of the repaired packs among `packs` and puts each right above its mod. */
export async function withRepairs(packs: InstalledPack[], gamePath: string): Promise<InstalledPack[]> {
  const dir = join(gamePath, REPAIR_FOLDER)
  await rm(dir, { recursive: true, force: true }).catch(() => {}) // those of the last start
  const out: InstalledPack[] = []
  const done = new Set<string>()
  for (const p of packs) {
    // One pack for all of a recipe's, above the first of them. Not all in the list: nothing a recipe could be made from.
    const recipe = p.repaired && p.recipe ? recipeFor(p) : undefined
    const own = recipe && packsFor(recipe, packs)
    if (p.repaired && (recipe ? own && !done.has(recipe.id) : true)) {
      if (recipe) done.add(recipe.id)
      const files = recipe ? await applyRecipe(recipe, own!.map((x) => x.path)) : (await readPackFiles(p.path, inTable(OLD))).flatMap((f) => {
        const data = f.data && repairTable(f.data)
        return data ? [{ path: f.path, data }] : []
      })
      if (!files?.length) throw new Error(`${p.file} could not be repaired`)
      await mkdir(dir, { recursive: true })
      const pack = buildPack(files)
      const file = `${REPAIR_PREFIX}${p.file}`
      const path = join(dir, file)
      await writeFile(path, pack)
      // Loaded from its own folder, like a Workshop pack.
      out.push({ file, source: 'workshop', path, size: pack.length, mtime: (await stat(path)).mtimeMs })
    }
    out.push(p)
  }
  return out
}

