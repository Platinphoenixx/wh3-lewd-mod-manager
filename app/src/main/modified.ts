import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { GameScan } from '@shared/api'
import { summaryOf, whoseIs, type Change, type ChangedFile, type ModifiedReport, type ModifiedSummary, type Whose } from '@shared/modified'
import { fileKind, lineChanges, RECIPE_LIMITS } from '@shared/recipes'
import { openAny, type AnyRow, type AnyTable } from './anytable'
import { openLoc, writeLoc } from './dbtable'
import { fileChanges } from './compare'
import { locateFiles, readAt, readPackFile, type FileAt } from './pack'
import { buildPack, tableHead } from './repair'
import { rowNamer } from './ruleDesk'

/** Modding → Recipes: a modder's changed copy against the original, and the original with only the picked changes (shared/modified.ts). */

const NOTES = /\.rpfm_reserved$/ // what RPFM keeps for itself in a pack
const LINES = /\.(lua|xml|txt|json|csv|variantmeshdefinition|wsmodel|material)$/
const MANY = 3000 // of more changes in one file nobody picks single ones
const AROUND = 3

/** Rows by their key; of rows with one key (or without any) each has its own. */
function byKey(t: AnyTable): Map<string, AnyRow> {
  const n = new Map<string, number>()
  return new Map(t.rows.map((r) => {
    const k = t.keys.length ? r.key : r.values.join('|')
    const i = (n.get(k) ?? 0) + 1
    n.set(k, i)
    return [i > 1 ? `${k} #${i}` : k, r]
  }))
}
const cell = (t: AnyTable, b: Buffer, r: AnyRow, i: number) => b.subarray(r.at[i], r.at[i + 1] ?? r.to)
const tableOf = (path: string) => path.split('/')[1]
/** A damaged file is one that cannot be read inside; the others are compared all the same. */
const whole = (pack: string, at: FileAt): Promise<Buffer | null> => readAt(pack, at).catch(() => null)
type Names = (table: string, values: string[]) => string | undefined

function tableDiff(path: string, a: Buffer, b: Buffer, base: Buffer | null | undefined, since: boolean, name: Names): Change[] | null {
  const table = tableOf(path)
  const x = openAny(table, a), y = openAny(table, b)
  if (!x || !y || x.version !== y.version) return null
  const z = base && openAny(table, base)
  // null: the version before is not known, or its table has another format
  const old = z && z.version === x.version ? byKey(z) : base === undefined ? new Map<string, AnyRow>() : null
  const [p, q] = [byKey(x), byKey(y)]
  const whose = (theirs?: AnyRow, mine?: AnyRow, k = '') => whoseIs(theirs?.values.join('\n'), mine?.values.join('\n'), old && old.get(k)?.values.join('\n'), since)
  const called = (r: AnyRow) => name(table, x.keys.length ? x.keys.map((i) => r.values[i]) : r.values)
  const out: Change[] = []
  const show = (r: AnyRow) => r.values.filter((_, i) => !x.keys.includes(i)).slice(0, 12).filter(Boolean).join(', ')
  for (const [k, r] of p) {
    const m = q.get(k)
    const named = { row: k, name: called(r) }
    if (!m) { out.push({ id: `${path}\n${k}`, whose: whose(r, undefined, k), what: 'gone', ...named, was: show(r) }); continue }
    const was = old && old.get(k)
    r.values.forEach((v, i) => {
      if (v === m.values[i]) return
      out.push({ id: `${path}\n${k}\n${i}`, whose: whoseIs(v, m.values[i], old && was?.values[i], since), what: 'value', ...named, field: x.fields[i] || String(i + 1), was: v, now: m.values[i] })
    })
  }
  for (const [k, r] of q) if (!p.has(k)) out.push({ id: `${path}\n${k}`, whose: whose(undefined, r, k), what: 'added', row: k, name: called(r), now: show(r) })
  return out
}
function tableWith(path: string, a: Buffer, b: Buffer, picked: Set<string>): Buffer {
  const x = openAny(tableOf(path), a)!, y = openAny(tableOf(path), b)!
  const q = byKey(y)
  const rows: Buffer[] = []
  for (const [k, r] of byKey(x)) {
    const m = q.get(k)
    if (!m) { if (!picked.has(`${path}\n${k}`)) rows.push(a.subarray(r.from, r.to)) } else rows.push(...r.values.map((_, i) => (picked.has(`${path}\n${k}\n${i}`) ? cell(y, b, m, i) : cell(x, a, r, i))))
  }
  const own = byKey(x)
  let n = [...own.keys()].filter((k) => q.has(k) || !picked.has(`${path}\n${k}`)).length
  for (const [k, r] of q) if (!own.has(k) && picked.has(`${path}\n${k}`)) { rows.push(b.subarray(r.from, r.to)); n++ }
  const count = Buffer.alloc(4)
  count.writeUInt32LE(n)
  return Buffer.concat([a.subarray(0, x.at - 4), count, ...rows])
}

type Texts = NonNullable<ReturnType<typeof openLoc>>['texts']
const byText = (l: Texts) => { const out = new Map<string, Texts[number]>(); for (const t of l) if (!out.has(t.key)) out.set(t.key, t); return out }
function textDiff(path: string, a: Buffer, b: Buffer, base: Buffer | null | undefined, since: boolean): Change[] | null {
  const x = openLoc(path, a), y = openLoc(path, b)
  if (!x || !y) return null
  const z = base && openLoc(path, base)
  const old = z ? byText(z.texts) : base === undefined ? new Map<string, Texts[number]>() : null
  const [p, q] = [byText(x.texts), byText(y.texts)]
  const change = (k: string, was?: string, now?: string): Change =>
    ({ id: `${path}\n${k}`, whose: whoseIs(was, now, old && old.get(k)?.text, since), what: was === undefined ? 'added' : now === undefined ? 'gone' : 'value', row: k, was, now })
  return [...[...p].filter(([k, t]) => q.get(k)?.text !== t.text).map(([k, t]) => change(k, t.text, q.get(k)?.text)), ...[...q].filter(([k]) => !p.has(k)).map(([k, t]) => change(k, undefined, t.text))]
}
function textWith(path: string, a: Buffer, b: Buffer, picked: Set<string>): Buffer {
  const x = openLoc(path, a)!
  const q = byText(openLoc(path, b)!.texts), p = byText(x.texts)
  const has = (k: string) => picked.has(`${path}\n${k}`)
  return writeLoc({ ...x, texts: [
    ...x.texts.filter((t) => q.has(t.key) || !has(t.key)).map((t) => (has(t.key) ? { ...t, text: q.get(t.key)!.text } : t)), ...[...q.values()].filter((t) => !p.has(t.key) && has(t.key))
  ] })
}

const utf = (l: string[]) => l.map((s) => Buffer.from(s, 'latin1').toString('utf8'))
/** Read as latin1, so that every byte comes back; only what is shown is read as UTF-8. */
function linesDiff(path: string, a: Buffer, b: Buffer, base: Buffer | null | undefined, since: boolean): Change[] | null {
  if (a.includes(0) || b.includes(0)) return null
  const [x, y] = [a.toString('latin1'), b.toString('latin1')]
  const lines = x.split(/\r?\n/)
  // Where the author changed the version before, in the lines of the original now.
  const theirs = base ? lineChanges(x, base.toString('latin1')) : null
  const whose = (h: { at: number; removed: string[]; added: string[] }): Whose => {
    if (!theirs) return since && !h.added.length ? 'theirs' : 'yours'
    const end = (o: typeof h) => o.at + Math.max(1, o.removed.length)
    const met = theirs.filter((o) => o.at < end(h) && h.at < end(o))
    return !met.length ? 'yours' : met.some((o) => o.at === h.at && o.removed.join('\n') === h.removed.join('\n') && o.added.join('\n') === h.added.join('\n')) ? 'theirs' : 'both'
  }
  return lineChanges(x, y).map((h) => ({
    id: `${path}\n${h.at}`, whose: whose(h), what: 'lines', at: h.at, removed: utf(h.removed), added: utf(h.added),
    before: utf(lines.slice(Math.max(0, h.at - 1 - AROUND), h.at - 1)), after: utf(lines.slice(h.at - 1 + h.removed.length, h.at - 1 + h.removed.length + AROUND))
  }))
}
function linesWith(path: string, a: Buffer, b: Buffer, picked: Set<string>): Buffer {
  const x = a.toString('latin1')
  const raw = x.split('\n')
  const cr = raw.length > 1 && raw[0].endsWith('\r')
  const out = [...raw]
  for (const h of lineChanges(x, b.toString('latin1')).reverse()) {
    if (!picked.has(`${path}\n${h.at}`)) continue
    const last = h.at - 1 + h.removed.length >= raw.length // lines at the end of the file: its last one has no line end
    const put = h.added.map((l) => (cr ? `${l}\r` : l))
    if (last && h.at - 1 > 0 && cr && !out[h.at - 2].endsWith('\r') && put.length) out[h.at - 2] += '\r'
    if (last && put.length) put[put.length - 1] = put[put.length - 1].replace(/\r$/, '')
    out.splice(h.at - 1, h.removed.length, ...put)
    if (last && !put.length && out.length) out[out.length - 1] = out[out.length - 1].replace(/\r$/, '')
  }
  return Buffer.from(out.join('\n'), 'latin1')
}

/** A file that goes only as a whole, without the version before: what an update since the copy changed in it cannot be told, so it is not ticked. */
const wholeOf = (since: boolean): Whose => (since ? 'both' : 'yours')

/** `base`: the file in the version before; undefined: it had none; null: that version is not known. */
function fileDiff(path: string, a: Buffer, b: Buffer, base: Buffer | null | undefined, since: boolean, name: Names): ChangedFile {
  const kind = fileKind(path)
  const file = { path, kind, size: b.length }
  const single = kind === 'tables' ? tableDiff(path, a, b, base, since, name) : kind === 'texts' ? textDiff(path, a, b, base, since) : LINES.test(path) ? linesDiff(path, a, b, base, since) : null
  if (single?.length && single.length <= MANY) return { ...file, changes: single }
  const [from, to] = kind === 'tables' ? [tableHead(a)?.version, tableHead(b)?.version] : []
  return {
    ...file, whole: single ? (single.length ? 'many' : kind === 'tables' || kind === 'texts' ? 'other' : 'ends') : from !== undefined && to !== undefined && from !== to ? 'format' : 'other', ...(from !== to ? { from, to } : {}),
    changes: [{ id: path, whose: base ? whoseIs(a.toString('latin1'), b.toString('latin1'), base.toString('latin1'), since) : from !== undefined && to !== undefined && to < from ? 'theirs' : wholeOf(since), what: 'file' }]
  }
}
function fileWith(f: ChangedFile, a: Buffer | null, b: Buffer, picked: Set<string>): Buffer {
  // All of it: the modder's own file, byte for byte.
  if (!a || f.whole || f.changes.every((c) => picked.has(c.id))) return b
  return f.kind === 'tables' ? tableWith(f.path, a, b, picked) : f.kind === 'texts' ? textWith(f.path, a, b, picked) : linesWith(f.path, a, b, picked)
}

const stampOf = async (paths: string[]): Promise<string> => (await Promise.all(paths.map(async (p) => { const s = await stat(p); return `${p}:${s.size}:${s.mtimeMs}` }))).join('|')
interface Compared { report: ModifiedReport; /** Path → the pack it is changed from; none: a new file. */ from: Map<string, string | undefined> }
const done = new Map<string, Promise<Compared>>()

/**
 * `originals`: the mod's packs, the one the copy is of first. `updated`: when the original was last updated (ms). `base`: the version the copy
 * was made from. Kept until one of the files changes.
 */
async function compared(originals: string[], copy: string, updated: number | undefined, base: string | undefined, scan: GameScan): Promise<Compared> {
  const stamp = await stampOf([...originals, copy, ...(base ? [base] : [])])
  const key = [stamp, updated ?? '', base ? 'base' : ''].join('|')
  const known = done.get(key)
  if (known) return known
  const run = (async (): Promise<Compared> => {
    const info = async (p: string) => { const s = await stat(p); return { size: s.size, mtime: s.mtimeMs } }
    const [theirs, mine] = [await info(originals[0]), await info(copy)]
    const since = updated !== undefined && updated > mine.mtime
    const all = await fileChanges(originals[0], copy)
    const now = await locateFiles(copy, (p) => !NOTES.test(p))
    const first = await locateFiles(originals[0], (p) => !NOTES.test(p))
    const others = await Promise.all(originals.slice(1).map((p) => locateFiles(p, (f) => now.has(f) && !first.has(f))))
    const older = base ? await locateFiles(base, (p) => now.has(p)) : null
    const name = await rowNamer(scan, [...originals, copy])
    const from = new Map<string, string | undefined>()
    const files: ChangedFile[] = []
    for (const path of [...all.changed, ...all.added].filter((p) => !NOTES.test(p)).sort()) {
      const i = first.has(path) ? 0 : others.findIndex((m) => m.has(path)) + 1
      const pack = i || first.has(path) ? originals[i] : undefined
      const at = now.get(path)!
      const was = (i ? others[i - 1] : first).get(path)
      const before = older && older.get(path)
      from.set(path, pack)
      const old = !older ? null : before ? await whole(base!, before) : undefined
      if (!pack) {
        files.push({ path, kind: fileKind(path), size: at.size, whole: 'new', changes: [{ id: path, whose: old === null || old === undefined ? 'yours' : 'theirs', what: 'file' }] })
        continue
      }
      const big = at.size > 40_000_000 && !old
      const a = big ? null : await whole(pack, was!), b = big ? null : await whole(copy, at)
      if (!a || !b) { files.push({ path, kind: fileKind(path), size: at.size, whole: 'other', changes: [{ id: path, whose: wholeOf(since), what: 'file' }] }); continue }
      if (!a.equals(b)) files.push(fileDiff(path, a, b, old, since, name))
    }
    const lacks = all.removed.filter((p) => !NOTES.test(p))
    const partial = lacks.length > first.size / 2
    return { report: { files, lacks: partial ? [] : lacks.sort(), partial, certain: !!base, original: theirs, copy: mine, stamp }, from }
  })()
  if (done.size > 60) done.clear()
  done.set(key, run)
  run.catch(() => done.delete(key))
  return run
}

export const modifiedReport = async (originals: string[], copy: string, updated: number | undefined, base: string | undefined, scan: GameScan): Promise<ModifiedReport> =>
  (await compared(originals, copy, updated, base, scan)).report
export const modifiedSummary = async (originals: string[], copy: string, updated: number | undefined, scan: GameScan): Promise<ModifiedSummary> =>
  summaryOf((await compared(originals, copy, updated, undefined, scan)).report)

/** The changed files with only the picked changes in them, as a pack of their own for makeRecipe; gone again after `use`. */
export async function withPicked<T>(originals: string[], copy: string, updated: number | undefined, base: string | undefined, picks: string[], stamp: string, scan: GameScan, use: (pack: string) => Promise<T>): Promise<T> {
  const { report, from } = await compared(originals, copy, updated, base, scan)
  // Saved again meanwhile: the same place may hold something else now than what was ticked.
  if (report.stamp !== stamp) throw new Error('A file has changed since the comparison.')
  const picked = new Set(picks)
  const files = report.files.filter((f) => f.changes.some((c) => picked.has(c.id)))
  if (!files.length) throw new Error('Nothing is ticked.')
  if (files.reduce((n, f) => n + f.size, 0) > RECIPE_LIMITS.result) throw new Error('Too much is new in it for a recipe: it holds only small changes, no models, pictures or whole mods.')
  const out: { path: string; data: Buffer }[] = []
  for (const f of files) {
    const b = await readPackFile(copy, f.path)
    const pack = from.get(f.path)
    if (!b) throw new Error(`${f.path} is compressed in a way the app cannot read.`)
    out.push({ path: f.path, data: fileWith(f, pack ? await readPackFile(pack, f.path) : null, b, picked) })
  }
  const dir = await mkdtemp(join(tmpdir(), 'wh3lmm-picked-'))
  try {
    const pack = join(dir, 'picked.pack')
    await writeFile(pack, buildPack(out))
    return await use(pack)
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}
