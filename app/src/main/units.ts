import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { InstalledPack, UnitGap } from '@shared/api'
import { missingUnits, whoHas, type PackUnits, type UnitPack } from '@shared/units'
import type { ModRule } from '@shared/modrules'
import { rowsByKey } from './keytables'
import { makePiece, planRules, Reader } from './modrules'
import { cachedPackIndex, readPackFiles } from './pack'
import { applyRecipe, knownRecipe, packsFor } from './recipe'
import { readJson, writeJson } from './store'

/** Reads which units packs bring and name (shared/units.ts says what for). Each file is looked at once (userData/units.json). */

const BRINGS = 'main_units_tables'
const NAMES = ['units_to_groupings_military_permissions_tables', 'units_to_exclusive_faction_permissions_tables']
const TABLE = new RegExp(`^db[\\\\/](${[BRINGS, ...NAMES].join('|')})[\\\\/]`, 'i')
const isUnits = (path: string) => TABLE.test(path)

export function unitsIn(files: { path: string; data: Buffer | null }[], needs: string[] = []): PackUnits {
  const out: PackUnits = { tables: {}, ...(needs.length ? { needs } : {}) }
  for (const f of files) {
    const table = TABLE.exec(f.path)?.[1].toLowerCase()
    if (!table) continue
    const keys = f.data && rowsByKey(table, f.data)?.map(([k]) => k)
    if (!keys) { out.unread = true; continue }
    out.tables[f.path.replace(/\\/g, '/')] = { [table === BRINGS ? 'has' : 'names']: [...new Set(keys)].filter(Boolean) }
  }
  return out
}

interface Seen { size: number; mtime: number; units: PackUnits }
const SEEN = 'units.json'
let seen: Record<string, Seen> | undefined

async function read(paths: string[]): Promise<Map<string, PackUnits>> {
  const known = (seen ??= await readJson<Record<string, Seen>>(SEEN, {}))
  const out = new Map<string, PackUnits>()
  let changed = false
  const todo = [...new Set(paths)]
  const work = async () => {
    for (let p = todo.shift(); p; p = todo.shift()) {
      try {
        // The file as it is now: the player may just have replaced it.
        const { size, mtimeMs: mtime } = await stat(p)
        if (known[p]?.size !== size || known[p].mtime !== mtime) {
          const index = await cachedPackIndex(p)
          known[p] = { size, mtime, units: unitsIn(index.files.some((f) => isUnits(f.path)) ? await readPackFiles(p, isUnits) : [], index.dependencies) }
          changed = true
        }
        out.set(p, known[p].units)
      } catch {
        out.set(p, { tables: {}, unread: true })
      }
    }
  }
  await Promise.all([work(), work(), work(), work()])
  if (changed) await writeJson(SEEN, known).catch(() => {})
  return out
}

/** Before a start: units the list names that neither it nor the game has, with the packs that may be too old or that have them. */
export async function unitGaps(list: InstalledPack[], installed: InstalledPack[], dataPath: string, rules: Pick<ModRule, 'take'>[] = []): Promise<UnitGap[]> {
  const own = join(dataPath, 'db.pack')
  const data = installed.filter((p) => p.source === 'data')
  const units = await read([own, ...list.map((p) => p.path), ...data.map((p) => p.path)])
  const game = units.get(own)!
  if (game.unread) return []
  const asUnit = (p: InstalledPack): UnitPack<string> => ({ pack: p.path, file: p.file, units: units.get(p.path)!, inData: p.source === 'data' })
  const loaded: UnitPack<string>[] = []
  const done = new Set<string>()
  for (const p of list) {
    // A repaired mod's tables are those of its repair, which loads right above it (repair.ts).
    const recipe = p.repaired && p.recipe && !done.has(p.recipe.id) ? knownRecipe(p.recipe.id) : undefined
    const packs = recipe && packsFor(recipe, list)
    if (recipe && packs) {
      done.add(recipe.id)
      const files = await applyRecipe(recipe, packs.map((x) => x.path))
      if (files) loaded.push({ pack: p.path, file: `repair of ${p.file}`, units: unitsIn(files) })
    }
    loaded.push(asUnit(p))
  }
  // What rules take out of these tables lies on top, as at the start (modrules.ts).
  if (rules.length) {
    // (Tables of a mod repaired by a recipe are the repair's, put in above: the mod's own must not hide them.)
    const pieces = (await planRules(list, rules, dataPath)).pieces.filter((p) => isUnits(p.path) && !list.some((x) => x.path === p.from && x.repaired && x.recipe))
    const read = new Reader(new Set(pieces.flatMap((p) => [p.path, `db/${p.path.split('/')[1]}/data__`])))
    const files = (await Promise.all(pieces.map(async (p) => ({ path: p.path, data: await makePiece(p, read).catch(() => null) })))).filter((f) => f.data)
    if (files.length) loaded.unshift({ pack: list[0].path, file: 'rules', units: unitsIn(files) })
  }
  const gaps = missingUnits(loaded, Object.values(game.tables).flatMap((t) => t.has ?? []), data.map(asUnit))
  if (!gaps.length) return []
  const inList = new Set(list.map((p) => p.path))
  const rest = installed.filter((p) => !inList.has(p.path))
  for (const [p, u] of await read(rest.map((p) => p.path))) units.set(p, u)
  return gaps.map((g) => {
    const who = whoHas(g.units, rest.map(asUnit))
    return { path: g.pack, units: g.units, old: g.old, has: who.packs, left: who.left }
  })
}
