import { mkdir, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { InstalledPack } from '@shared/api'
import { REPAIR_PREFIX } from '@shared/repair'
import { cachedPackIndex, readPackFiles } from './pack'
import { rating } from '@shared/recipes'
import { applyRecipe, fittingRecipes, knownRecipe, loadRecipes, packsFor, needsRecipe, notForRecipe, recipeInfo, tableIsEnough } from './recipe'
import { readJson, writeJson } from './store'

/**
 * Mods from before game 9.0 that stop the game while it loads. Game 9.0 gave the table land_units_to_unit_abilites_junctions
 * a third column (culture, "*" for all); a mod that still has it in version 0 stops every start, whatever else it holds
 * (20 of 20 packs, launch tests 2026-12-12). The same rows as version 1 load again (13 of those 20): the app writes
 * them from the player's own file into a small pack of its own, under the same table file names, and loads it right above
 * the mod, so it takes the place of the old table. The mod's file stays as it is.
 * Mods that need more than that can have a recipe (recipe.ts): a whole tested repair, put together from the player's own copy – one that
 * comes with the app, or one a player shared (Modding → Recipes), which may also repair a mod that starts but has a fault in the game.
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
interface Repair { size: number; mtime: number; failed?: boolean; /** Repaired with this recipe (none: the old table written again). */ recipe?: string; /** Repairs the game still stopped on: recipe ids, '' for the table. */ tried?: string[] }
const triedOf = (r?: Repair): string[] => r?.tried ?? (r?.failed ? [r.recipe ?? ''] : [])
let seen: Record<string, Seen> | null = null
const REPAIRS = 'repairs.json'

/** Does the installed game want the new table? A game from before 9.0 still reads the old one. */
async function gameWantsNew(dataPath: string): Promise<boolean> {
  const [own] = await readPackFiles(join(dataPath, 'db.pack'), (p) => p === `db/${OLD}/data__`).catch(() => [])
  return !!own?.data && tableHead(own.data)?.version === 1
}

/**
 * Marks the packs that stop the game (`old`) and those the player had repaired (`repaired`). Each file is looked at once. Of several repairs
 * for one pack the one the player uses stays; else the app's own comes first, then the best rated of the community's; a fix players do not
 * mostly say works gives way to the app writing the old table again, where the launch tests showed that this is enough. For a mod with a
 * recipe of the app's own the table alone never counts: whoever repaired it before that recipe existed (app 0.8 to 1.0.1) is asked again.
 */
export async function markOldPacks(packs: InstalledPack[], dataPath: string | null, catalogUrl?: string): Promise<void> {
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
  const repairs = await readJson<Record<string, Repair>>(REPAIRS, {})
  const current = (p: InstalledPack) => { const r = repairs[p.path]; return r && r.size === p.size && r.mtime === p.mtime ? r : undefined }
  const inUse = new Set(packs.flatMap((p) => { const r = current(p); return r?.recipe && !r.failed ? [r.recipe] : [] }))
  await loadRecipes(packs, inUse, catalogUrl).catch(() => {})
  const fitting = await fittingRecipes(packs, undefined, inUse)
  // The recipe is for the files the Workshop has: with others here, downloading them again helps (a fix kit players passed around changes them in place).
  for (const p of notForRecipe(packs, new Set(fitting.flatMap((f) => f.packs)))) p.differs = true
  if (!fitting.length && !packs.some((p) => next[p.path].old)) return
  const wantsNew = await gameWantsNew(dataPath)
  const table = (p: InstalledPack) => wantsNew && next[p.path].old === 'repairable' && !needsRecipe(p.file) && !triedOf(current(p)).includes('')
  const there = new Set(fitting.map((f) => f.recipe.id))
  // What the player uses: '' is the table, null nothing – also when the fix is gone (its sender took it back), so another can take its place.
  const active = (p: InstalledPack): string | null => { const r = current(p); return !r || r.failed ? null : !r.recipe ? (needsRecipe(p.file) ? null : '') : there.has(r.recipe) ? r.recipe : null }
  // The app's own recipes are for game 9.0; what a player shared says itself whether the game stops without it. A recipe is for all of its
  // packs or for none, so what speaks against it at one of them counts for the others too.
  const usable = fitting.filter((f) => recipeInfo(f.recipe.id) || wantsNew)
  const open = new Set(usable.filter(({ recipe: { id }, packs: own }) => own.some((p) => active(p) === id) || (
    !own.some((p) => triedOf(current(p)).includes(id) || (active(p) !== null && active(p) !== id))
    && !(recipeInfo(id) && rating(recipeInfo(id)!.votes) !== 'good' && own.some((p) => table(p) && tableIsEnough(p.file))))).map((f) => f.recipe.id))
  for (const p of packs) {
    const options = usable.filter((f) => f.packs.includes(p)).map((f) => f.recipe)
    const old = wantsNew ? next[p.path].old : null
    if (!old && !options.length) continue
    const now = active(p)
    const left = options.filter((o) => open.has(o.id))
    const recipe = now === '' && table(p) ? undefined : left.find((o) => o.id === now) ?? left[0]
    const info = recipe && recipeInfo(recipe.id)
    const stops = !!old || options.some((o) => { const i = recipeInfo(o.id); return i ? !!i.stops : true })
    if (recipe) p.recipe = { id: recipe.id, game: recipe.game, ...(info ? { by: info.by } : {}) }
    if (stops) p.old = recipe || table(p) ? 'repairable' : 'broken'
    if (now !== null && (recipe ? recipe.id === now : table(p) && now === '')) p.repaired = true
  }
}

/** Repairs the packs from now on (with the recipe the scan chose, or `recipe`), or (`on` false) loads them as they are again. */
export async function setRepair(packs: InstalledPack[], on: boolean, recipe?: string): Promise<void> {
  const repairs = await readJson<Record<string, Repair>>(REPAIRS, {})
  for (const p of packs) {
    const was = repairs[p.path]?.size === p.size && repairs[p.path].mtime === p.mtime ? triedOf(repairs[p.path]) : []
    const id = recipe ?? p.recipe?.id
    const tried = was.filter((x) => !on || x !== (id ?? ''))
    if (on) repairs[p.path] = { size: p.size, mtime: p.mtime, recipe: id, ...(tried.length ? { tried } : {}) }
    else if (tried.length) repairs[p.path] = { size: p.size, mtime: p.mtime, failed: true, tried }
    else delete repairs[p.path]
  }
  await writeJson(REPAIRS, repairs)
}

/** The game stopped on a pack although it was repaired: it has more faults, so the app does not offer this repair again. */
export async function repairFailed(packs: InstalledPack[]): Promise<void> {
  const repairs = await readJson<Record<string, Repair>>(REPAIRS, {})
  for (const p of packs) repairs[p.path] = { size: p.size, mtime: p.mtime, recipe: p.recipe?.id, failed: true, tried: [...new Set([...triedOf(repairs[p.path]), p.recipe?.id ?? ''])] }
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
    const recipe = p.repaired && p.recipe ? knownRecipe(p.recipe.id) : undefined
    if (p.repaired && p.recipe && !recipe) throw new Error(`the fix for ${p.file} is not there`)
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

