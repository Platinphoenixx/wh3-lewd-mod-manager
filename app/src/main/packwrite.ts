import { open, realpath, rename, rm, stat, type FileHandle } from 'node:fs/promises'
import { unpackData } from './pack'

/**
 * Changes single files of a .pack on disk (Modding: a modder's own, local pack). Everything else in it stays byte for byte:
 * the new pack is written next to the old one, read back, and only then takes its place – a crash, a full disk or a pack
 * the game holds open leaves the old one as it was.
 */

export interface PackEntry {
  /** As the pack has it, with backslashes. */
  raw: string
  size: number
  stamp: number
  compressed: boolean
  offset: number
}
interface Layout { head: Buffer; deps: Buffer; stamps: boolean; entries: PackEntry[]; end: number }

/** Content for a file of the pack (`path` with backslashes; matched without regard to case); null takes the file out. */
export interface PackChange { path: string; data: Buffer | null; compressed?: boolean }

const lower = (p: string) => p.replace(/\//g, '\\').toLowerCase()
const read = async (fh: FileHandle, at: number, size: number): Promise<Buffer> => {
  const b = Buffer.alloc(size)
  let done = 0
  while (done < size) {
    const { bytesRead } = await fh.read(b, done, size - done, at + done)
    if (!bytesRead) throw new Error('The pack is shorter than its index says.')
    done += bytesRead
  }
  return b
}

async function layout(fh: FileHandle): Promise<Layout> {
  const first = await read(fh, 0, 28)
  if (first.toString('latin1', 0, 4) !== 'PFH5') throw new Error('Only packs of Warhammer III (PFH5) can be changed.')
  const flags = first.readUInt32LE(4)
  if (flags & 0x90) throw new Error('Encrypted packs cannot be changed.')
  const head = await read(fh, 0, 28 + (flags & 0x100 ? 20 : 0))
  const deps = await read(fh, head.length, first.readUInt32LE(12))
  const index = await read(fh, head.length + deps.length, first.readUInt32LE(20))
  const stamps = !!(flags & 0x40)
  const entries: PackEntry[] = []
  let i = 0
  let offset = head.length + deps.length + index.length
  for (let n = first.readUInt32LE(16); n > 0; n--) {
    const size = index.readUInt32LE(i)
    const stamp = stamps ? index.readUInt32LE(i + 4) : 0
    i += stamps ? 8 : 4
    const compressed = index[i++] === 1
    const end = index.indexOf(0, i)
    if (end < 0) throw new Error('The pack’s index is damaged.')
    entries.push({ raw: index.toString('utf8', i, end), size, stamp, compressed, offset })
    offset += size
    i = end + 1
  }
  if (i !== index.length) throw new Error('The pack’s index is damaged.')
  return { head, deps, stamps, entries, end: offset }
}

/** The stored bytes of the given files as they are (still compressed), to put them back later. Missing ones come as null. */
export async function storedFiles(path: string, names: string[]): Promise<PackChange[]> {
  const fh = await open(path, 'r')
  try {
    const { entries } = await layout(fh)
    const out: PackChange[] = []
    for (const name of names) {
      const e = entries.find((x) => lower(x.raw) === lower(name))
      out.push(e ? { path: e.raw, data: await read(fh, e.offset, e.size), compressed: e.compressed } : { path: name, data: null })
    }
    return out
  } finally {
    await fh.close()
  }
}

const CHUNK = 8 * 1024 * 1024
export const stampOf = async (path: string): Promise<string> => { const s = await stat(path); return `${s.size}:${s.mtimeMs}` }

/** Writes the changes into the pack. `stamp` (size and date) is what the caller read: a pack saved elsewhere since is left alone. */
export async function changePack(target: string, changes: PackChange[], stamp: string): Promise<void> {
  const path = await realpath(target) // a linked pack: change the file it points at, keep the link
  const temp = `${path}.wh3lmm-new`
  const src = await open(path, 'r')
  let written = false
  try {
    const old = await layout(src)
    const todo = new Map(changes.map((c) => [lower(c.path), c]))
    type Out = { raw: string; stamp: number; compressed: boolean; size: number; from?: number; data?: Buffer }
    const files: Out[] = []
    for (const e of old.entries) {
      const c = todo.get(lower(e.raw))
      if (!c) files.push({ ...e, from: e.offset })
      else if (c.data) files.push({ raw: e.raw, stamp: e.stamp, compressed: !!c.compressed, size: c.data.length, data: c.data })
      todo.delete(lower(e.raw))
    }
    // A new file goes where its name belongs: packs are sorted by name.
    for (const c of todo.values()) {
      if (!c.data) continue
      const at = files.findIndex((f) => lower(f.raw) > lower(c.path))
      files.splice(at < 0 ? files.length : at, 0, { raw: c.path.replace(/\//g, '\\'), stamp: 0, compressed: !!c.compressed, size: c.data.length, data: c.data })
    }
    const index = Buffer.concat(files.map((f) => {
      const b = Buffer.alloc(old.stamps ? 9 : 5)
      b.writeUInt32LE(f.size)
      if (old.stamps) b.writeUInt32LE(f.stamp, 4)
      b[b.length - 1] = f.compressed ? 1 : 0
      return Buffer.concat([b, Buffer.from(`${f.raw}\0`, 'utf8')])
    }))
    const head = Buffer.from(old.head)
    head.writeUInt32LE(files.length, 16)
    head.writeUInt32LE(index.length, 20)

    const out = await open(temp, 'w')
    written = true
    let at = 0
    const put = async (b: Buffer) => { let d = 0; while (d < b.length) d += (await out.write(b, d, b.length - d, at + d)).bytesWritten; at += b.length }
    try {
      await put(Buffer.concat([head, old.deps, index]))
      for (let i = 0; i < files.length; i++) {
        const f = files[i]
        if (f.data) { await put(f.data); continue }
        // Files that lie next to each other in the old pack are copied in one go.
        let size = f.size
        while (i + 1 < files.length && files[i + 1].from === f.from! + size) size += files[++i].size
        for (let done = 0; done < size; done += CHUNK) await put(await read(src, f.from! + done, Math.min(CHUNK, size - done)))
      }
      await out.sync()
    } finally {
      await out.close()
    }

    // Read it back: the index, and every changed file.
    const check = await open(temp, 'r')
    try {
      const now = await layout(check)
      if (now.end !== (await check.stat()).size || now.entries.length !== files.length) throw new Error('The new pack did not come out right.')
      for (const [i, f] of files.entries()) if (f.data && !(await read(check, now.entries[i].offset, f.size)).equals(f.data)) throw new Error('The new pack did not come out right.')
    } finally {
      await check.close()
    }
  } catch (err) {
    if (written) await rm(temp, { force: true }).catch(() => {})
    throw err
  } finally {
    await src.close()
  }
  try {
    if ((await stampOf(path)) !== stamp) throw new Error('The pack was saved by another program in the meantime. Nothing was changed.')
    await rename(temp, path)
  } catch (err) {
    await rm(temp, { force: true }).catch(() => {})
    if (/^(EPERM|EBUSY|EACCES)$/.test((err as NodeJS.ErrnoException).code ?? '')) throw new Error('Another program has the pack open (the game, for example). Close it and save again.')
    throw err
  }
}

/** A stored file's content. */
export const contentOf = (c: PackChange): Buffer | null => (c.data && c.compressed ? unpackData(c.data) : c.data)

/**
 * A copy of a pack without some of its files (`files`: paths as the index has them, lower case with "/") and without some of the packs it declares as
 * required. Everything else is byte for byte the same; the pack itself is only read.
 */
export async function copyPack(from: string, to: string, files: Set<string>, needs: Set<string>): Promise<void> {
  const src = await open(from, 'r')
  const temp = `${to}.new`
  try {
    const old = await layout(src)
    const keep = old.entries.filter((e) => !files.has(e.raw.replace(/\\/g, '/').toLowerCase()))
    const deps = old.deps.toString('latin1').split('\0').slice(0, -1).filter((d) => !needs.has(Buffer.from(d, 'latin1').toString('utf8').toLowerCase()))
    const depBytes = Buffer.from(deps.map((d) => `${d}\0`).join(''), 'latin1')
    const index = Buffer.concat(keep.map((e) => {
      const b = Buffer.alloc(old.stamps ? 9 : 5)
      b.writeUInt32LE(e.size)
      if (old.stamps) b.writeUInt32LE(e.stamp, 4)
      b[b.length - 1] = e.compressed ? 1 : 0
      return Buffer.concat([b, Buffer.from(`${e.raw}\0`, 'utf8')])
    }))
    const head = Buffer.from(old.head)
    head.writeUInt32LE(deps.length, 8)
    head.writeUInt32LE(depBytes.length, 12)
    head.writeUInt32LE(keep.length, 16)
    head.writeUInt32LE(index.length, 20)
    const out = await open(temp, 'w')
    try {
      let at = 0
      const put = async (b: Buffer) => { let d = 0; while (d < b.length) d += (await out.write(b, d, b.length - d, at + d)).bytesWritten; at += b.length }
      await put(Buffer.concat([head, depBytes, index]))
      for (let i = 0; i < keep.length; i++) {
        const start = keep[i].offset
        let size = keep[i].size
        while (i + 1 < keep.length && keep[i + 1].offset === start + size) size += keep[++i].size
        for (let done = 0; done < size; done += CHUNK) await put(await read(src, start + done, Math.min(CHUNK, size - done)))
      }
      await out.sync()
    } finally {
      await out.close()
    }
  } catch (err) {
    await rm(temp, { force: true }).catch(() => {})
    throw err
  } finally {
    await src.close()
  }
  await rename(temp, to)
}
