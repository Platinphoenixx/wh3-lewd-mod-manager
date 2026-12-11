import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { readJson, writeJson } from './store'
import type { InstalledPack } from '@shared/api'
import { bareName, copyOrigin } from '@shared/match'

/**
 * SHA-256 of pack files, for Play with friends: two copies of a pack are the same only when their hashes are. Each file is
 * read once; the hash is kept in userData/pack-hashes.json with the file's size and time and read again only when they
 * change. Two files at a time, so a long list of big packs does not hold the disk for the rest of the app.
 */

interface Known { size: number; mtime: number; h: string }

let known: Record<string, Known> | null = null
let saving: Promise<void> = Promise.resolve()
const running = new Map<string, Promise<string>>()

function hashFile(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = createHash('sha256')
    createReadStream(path).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject)
  })
}

/** Path → hash for the given files (a file that cannot be read is left out). */
export async function packHashes(paths: string[]): Promise<Record<string, string>> {
  known ??= await readJson<Record<string, Known>>('pack-hashes.json', {})
  const cache = known
  const out: Record<string, string> = {}
  const queue = [...new Set(paths)]
  let changed = false
  const work = async () => {
    for (let path = queue.shift(); path; path = queue.shift()) {
      try {
        const s = await stat(path)
        const k = cache[path]
        if (k && k.size === s.size && k.mtime === s.mtimeMs) { out[path] = k.h; continue }
        let job = running.get(path)
        if (!job) {
          job = hashFile(path).finally(() => running.delete(path!))
          running.set(path, job)
        }
        const h = await job
        cache[path] = { size: s.size, mtime: s.mtimeMs, h }
        out[path] = h
        changed = true
      } catch { /* gone or unreadable: no hash, the size is compared instead */ }
    }
  }
  await Promise.all([work(), work()])
  if (changed) saving = saving.then(() => writeJson('pack-hashes.json', cache)).catch(() => {})
  return out
}

/**
 * Packs named like a copy ("x - Kopie.pack", "x (1).pack") whose original is on this PC too: the hashes say whether the copy is
 * the same file (`copyOf`, the original's name; the catalog then knows it as the original's mod) or something else that only
 * kept the name (`notCopy`). Only such pairs are read, and only when the sizes match; a copy without its original keeps its name
 * as the only hint.
 */
export async function markCopies(packs: InstalledPack[]): Promise<void> {
  const byName = new Map<string, InstalledPack[]>()
  for (const p of packs) byName.set(bareName(p.file), [...(byName.get(bareName(p.file)) ?? []), p])
  const pairs: [InstalledPack, InstalledPack[]][] = []
  for (const p of packs) {
    const name = copyOrigin(p.file)
    const originals = name ? (byName.get(bareName(name)) ?? []).filter((o) => o !== p) : []
    if (!originals.length) continue
    const same = originals.filter((o) => o.size === p.size)
    if (same.length) pairs.push([p, same])
    else p.notCopy = true
  }
  if (!pairs.length) return
  const h = await packHashes(pairs.flatMap(([p, o]) => [p.path, ...o.map((x) => x.path)]))
  for (const [p, originals] of pairs) {
    const hit = h[p.path] && originals.find((o) => h[o.path] === h[p.path])
    if (hit) p.copyOf = hit.file
    else if (h[p.path] && originals.every((o) => h[o.path])) p.notCopy = true
  }
}
