import { createHash } from 'node:crypto'
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { tmpdir } from 'node:os'
import { deflateRawSync } from 'node:zlib'
import type { GameScan, InstalledPack } from '@shared/api'
import { fileKind, kindsOf, lineChanges, onlyData, RECIPE_LIMITS, type Recipe, type RecipeInside, type RecipeTable } from '@shared/recipes'
import { comparePacks } from './compare'
import { locateFiles, readAt, readPackFiles, type FileAt } from './pack'
import { applyRecipe, packsFor } from './recipe'
import { buildPack, inspectPack, tableHead } from './repair'

/**
 * Modding → Recipes: makes a recipe (main/recipe.ts) out of a mod and the modder's repaired version of it, and shows what one changes.
 * The same files give the same recipe. The modder's version may be the whole mod again or only the files they changed.
 */

const N = 8 // the shortest piece looked for in the original
const SOURCE = 1_500_000 // of a longer file not every place is remembered

/** The steps that make `t` from `s`: new bytes, bytes to copy, how far to jump before (from the end of the last copy). */
function delta(s: Buffer, t: Buffer): { steps: [number, number, number][]; fresh: Buffer[] } {
  const steps: [number, number, number][] = []
  const fresh: Buffer[] = []
  let from = 0 // of t, what no step has yet
  let end = 0 // of s, where the last copy ended
  const copy = (at: number, start: number, n: number) => {
    steps.push([start - from, n, at - end])
    if (start > from) fresh.push(t.subarray(from, start))
    from = start + n
    end = at + n
  }
  // Most files differ in a few places: what is the same at both ends needs no search.
  let head = 0
  while (head < s.length && head < t.length && s[head] === t[head]) head++
  let tail = 0
  while (tail < s.length - head && tail < t.length - head && s[s.length - 1 - tail] === t[t.length - 1 - tail]) tail++
  if (head < 16) head = 0
  if (tail < 16) tail = 0
  if (head) copy(0, 0, head)
  const stop = t.length - tail
  if (head < stop && s.length >= N) {
    const key = (b: Buffer, i: number) => (b.readUInt32LE(i) ^ Math.imul(b.readUInt32LE(i + 4), 0x9e3779b1)) >>> 0
    const places = new Map<number, number[]>()
    const stride = Math.ceil(s.length / SOURCE)
    for (let i = 0; i + N <= s.length; i += stride) {
      const k = key(s, i)
      const l = places.get(k)
      if (!l) places.set(k, [i])
      else if (l.length < 40) l.push(i)
    }
    const same = (i: number, j: number) => { let n = 0; while (i + n < s.length && j + n < stop && s[i + n] === t[j + n]) n++; return n }
    for (let p = head; p < stop;) {
      let best = same(end, p)
      let at = end
      if (best < 4) best = 0
      if (best < 64 && p + N <= stop) {
        for (const c of places.get(key(t, p)) ?? []) {
          const n = same(c, p)
          if (n >= N && n > best + (c === end ? 0 : 2)) { best = n; at = c }
        }
      }
      if (best) { copy(at, p, best); p += best } else p++
    }
  }
  if (tail) copy(s.length - tail, stop, tail)
  if (from < t.length || !t.length) { steps.push([t.length - from, 0, 0]); fresh.push(t.subarray(from)) }
  return { steps, fresh }
}

/** A recipe's data from its files, each with the original it is made from (empty: a new file). */
export function encode(files: { source: Buffer; data: Buffer }[]): string {
  const ops: number[] = []
  const fresh: Buffer[] = []
  const num = (n: number) => { do { const b = n % 128; n = Math.floor(n / 128); ops.push(n ? b | 128 : b) } while (n) }
  for (const f of files) {
    const d = delta(f.source, f.data)
    num(d.steps.length)
    for (const [add, copy, jump] of d.steps) { num(add); num(copy); num(jump < 0 ? -2 * jump - 1 : 2 * jump) }
    fresh.push(...d.fresh)
  }
  const head = Buffer.alloc(4)
  head.writeUInt32LE(ops.length)
  return deflateRawSync(Buffer.concat([head, Buffer.from(ops), ...fresh]), { level: 9 }).toString('base64')
}

const NOTES = /\.rpfm_reserved$/ // what RPFM keeps for itself in a pack
const pause = () => new Promise<void>((r) => setImmediate(r))

export interface Made { recipe: Recipe; /** Files of the mod that are not in the repaired version: a recipe cannot take files out. */ removed: string[]; stops: boolean; /** The packs it is made from, by their paths. */ used: string[] }

/** `originals`: the mod's packs, the one that was repaired first; only those a changed file comes from become part of the recipe. */
export async function makeRecipe(originals: string[], fixed: string, game: string): Promise<Made> {
  const want = (p: string) => !NOTES.test(p)
  const sources = await Promise.all(originals.map((p) => locateFiles(p, want)))
  const now = await locateFiles(fixed, want)
  const files: { path: string; from: number; source: Buffer; data: Buffer }[] = []
  let kept = 0
  let bytes = 0
  const whole = async (pack: string, at: FileAt, path: string) => {
    const b = await readAt(pack, at)
    if (!b) throw new Error(`${path} is compressed in a way the app cannot read.`)
    return b
  }
  for (const [path, at] of now) {
    const from = sources.findIndex((m) => m.has(path))
    const before = from < 0 ? undefined : sources[from].get(path)!
    const data = await whole(fixed, at, path)
    const source = before ? await whole(originals[from], before, path) : Buffer.alloc(0)
    if (before && source.equals(data)) { if (++kept % 50 === 0) await pause(); continue }
    if ((bytes += data.length) > RECIPE_LIMITS.result) throw new Error('Too much is new in it for a recipe: it holds only small changes, no models, pictures or whole mods.')
    if (files.push({ path, from, source, data }) > RECIPE_LIMITS.files) throw new Error('Too many files changed for a recipe.')
    if (files.length % 8 === 0) await pause()
  }
  if (!files.length) throw new Error('Both packs hold the same files: nothing is repaired.')
  const used = [...new Set(files.flatMap((f) => (f.from < 0 ? [] : [f.from])))].sort((a, b) => a - b)
  if (!used.length) used.push(0) // only new files: still a repair of this mod
  files.sort((a, b) => (a.path < b.path ? -1 : 1))
  const data = encode(files)
  if (data.length > RECIPE_LIMITS.data) throw new Error('Too much is new in it for a recipe: it holds only small changes, no models, pictures or whole mods.')
  const recipe: Recipe = {
    id: 'draft', game,
    packs: await Promise.all(used.map(async (i) => ({ file: basename(originals[i]), size: (await stat(originals[i])).size }))),
    files: files.map((f) => [f.path, f.from < 0 ? -1 : used.indexOf(f.from), createHash('sha256').update(f.data).digest('hex').slice(0, 32)]),
    data
  }
  const made = await applyRecipe(recipe, used.map((i) => originals[i]))
  if (!made || made.some((m, i) => !m.data.equals(files[i].data))) throw new Error('The recipe does not give your files back.')
  // A pack of only the changed files is no mod with files missing.
  const removed = kept > 0 ? [...sources[0].keys()].filter((p) => !now.has(p)) : []
  const stops = (await Promise.all(used.map((i) => inspectPack(originals[i]).catch(() => null)))).some(Boolean)
  return { recipe, removed: removed.length > sources[0].size / 2 ? [] : removed, stops, used: used.map((i) => originals[i]) }
}

/** What a recipe changes. With the mod on this PC down to the row and the line, else only its files. `names`: also what they are called in the game. */
export async function lookInside(r: Recipe, scan: GameScan, packs?: InstalledPack[], names = true): Promise<RecipeInside> {
  const paths = r.files.map((f) => String(f[0]))
  const out: RecipeInside = {
    id: r.id, game: r.game, packs: r.packs, kinds: kindsOf(paths), size: JSON.stringify(r).length, safe: onlyData(kindsOf(paths)), here: false,
    files: r.files.map((f) => ({ path: String(f[0]), kind: fileKind(String(f[0])), ...(f[1] === -1 ? { isNew: true } : {}) })), tables: [], scripts: []
  }
  const own = packs ?? packsFor(r, scan.packs)
  const after = own && (await applyRecipe(r, own.map((p) => p.path)).catch(() => null))
  if (!own || !after) return out
  out.here = true
  const before = new Map<string, Buffer>()
  for (const [i, p] of own.entries()) {
    const want = new Set(r.files.filter((f) => f[1] === i).map((f) => String(f[0]).toLowerCase()))
    for (const f of await readPackFiles(p.path, (x) => want.has(x.toLowerCase()))) if (f.data) before.set(f.path.toLowerCase(), f.data)
  }
  for (const f of after) {
    const old = before.get(f.path.toLowerCase())
    const kind = fileKind(f.path)
    if (kind === 'tables') {
      const [, table, file] = f.path.split('/')
      const a = old && tableHead(old), b = tableHead(f.data)
      const t: RecipeTable = { table: table.replace(/_tables$/, ''), file, ...(old ? {} : { isNew: true }), ...(b ? { rows: b.rows } : {}), ...(a && b && a.version !== b.version ? { from: a.version, to: b.version } : {}) }
      out.tables.push(t)
    } else if (kind === 'scripts' || kind === 'ui') out.scripts.push({ path: f.path, hunks: lineChanges(old?.toString('utf8') ?? '', f.data.toString('utf8')).slice(0, 400) })
  }
  if (!names) return out
  // The comparison of two versions tells units, events and texts by name: two small packs with the changed files, and the mod's texts for the names.
  const dir = await mkdtemp(join(tmpdir(), 'wh3lmm-recipe-'))
  try {
    const changed = new Set(after.map((f) => f.path.toLowerCase()))
    const texts = (await Promise.all(own.map((p) => readPackFiles(p.path, (x) => x.startsWith('text/') && x.endsWith('.loc') && !changed.has(x))))).flat().flatMap((f) => (f.data ? [{ path: f.path, data: f.data }] : []))
    const a = join(dir, 'before.pack'), b = join(dir, 'after.pack')
    await writeFile(a, buildPack([...[...before].map(([path, data]) => ({ path, data })), ...texts]))
    await writeFile(b, buildPack([...after, ...texts]))
    out.diff = (await comparePacks(a, b, scan)).diff
  } catch { /* the lists of files and tables are enough */ } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
  return out
}
