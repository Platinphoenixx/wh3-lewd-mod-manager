import { createHash } from 'node:crypto'
import { mkdir, open, readdir, readFile, rename, rm, stat, statfs, writeFile } from 'node:fs/promises'
import { existsSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { InstalledPack } from '@shared/api'
import { canBeEmpty, takesPath, type ModRule, type RuleCheck, type RuleTake } from '@shared/modrules'
import type { DbStop } from '@shared/dbstop'
import { REPAIR_PREFIX, RULE_COPY_PREFIX } from '@shared/repair'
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
/** The id of a rule on its test: the start then says what is wrong with it instead of leaving it out. */
export const TEST_RULE = 'test'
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
  const found = new Map<string, string[]>()
  const all = [...todo]
  const work = async () => {
    for (let p = todo.shift(); p; p = todo.shift()) found.set(p, ((await readPackIndex(p).catch(() => null))?.files ?? []).filter((f) => wanted.has(f.path)).map((f) => f.path))
  }
  await Promise.all([work(), work(), work(), work()])
  // A few files are in two of them (the languages): always the first pack by name, so that the same rule gives the same file on every PC.
  for (const p of all) for (const path of found.get(p) ?? []) if (!out.has(path)) out.set(path, p)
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
  /** Which rules a path of the list is touched by, and which a pack's requirements: for the message when one cannot be applied. */
  by: Map<string, Set<string>>
  /** The pack a rule names for a path. */
  whose: Map<string, string>
  /** A pack could not be read just now: what comes out is not kept for the next start. */
  unsure: boolean
}
type PlanRule = Pick<ModRule, 'take'> & { id?: string }

/** A rule that cannot be applied. `ids`: the rules it is about; none when it has to do with the disk, not with a rule. */
export class RuleFailure extends Error {
  constructor(message: string, readonly ids?: Set<string>) { super(message) }
}

/** The game takes one pack per file name, the first of the list (shared/launch.ts): a second copy of a mod's pack is no other mod's. */
const once = (list: InstalledPack[]) => { const seen = new Set<string>(); return list.filter((p) => !seen.has(low(p.file)) && !!seen.add(low(p.file))) }
const isRepair = (p: InstalledPack) => low(p.file).startsWith(REPAIR_PREFIX)

export async function planRules(all: InstalledPack[], rules: PlanRule[], dataPath: string | null): Promise<RulePlan> {
  const list = once(all)
  const plan: RulePlan = { gone: [], idle: [], same: [], copies: [], over: [], twice: [], instead: [], size: 0, pieces: [], by: new Map(), whose: new Map(), unsure: false }
  const index = new Map<InstalledPack, Map<string, number>>()
  const needed = new Map<InstalledPack, string[]>()
  for (const p of list) {
    const x = await cachedPackIndex(p.path).catch(() => null)
    if (!x) plan.unsure = true
    index.set(p, new Map((x?.files ?? []).map((f) => [f.path, f.size])))
    needed.set(p, (x?.dependencies ?? []).map(low))
  }
  const has = (p: InstalledPack, path: string) => index.get(p)!.has(path)

  const out = new Map<InstalledPack, Set<string>>()
  const rows = new Map<InstalledPack, Map<string, Set<string>>>()
  const sets = new Map<InstalledPack, Map<string, Map<string, Record<string, string>>>>()
  const needs = new Map<InstalledPack, Set<string>>()
  const use = new Map<string, string>()
  const add = <K, V>(m: Map<K, Set<V>>, k: K, v: V) => { const s = m.get(k); if (s) s.add(v); else m.set(k, new Set([v])) }
  for (const [t, id] of rules.flatMap((r) => r.take.map((t) => [t, r.id ?? ''] as const))) {
    const own = list.find((p) => low(p.file) === low(t.pack))
    if (!own) continue
    const tell = (what: string) => { add(plan.by, what, id); if (!plan.whose.has(what)) plan.whose.set(what, own.file) }
    // A repaired mod is loaded with its repair right above it: what is taken out of the mod is taken out of that too.
    // Its own repair only (a recipe's is named after one of the recipe's packs), not another mod's.
    const kin = new Set(list.filter((p) => p === own || (own.recipe && p.recipe?.id === own.recipe.id)).map((p) => low(REPAIR_PREFIX + p.file)))
    const both = [own, ...(own.repaired ? list.filter((p) => kin.has(low(p.file))) : [])]
    const taken = takesPath(t.files ?? [])
    for (const p of both) for (const path of index.get(p)!.keys()) if (taken(path)) { add(out, p, path); tell(path) }
    for (const f of t.files ?? []) if (!(f.endsWith('/') ? [...index.get(own)!.keys()].some((x) => x.startsWith(low(f))) : both.some((p) => has(p, low(f))))) plan.gone.push({ pack: own.file, path: f })
    for (const r of t.rows ?? []) {
      const path = low(r.file)
      if (!both.some((p) => has(p, path))) { plan.gone.push({ pack: own.file, path: r.file }); continue }
      for (const p of both) if (has(p, path)) { const m = rows.get(p) ?? new Map<string, Set<string>>(); rows.set(p, m); r.keys.forEach((k) => add(m, path, k)); tell(path) }
    }
    for (const s of t.set ?? []) {
      const path = low(s.file)
      if (!both.some((p) => has(p, path))) { plan.gone.push({ pack: own.file, path: s.file }); continue }
      for (const p of both) if (has(p, path)) {
        tell(path)
        const files = sets.get(p) ?? new Map<string, Map<string, Record<string, string>>>(), of = files.get(path) ?? new Map<string, Record<string, string>>()
        sets.set(p, files.set(path, of.set(s.key, { ...s.values, ...of.get(s.key) }))) // of two rules for one value the first counts
      }
    }
    for (const [path, from] of Object.entries(t.use ?? {})) if (taken(low(path))) use.set(low(path), low(from))
    if (t.needs?.length) { tell(own.path); for (const n of t.needs) needed.get(own)!.includes(low(n)) ? add(needs, own, low(n)) : plan.gone.push({ pack: own.file, path: n }) }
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
    // Somebody's pick counts only where the marked file is the one that counts now: a mod above that has the file too stays as it is.
    const wish = out.get(first)?.has(path) ? use.get(path) : undefined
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
      for (const p of holders) add(drop, p, path)
      counts('-', 1)
    }
  }
  // The game loads a pack another one requires from its data folder by itself, so the original would come back next to the copy: who requires it asks for it no more.
  for (let todo = [...new Set([...drop.keys(), ...needs.keys()])]; todo.length;) {
    const p = todo.pop()!
    if (p.source !== 'data' && !list.some((q) => q !== p && dirname(q.path) === dirname(p.path))) continue
    for (const q of list) if (q !== p && needed.get(q)!.includes(low(p.file)) && !needs.get(q)?.has(low(p.file))) {
      if (!drop.has(q) && !needs.has(q)) todo.push(q)
      add(needs, q, low(p.file))
      for (const path of drop.get(p) ?? []) for (const id of plan.by.get(path) ?? []) add(plan.by, q.path, id)
      for (const id of plan.by.get(p.path) ?? []) add(plan.by, q.path, id)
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
      const data = await makePiece(p, read).catch(() => null)
      if (!data) throw new RuleFailure(`${p.path} could not be read`, plan.by.get(p.path))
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
  } catch (e) {
    await fh.close()
    await rm(temp, { force: true }).catch(() => {})
    throw e
  }
  await fh.close()
  await rm(path, { force: true })
  await rename(temp, path)
  return (await stat(path)).size
}

const copyName = (file: string) => `${RULE_COPY_PREFIX}${file}`
/** `sign` of a copy: what it is made from; it stays when only the rest of the list changes. `from`: whose tables lie on top, and by which rules. */
interface Made { sign: string; onTop: boolean; copies: { pack: string; sign: string }[]; from?: Record<string, { pack: string; rules: string[] }> }
const hashOf = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex')
const GB = (n: number) => `${(n / 1024 ** 3).toFixed(1)} GB`

/**
 * The list with the rules applied. What was made for the last start is used again when nothing it is made from has changed. A rule that cannot be applied
 * (a table of a format the app does not know yet, a pack it cannot copy, no room on the disk) never keeps the game from starting: `onFail` hears of it and
 * the others go on. Without `onFail` it throws, as a rule's test wants it.
 */
export async function withRules(all: InstalledPack[], rules: ModRule[], gamePath: string, dataPath: string | null, onFail?: (failed: ModRule[], why: string) => void): Promise<InstalledPack[]> {
  const list = once(all)
  const dir = join(gamePath, RULES_FOLDER)
  for (let active = rules; active.length;) {
    try {
      return await apply(list, active, dir, dataPath)
    } catch (e) {
      if (!onFail) throw e
      const ids = e instanceof RuleFailure ? e.ids : undefined
      const failed = active.filter((r) => ids?.has(r.id))
      onFail(failed.length ? failed : active, (e as Error).message)
      active = failed.length ? active.filter((r) => !failed.includes(r)) : []
    }
  }
  await rm(dir, { recursive: true, force: true }).catch(() => {})
  return list
}

async function apply(list: InstalledPack[], rules: ModRule[], dir: string, dataPath: string | null): Promise<InstalledPack[]> {
  const manifest = dataPath ? await stat(join(dataPath, 'manifest.txt')).then((s) => `${s.size}:${s.mtimeMs}`).catch(() => '') : ''
  // A repair is written anew at each start, so its content stands for it, not its time.
  const facts = await Promise.all(list.map(async (p) => [p.file, p.size, isRepair(p) ? createHash('sha256').update(await readFile(p.path)).digest('hex') : p.mtime]))
  const sign = hashOf([4, manifest, rules.map((r) => [r.id, r.take]), facts])
  const at = async (file: string): Promise<InstalledPack> => { const path = join(dir, file), s = await stat(path); return { file, source: 'workshop', path, size: s.size, mtime: s.mtimeMs } }
  const result = async (m: Made) => {
    const copies = new Set(m.copies.map((c) => low(c.pack)))
    const rest = await Promise.all(list.map((p) => (copies.has(low(p.file)) ? at(copyName(p.file)) : p)))
    return m.onTop ? [await at(ON_TOP), ...rest] : rest
  }
  const before = await readFile(join(dir, NOTE), 'utf8').then((t) => JSON.parse(t) as Made).catch(() => null)
  if (before?.sign === sign) { const r = await result(before).catch(() => null); if (r) return r }
  const plan = await planRules(list, rules, dataPath)
  const packOf = (file: string) => list.find((p) => p.file === file)!
  const copies = plan.copies.map((c) => ({ ...c, sign: hashOf([facts[list.indexOf(packOf(c.pack))], c.files, c.needs]) }))
  const there = new Set((before?.copies ?? []).filter((b) => existsSync(join(dir, copyName(b.pack)))).map((b) => b.sign))
  const kept = new Set(copies.filter((c) => there.has(c.sign)).map((c) => low(copyName(c.pack))))
  await mkdir(dir, { recursive: true })
  for (const f of await readdir(dir)) if (!kept.has(low(f))) await rm(join(dir, f), { recursive: true, force: true })
  const todo = copies.filter((c) => !kept.has(low(copyName(c.pack))))
  const wanted = plan.size + todo.reduce((n, c) => n + c.size, 0), free = await statfs(dir).then((s) => s.bavail * s.bsize, () => Infinity)
  if (wanted > free) throw new RuleFailure(`not enough room on the game's drive: ${GB(wanted)} needed, ${GB(free)} free`)
  const made: Made = { sign: plan.unsure ? '' : sign, onTop: plan.pieces.length > 0, copies: copies.map((c) => ({ pack: c.pack, sign: c.sign })), from: {} }
  for (const p of plan.pieces) if (p.path.startsWith('db/')) made.from![p.path] = { pack: plan.whose.get(p.path) ?? '', rules: [...(plan.by.get(p.path) ?? [])] }
  if (made.onTop) await writeOnTop(join(dir, ON_TOP), plan)
  for (const c of todo) {
    const from = packOf(c.pack)
    await copyPack(from.path, join(dir, copyName(c.pack)), new Set(c.files), new Set(c.needs)).catch((e: NodeJS.ErrnoException) => {
      throw e.code ? e : new RuleFailure(`${c.pack} could not be copied: ${e.message}`, new Set([...c.files.flatMap((f) => [...(plan.by.get(f) ?? [])]), ...(plan.by.get(from.path) ?? [])]))
    })
  }
  const r = await result(made)
  await writeFile(join(dir, NOTE), JSON.stringify(made), 'utf8')
  return r
}

/** A stop of the game on a table of the pack on top: whose table it is, and which rules changed it. */
export async function ruleStop(gamePath: string | null, stop: DbStop): Promise<DbStop> {
  if (!gamePath || low((stop.pack ?? '').replace(/^.*[\\/]/, '')) !== ON_TOP) return stop
  const made = await readFile(join(gamePath, RULES_FOLDER, NOTE), 'utf8').then((t) => JSON.parse(t) as Made).catch(() => null)
  const of = Object.entries(made?.from ?? {}).filter(([p]) => low(tableOf(p)) === low(stop.table ?? '')).map(([, x]) => x)
  return of.length ? { ...stop, pack: of[0].pack, rules: [...new Set(of.flatMap((x) => x.rules))] } : stop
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

export const checkRule = async (all: InstalledPack[], take: RuleTake[], dataPath: string | null): Promise<RuleCheck> => {
  const list = once(all)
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
  let size = 0
  for (const p of plan.pieces) {
    if (p.kind === 'empty') continue
    const b = await read.read(p.from, p.path)
    size += b?.length ?? 0
    if (p.kind !== 'file') continue
    let first: InstalledPack | undefined
    for (const x of list) if ((await cachedPackIndex(x.path).catch(() => null))?.files.some((f) => f.path === p.path)) { first = x; break }
    if (!first || first.path === p.from) continue
    const a = await read.read(first.path, p.path)
    if (a && b && a.equals(b)) plan.same.push({ pack: first.file, path: p.path })
  }
  const { pieces: _p, by: _b, whose: _w, unsure: _u, ...check } = plan
  return { ...check, size }
}
