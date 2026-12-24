import { existsSync } from 'node:fs'
import { open, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { GameScan } from '@shared/api'
import { buildEvents, pictureFacts, type EventTables } from '@shared/events'
import { diffPacks, NAME_KEYS, type CompareReport, type FileChanges, type PackSide } from '@shared/packdiff'
import { readLoc, readTable, READS } from './dbtable'
import { KEYED_TABLES, rowsByKey, THING_OF } from './keytables'
import { locateFiles, readAt, readPackFiles, type FileAt } from './pack'
import { inspectPack } from './repair'

/** Modding → Compare versions: two versions of a pack, file by file and row by row (shared/packdiff.ts tells it). */

/** Files that are new, gone, or hold something else. Files of the same size are compared byte for byte. */
export async function fileChanges(oldPath: string, newPath: string): Promise<FileChanges> {
  const a = await locateFiles(oldPath, () => true), b = await locateFiles(newPath, () => true)
  const changed: string[] = []
  const x = await open(oldPath, 'r')
  const y = await open(newPath, 'r')
  const CHUNK = 4 * 1024 * 1024
  const one = Buffer.alloc(CHUNK), two = Buffer.alloc(CHUNK)
  const equal = async (p: FileAt, q: FileAt): Promise<boolean> => {
    for (let done = 0; done < p.size; done += CHUNK) {
      const n = Math.min(CHUNK, p.size - done)
      await x.read(one, 0, n, p.offset + done)
      await y.read(two, 0, n, q.offset + done)
      if (one.compare(two, 0, n, 0, n)) return false
    }
    return true
  }
  try {
    for (const [path, q] of b) {
      const p = a.get(path)
      if (!p) continue
      if (p.compressed === q.compressed) { if (p.size !== q.size || !(await equal(p, q))) changed.push(path) } else { // the same file, once compressed and once not
        const [u, v] = [await readAt(oldPath, p), await readAt(newPath, q)]
        if (!u || !v || !u.equals(v)) changed.push(path)
      }
    }
  } finally {
    await x.close()
    await y.close()
  }
  return { added: [...b.keys()].filter((p) => !a.has(p)), removed: [...a.keys()].filter((p) => !b.has(p)), changed }
}

async function side(path: string): Promise<{ side: PackSide; unread: Set<string> }> {
  const files = await readPackFiles(path, (p) => (p.startsWith('text/') && p.endsWith('.loc')) || (p.startsWith('db/') && (READS.has(p.split('/')[1]) || KEYED_TABLES.has(p.split('/')[1]))))
  const texts = new Map<string, string>()
  const tables: EventTables = {}
  const things: PackSide['things'] = {}
  const unread = new Set<string>() // tables in a format the app does not know: only named
  for (const f of files.sort((a, b) => (a.path < b.path ? -1 : 1))) { // of two rows with one key the first file's counts
    if (!f.path.startsWith('db/')) {
      for (const [k, v] of f.data ? readLoc(f.data) : []) if (!texts.has(k)) texts.set(k, v)
      continue
    }
    const table = f.path.split('/')[1]
    if (READS.has(table)) {
      const rows = f.data && readTable(table, f.data)
      if (rows) (tables[table] ??= []).push(...rows)
      else unread.add(table)
      if (table !== 'missions_tables') continue
    }
    const rows = f.data && rowsByKey(table, f.data)
    if (!rows) { unread.add(table); continue }
    const thing = THING_OF[table]
    if (!thing) continue
    const map = (things[thing] ??= new Map())
    for (const [k, v] of rows) if (!map.has(k)) map.set(k, v)
  }
  const { events } = buildEvents({ tables, scripts: [], text: (k) => texts.get(k), picture: () => undefined })
  return { side: { events, things, texts }, unread }
}

async function gameNames(scan: GameScan): Promise<Map<string, string>> {
  const pack = scan.dataPath ? join(scan.dataPath, 'local_en.pack') : ''
  const out = new Map<string, string>()
  if (!pack || !existsSync(pack)) return out
  for (const f of await readPackFiles(pack, (p) => p.endsWith('.loc')).catch(() => [])) for (const [k, t] of f.data ? readLoc(f.data) : []) if (NAME_KEYS.some((n) => k.startsWith(n))) out.set(k, t)
  return out
}

export async function comparePacks(oldPath: string, newPath: string, scan: GameScan): Promise<CompareReport> {
  const info = async (path: string) => { const s = await stat(path); return { path, file: basename(path), size: s.size, mtime: s.mtimeMs } }
  const files = await fileChanges(oldPath, newPath)
  const [a, b] = [await side(oldPath), await side(newPath)]
  const told = new Set([...READS, ...KEYED_TABLES].filter((t) => !a.unread.has(t) && !b.unread.has(t)))
  // A unit has rows in two tables; the one with its fighting values counts as the unit too.
  if (files.changed.some((p) => p.startsWith('db/land_units_tables/'))) told.delete('land_units_tables')
  const names = await gameNames(scan)
  const folders: CompareReport['folders'] = []
  for (const [path, at] of await locateFiles(newPath, (p) => p.startsWith('ui/') && /\.(png|jpe?g)$/.test(p))) {
    const folder = pictureFacts((await readAt(newPath, at, 64 * 1024).catch(() => null)) ?? new Uint8Array()).folder
    if (folder) folders.push({ path, folder })
  }
  return { old: await info(oldPath), new: await info(newPath), diff: diffPacks(a.side, b.side, files, told, (k) => names.get(k)), stops: (await inspectPack(newPath).catch(() => null)) !== null, folders }
}
