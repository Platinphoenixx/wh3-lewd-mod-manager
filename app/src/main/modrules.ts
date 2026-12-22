import { createHash } from 'node:crypto'
import { mkdir, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { InstalledPack } from '@shared/api'
import { canBeEmpty, takesPath, type ModRule, type RuleCheck, type RuleTake } from '@shared/modrules'
import { REPAIR_PREFIX } from '@shared/repair'
import { emptyTable, openAny, withoutRows } from './anytable'
import { newLoc, openLoc, writeLoc } from './dbtable'
import { parseManifest } from './game'
import { cachedPackIndex, locateFiles, readAt, readPackIndex, type FileAt } from './pack'
import { copyPack } from './packwrite'

/**
 * Applies rules (shared/modrules.ts) to a list right before a start, after the repairs. For every path a rule takes out of a pack the app works out what
 * the game would load without it – the next pack of the list that has it, else the game's own file, else an empty table, text file or script – and
 * puts that into one pack on top. Nobody's file is changed. A file only that pack has, of a kind that cannot be empty, and what a pack declares as
 * required are only gone in a copy of the pack without them, which is loaded in its place. The same files and rules give the same packs on every PC.
 */

export const RULES_FOLDER = 'wh3lmm_rules'
const ON_TOP = '!!!wh3lmm_rules.pack'
const NOTE = 'made.json'
const low = (s: string) => s.toLowerCase()
const tableOf = (path: string) => path.split('/')[1] ?? ''

// ---- the game's own files ------------------------------------------------------------------------------------------------

/** The game's own packs (data/manifest.txt names them). */
async function gamePacks(dataPath: string): Promise<string[]> {
  const names = parseManifest(await readFile(join(dataPath, 'manifest.txt'), 'utf8').catch(() => ''))
  return existsSync(dataPath) ? readdirSync(dataPath).filter((f) => /\.pack$/i.test(f) && names.has(low(f))).sort().map((f) => join(dataPath, f)) : []
}
/** Which of these paths the game has, and in which of its packs. A look through all of its indexes takes under a second, so nothing is kept. */
export async function findInGame(dataPath: string | null, wanted: Set<string>): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (!dataPath || !wanted.size) return out
  const todo = await gamePacks(dataPath)
  const work = async () => {
    for (let p = todo.shift(); p; p = todo.shift()) {
      const index = await readPackIndex(p).catch(() => null)
      for (const f of index?.files ?? []) if (wanted.has(f.path)) out.set(f.path, p)
    }
  }
  await Promise.all([work(), work(), work(), work()])
  return out
}

/** Single files out of many packs; where they lie is looked up once per pack. */
export class Reader {
  private at = new Map<string, Promise<Map<string, FileAt>>>()
  constructor(private want: Set<string>) {}
  async read(pack: string, path: string): Promise<Buffer | null> {
    if (!this.at.has(pack)) this.at.set(pack, locateFiles(pack, (p) => this.want.has(p)))
    const at = (await this.at.get(pack)!).get(path)
    return at ? readAt(pack, at) : null
  }
}

// ---- what a list becomes -------------------------------------------------------------------------------------------------

type Piece = { path: string; from: string } & ({ kind: 'file' } | { kind: 'rows'; keys: string[]; set: Map<string, Record<string, string>> } | { kind: 'empty'; game?: string })
export interface RulePlan extends RuleCheck {
  /** Goes on top: a file of a pack as it is, without some rows, or an empty one. */
  pieces: Piece[]
}

const isRepair = (p: InstalledPack) => low(p.file).startsWith(REPAIR_PREFIX)

export async function planRules(list: InstalledPack[], rules: Pick<ModRule, 'take'>[], dataPath: string | null): Promise<RulePlan> {
  const plan: RulePlan = { gone: [], idle: [], same: [], copies: [], over: [], twice: [], instead: [], size: 0, pieces: [] }
  const index = new Map<InstalledPack, Map<string, number>>()
  for (const p of list) index.set(p, new Map((await cachedPackIndex(p.path).catch(() => ({ files: [] as { path: string; size: number }[] }))).files.map((f) => [f.path, f.size])))
  const has = (p: InstalledPack, path: string) => index.get(p)!.has(path)

  const out = new Map<InstalledPack, Set<string>>()
  const rows = new Map<InstalledPack, Map<string, Set<string>>>()
  const sets = new Map<InstalledPack, Map<string, Map<string, Record<string, string>>>>()
  const needs = new Map<InstalledPack, Set<string>>()
  const use = new Map<string, string>()
  const add = <K, V>(m: Map<K, Set<V>>, k: K, v: V) => { const s = m.get(k); if (s) s.add(v); else m.set(k, new Set([v])) }
  for (const t of rules.flatMap((r) => r.take)) {
    const own = list.find((p) => low(p.file) === low(t.pack))
    if (!own) continue
    // A repaired mod is loaded with its repair right above it: what is taken out of the mod is taken out of that too.
    const both = [own, ...(own.repaired ? list.filter(isRepair) : [])]
    const taken = takesPath(t.files ?? [])
    for (const p of both) for (const path of index.get(p)!.keys()) if (taken(path)) add(out, p, path)
    for (const f of t.files ?? []) if (!(f.endsWith('/') ? [...index.get(own)!.keys()].some((x) => x.startsWith(low(f))) : both.some((p) => has(p, low(f))))) plan.gone.push({ pack: own.file, path: f })
    for (const r of t.rows ?? []) {
      const path = low(r.file)
      if (!both.some((p) => has(p, path))) { plan.gone.push({ pack: own.file, path: r.file }); continue }
      for (const p of both) if (has(p, path)) { const m = rows.get(p) ?? new Map<string, Set<string>>(); rows.set(p, m); r.keys.forEach((k) => add(m, path, k)) }
    }
    for (const s of t.set ?? []) {
      const path = low(s.file)
      if (!both.some((p) => has(p, path))) { plan.gone.push({ pack: own.file, path: s.file }); continue }
      for (const p of both) if (has(p, path)) {
        const files = sets.get(p) ?? new Map<string, Map<string, Record<string, string>>>(), of = files.get(path) ?? new Map<string, Record<string, string>>()
        sets.set(p, files.set(path, of.set(s.key, { ...s.values, ...of.get(s.key) }))) // of two rules for one value the first counts
      }
    }
    for (const [path, from] of Object.entries(t.use ?? {})) if (taken(low(path))) use.set(low(path), low(from))
    if (t.needs?.length) { const d = (await cachedPackIndex(own.path)).dependencies.map(low); for (const n of t.needs) d.includes(low(n)) ? add(needs, own, low(n)) : plan.gone.push({ pack: own.file, path: n }) }
  }

  const touched = new Set([...[...out.values()].flatMap((s) => [...s]), ...[...rows.values(), ...sets.values()].flatMap((m) => [...m.keys()])])
  const inGame = await findInGame(dataPath, new Set([...touched, ...[...touched].filter((p) => p.startsWith('db/')).map((p) => `db/${tableOf(p)}/data__`)]))
  const drop = new Map<InstalledPack, Set<string>>()
  const instead = new Map<string, { files: number; rows: number }>()
  const counts = (from: string, files: number, n = 0) => { const c = instead.get(from) ?? { files: 0, rows: 0 }; c.files += files; c.rows += n; instead.set(from, c) }
  const nameOf = (p: InstalledPack) => (isRepair(p) ? p.file.slice(REPAIR_PREFIX.length) : p.file)

  for (const path of [...touched].sort()) {
    const holders = list.filter((p) => has(p, path))
    const first = holders[0]
    const left = holders.filter((p) => !out.get(p)?.has(path))
    const wish = use.get(path)
    const picked = wish === undefined ? undefined : wish === '' ? null : holders.find((p) => low(p.file) === wish)
    const winner = picked ?? (picked === null && inGame.has(path) ? undefined : left[0])
    const keys = winner && rows.get(winner)?.get(path)
    const set = winner && sets.get(winner)?.get(path)
    if (winner === first && !keys && !set) {
      const by = nameOf(first)
      for (const p of holders) if (p !== first && !isRepair(p) && (out.get(p)?.has(path) || rows.get(p)?.has(path) || sets.get(p)?.has(path))) plan.idle.push({ pack: p.file, path, by })
      continue
    }
    if (winner) {
      plan.pieces.push(keys || set ? { path, from: winner.path, kind: 'rows', keys: [...(keys ?? [])].sort(), set: set ?? new Map() } : { path, from: winner.path, kind: 'file' })
      plan.size += index.get(winner)!.get(path)!
      if (winner !== first) counts(nameOf(winner), 1)
      if (keys) counts('', 0, keys.size)
      if (set) counts('=', 0, [...set].reduce((n, [k, v]) => n + (keys?.has(k) ? 0 : Object.keys(v).length), 0))
    } else if (inGame.has(path)) {
      plan.pieces.push({ path, from: inGame.get(path)!, kind: 'file' })
      plan.size += index.get(first)!.get(path)! // about: the game's own is of the same kind
      counts('', 1)
    } else if (canBeEmpty(path)) {
      plan.pieces.push({ path, from: first.path, kind: 'empty', ...(path.startsWith('db/') ? { game: inGame.get(`db/${tableOf(path)}/data__`) } : {}) })
      counts('-', 1)
    } else {
      for (const p of holders) if (!isRepair(p)) add(drop, p, path)
      counts('-', 1)
    }
  }
  for (const p of new Set([...drop.keys(), ...needs.keys()])) plan.copies.push({ pack: p.file, size: p.size, files: [...(drop.get(p) ?? [])].sort(), needs: [...(needs.get(p) ?? [])].sort() })
  plan.instead = [...instead].map(([from, c]) => ({ from, ...c }))
  return plan
}

/** One piece as it goes into the pack on top; null when it cannot be made (a table the app cannot read row by row). */
export async function makePiece(p: Piece, read: Reader): Promise<Buffer | null> {
  const b = await read.read(p.from, p.path)
  if (!b) return null
  if (p.kind === 'file') return b
  const loc = p.path.endsWith('.loc')
  if (p.kind === 'empty') {
    if (loc) return writeLoc(newLoc(p.path))
    if (!p.path.startsWith('db/')) return Buffer.from('-- taken out by a rule\n')
    return emptyTable(b, p.game ? await read.read(p.game, `db/${tableOf(p.path)}/data__`) : null)
  }
  if (!loc) return withoutRows(tableOf(p.path), b, p.keys, p.set)?.data ?? null
  const f = openLoc(p.path, b)
  const keys = new Set(p.keys)
  return f && writeLoc({ ...f, texts: f.texts.filter((x) => !keys.has(x.key)).map((x) => { const v = p.set.get(x.key)?.text; return v === undefined ? x : { ...x, text: v } }) })
}
const readerFor = (plan: RulePlan) => new Reader(new Set(plan.pieces.flatMap((p) => [p.path, ...(p.kind === 'empty' && p.path.startsWith('db/') ? [`db/${tableOf(p.path)}/data__`] : [])])))

/** The pack on top, written piece by piece: textures can make it large. */
async function writeOnTop(path: string, plan: RulePlan): Promise<number> {
  const read = readerFor(plan)
  const temp = `${path}.new`
  const names = plan.pieces.map((p) => Buffer.from(`${p.path.replace(/\//g, '\\')}\0`, 'utf8'))
  const indexSize = names.reduce((n, b) => n + 5 + b.length, 0)
  const sizes: number[] = []
  const fh = await open(temp, 'w')
  try {
    let at = 28 + indexSize
    for (const p of plan.pieces) {
      const data = await makePiece(p, read)
      if (!data) throw new Error(`${p.path} could not be read`)
      for (let d = 0; d < data.length;) d += (await fh.write(data, d, data.length - d, at + d)).bytesWritten
      at += data.length
      sizes.push(data.length)
    }
    const head = Buffer.alloc(28)
    head.write('PFH5', 0, 'latin1')
    head.writeUInt32LE(3, 4) // a mod; no time stamp, so the same files give the same pack
    head.writeUInt32LE(sizes.length, 16)
    head.writeUInt32LE(indexSize, 20)
    await fh.write(Buffer.concat([head, ...names.flatMap((n, i) => { const s = Buffer.alloc(5); s.writeUInt32LE(sizes[i]); return [s, n] })]), 0, 28 + indexSize, 0)
    await fh.sync()
  } finally {
    await fh.close()
  }
  await rm(path, { force: true })
  await rename(temp, path)
  return (await stat(path)).size
}

const copyName = (file: string) => `wh3lmm_without_${file}`
interface Made { sign: string; onTop: boolean; copies: string[] }

/** The list with the rules applied. What was made for the last start is used again when nothing it is made from has changed. */
export async function withRules(list: InstalledPack[], rules: ModRule[], gamePath: string, dataPath: string | null): Promise<InstalledPack[]> {
  const dir = join(gamePath, RULES_FOLDER)
  if (!rules.length) { await rm(dir, { recursive: true, force: true }).catch(() => {}); return list }
  const manifest = dataPath ? await stat(join(dataPath, 'manifest.txt')).then((s) => `${s.size}:${s.mtimeMs}`).catch(() => '') : ''
  // A repair is written anew at each start, so its size stands for it (and the mod's own file, which is in the list too).
  const sign = createHash('sha256').update(JSON.stringify([3, manifest, rules.map((r) => r.take), list.map((p) => [p.file, p.size, isRepair(p) ? 0 : p.mtime])])).digest('hex')
  const at = async (file: string): Promise<InstalledPack> => { const path = join(dir, file), s = await stat(path); return { file, source: 'workshop', path, size: s.size, mtime: s.mtimeMs } }
  const result = async (m: Made) => {
    const copies = new Map(m.copies.map((f) => [low(f), copyName(f)]))
    const rest = await Promise.all(list.map((p) => (copies.has(low(p.file)) ? at(copies.get(low(p.file))!) : p)))
    return m.onTop ? [await at(ON_TOP), ...rest] : rest
  }
  const before = await readFile(join(dir, NOTE), 'utf8').then((t) => JSON.parse(t) as Made).catch(() => null)
  if (before?.sign === sign) { const r = await result(before).catch(() => null); if (r) return r }
  const plan = await planRules(list, rules, dataPath)
  await rm(dir, { recursive: true, force: true })
  await mkdir(dir, { recursive: true })
  const made: Made = { sign, onTop: plan.pieces.length > 0, copies: plan.copies.map((c) => c.pack) }
  if (made.onTop) await writeOnTop(join(dir, ON_TOP), plan)
  for (const c of plan.copies) await copyPack(list.find((p) => low(p.file) === low(c.pack))!.path, join(dir, copyName(c.pack)), new Set(c.files), new Set(c.needs))
  const r = await result(made)
  await writeFile(join(dir, NOTE), JSON.stringify(made), 'utf8')
  return r
}

/** Rows with the same key in another mod's file of the table: the game takes the one whose file name sorts first, whatever the packs' order. */
async function preferred(list: InstalledPack[], piece: Piece & { kind: 'rows' }, pack: string): Promise<RuleCheck['over']> {
  const folder = `db/${tableOf(piece.path)}/`
  const out: RuleCheck['over'] = []
  for (const p of list) {
    const files = ((await cachedPackIndex(p.path).catch(() => null))?.files ?? []).filter((f) => f.path.startsWith(folder) && f.path < piece.path).map((f) => f.path)
    const read = files.length ? new Reader(new Set(files)) : null
    for (const f of files) {
      const b = await read!.read(p.path, f)
      const keys = new Set((b && openAny(tableOf(f), b))?.rows.map((r) => r.key))
      for (const k of piece.set.keys()) if (keys.has(k)) out.push({ pack, path: `${piece.path} · ${k}`, by: `${p.file} (${f.slice(folder.length)})` })
    }
  }
  return out
}

export const checkRule = async (list: InstalledPack[], take: RuleTake[], dataPath: string | null): Promise<RuleCheck> => {
  const plan = await planRules(list, [{ take }], dataPath)
  // Rows that are no longer there, and tables that cannot be read: found by making those pieces once.
  const read = readerFor(plan)
  for (const p of plan.pieces) {
    if (p.kind !== 'rows') continue
    const file = list.find((x) => x.path === p.from)!.file
    const b = await read.read(p.from, p.path)
    const all = [...p.keys, ...p.set.keys()]
    const made = b && !p.path.endsWith('.loc') ? withoutRows(tableOf(p.path), b, p.keys, p.set) : null
    const missing = b && p.path.endsWith('.loc') ? (() => { const k = new Set(openLoc(p.path, b)?.texts.map((x) => x.key)); return all.filter((x) => !k.has(x)) })() : made?.missing ?? all
    for (const k of made?.twice ?? []) plan.twice.push({ pack: file, path: `${p.path} · ${k}` })
    if (p.set.size && p.path.startsWith('db/')) plan.over.push(...(await preferred(list, p, file)))
    for (const k of missing) plan.gone.push({ pack: file, path: `${p.path} · ${k}` })
  }
  // The same content is no reason for a rule: said, so that the modder can leave it out.
  let size = plan.size
  for (const p of plan.pieces) {
    if (p.kind !== 'file') continue
    let first: InstalledPack | undefined
    for (const x of list) if ((await cachedPackIndex(x.path).catch(() => null))?.files.some((f) => f.path === p.path)) { first = x; break }
    if (!first || first.path === p.from) continue
    const [a, b] = await Promise.all([read.read(first.path, p.path), read.read(p.from, p.path)])
    size += (b?.length ?? 0) - (a?.length ?? 0) // the plan only knew the size of the marked file
    if (a && b && a.equals(b)) plan.same.push({ pack: first.file, path: p.path })
  }
  const { pieces: _, ...check } = plan
  return { ...check, size: Math.max(0, size) }
}
