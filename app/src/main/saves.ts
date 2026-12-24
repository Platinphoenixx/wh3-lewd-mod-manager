import { open, readdir, stat, type FileHandle } from 'node:fs/promises'
import { join } from 'node:path'
import type { GameScan } from '@shared/api'
import type { SaveGame } from '@shared/saves'
import { cachedPackIndex, readPackFile } from './pack'

/**
 * The game's campaign saves (…/Warhammer3/save_games/*.save), only read. Layout (little endian, seen in 9.0.4–9.0.6):
 *   0  u32 0xABCB · 4 u32 0 · 8 u32 time · 12 u32 where the names begin
 *   16 the save's records: first the header (0F u32 faction, 0F u32 portrait, the turn twice, 0E u32 season …), a small map, then the history of the
 *      mods (each: 0F u32 pack, 0F u32 folder, the turn it came or went, 23 u8: 1 = it went; one byte with the length before each), then the campaign itself, compressed
 *   the names: u16 count of record names (u16 length, text); u32 count of wide texts (u32 length, UTF-16, u32 number); u32 count of texts (the same in
 *   UTF-8). The records name texts by their number.
 * Whole numbers are stored as short as they are: 14 = 0, 15 = 1, 16 u8, 17 u16, 04 u32.
 */
const MAGIC = 0xabcb
const NEWEST = 40
const FIRST = 3 * 1024 * 1024 // the history lies behind a map of 1.8 MB
const MOST = 12 * 1024 * 1024

interface Names { wide: Map<number, string>; text: Map<number, string> }
export function readNames(b: Buffer): Names | null {
  try {
    let i = 0
    const u32 = () => { const n = b.readUInt32LE(i); i += 4; return n }
    let n = b.readUInt16LE(i)
    i += 2
    let campaign = false
    for (; n > 0; n--) { const l = b.readUInt16LE(i); if (b.toString('latin1', i + 2, i + 2 + l) === 'CAMPAIGN_SAVE_GAME') campaign = true; i += 2 + l }
    if (!campaign) return null
    const texts = (width: number, enc: 'utf16le' | 'utf8') => {
      const out = new Map<number, string>()
      for (let c = u32(); c > 0; c--) { const l = u32() * width; const s = b.toString(enc, i, i + l); i += l; out.set(u32(), s) }
      return out
    }
    return { wide: texts(2, 'utf16le'), text: texts(1, 'utf8') }
  } catch {
    return null
  }
}

function number(b: Buffer, i: number): [value: number, next: number] | null {
  switch (b[i]) {
    case 0x14: return [0, i + 1]
    case 0x15: return [1, i + 1]
    case 0x16: return [b[i + 1], i + 2]
    case 0x17: return [b.readUInt16LE(i + 1), i + 3]
    case 0x04: return [b.readUInt32LE(i + 1), i + 5]
    default: return null
  }
}

/** Faction, portrait and turn from the save's first bytes. */
export function readHeader(b: Buffer, names: Names): { portrait?: string; turn: number } | null {
  for (let i = 16; i + 24 < b.length; i++) {
    if (b[i] !== 0x0f || b[i + 5] !== 0x0f) continue
    const portrait = names.text.get(b.readUInt32LE(i + 6))
    const turn = number(b, i + 10)
    if (!names.text.has(b.readUInt32LE(i + 1)) || portrait === undefined || !turn) continue
    return { turn: turn[0], ...(/\.png$/i.test(portrait) ? { portrait } : {}) }
  }
  return null
}

/** The mods as they were when the save was written: what came minus what went since. Null when the history is not in `b` as a whole. */
export function readHistory(b: Buffer, names: Names): SaveGame['packs'] | null {
  const map = [...names.text].find(([, s]) => s === 'campaigns')?.[0]
  if (map === undefined) return null
  const mark = Buffer.alloc(5)
  mark[0] = 0x0f
  mark.writeUInt32LE(map, 1)
  const at = b.indexOf(mark)
  if (at < 5) return null
  const out = new Map<string, { file: string; folder: string }>()
  let i = at - 5
  while (true) {
    if (i + 20 > b.length) return null
    if (b[i] !== 0x0f || b[i + 5] !== 0x0f) break
    const file = names.text.get(b.readUInt32LE(i + 1)), folder = names.text.get(b.readUInt32LE(i + 6))
    const turn = number(b, i + 10)
    if (!file || folder === undefined || !turn || b[turn[1]] !== 0x23) break
    // By folder too: a mod that moved from the data folder to the Workshop comes from there and goes from here.
    const key = `${file}\n${folder}`
    if (b[turn[1] + 1]) out.delete(key)
    else if (folder !== 'campaigns') out.set(key, { file, folder })
    i = turn[1] + 3 // one byte more: the next record's length
  }
  return [...out.values()]
}

/** "The Northern Provinces_Auto-save" of The Northern Provinces → "Auto-save"; the faction's name alone → "". */
export const nameWithout = (name: string, faction: string): string => (name === faction ? '' : name.startsWith(`${faction}_`) ? name.slice(faction.length + 1) : name)

async function part(f: FileHandle, at: number, size: number): Promise<Buffer> {
  const b = Buffer.alloc(size)
  return b.subarray(0, (await f.read(b, 0, size, at)).bytesRead)
}

async function readSave(path: string, file: string, size: number, at: number): Promise<SaveGame | null> {
  const f = await open(path, 'r')
  try {
    const head = await part(f, 0, 512)
    if (head.length < 64 || head.readUInt32LE(0) !== MAGIC) return null
    const from = head.readUInt32LE(12)
    if (from < 64 || from >= size || size - from > 4 * 1024 * 1024) return null // 0: the game did not finish writing it
    const names = readNames(await part(f, from, size - from))
    const h = names && readHeader(head, names)
    if (!names || !h) return null
    let packs = readHistory(await part(f, 0, Math.min(size, FIRST)), names)
    if (!packs && size > FIRST) packs = readHistory(await part(f, 0, Math.min(size, MOST)), names)
    // The wide texts in order: the season, the faction, the campaign's number, the save's name.
    const faction = names.wide.get(1) ?? '', campaign = names.wide.get(2) ?? faction, name = names.wide.get(3) ?? ''
    return { file, at, ...h, faction, name: nameWithout(name, faction), campaign, packs: packs ?? [] }
  } finally {
    await f.close()
  }
}

const read = new Map<string, Promise<SaveGame | null>>()
export async function campaignSaves(folder: string | null, scan: GameScan): Promise<SaveGame[]> {
  if (!folder) return []
  const files = await Promise.all((await readdir(folder).catch(() => [] as string[])).filter((f) => /\.save$/i.test(f)).map(async (file) => {
    const path = join(folder, file)
    const s = await stat(path).catch(() => null)
    return s?.isFile() ? [{ file, path, size: s.size, at: s.mtimeMs }] : []
  }))
  const newest = files.flat().sort((a, b) => b.at - a.at).slice(0, NEWEST)
  const keys = new Set(newest.map((x) => `${x.path}:${x.size}:${x.at}`))
  for (const k of read.keys()) if (!keys.has(k)) read.delete(k)
  const out: SaveGame[] = []
  for (const x of newest) {
    const key = `${x.path}:${x.size}:${x.at}`
    if (!read.has(key)) read.set(key, readSave(x.path, x.file, x.size, x.at).catch(() => null))
    const s = await read.get(key)
    if (s) out.push(s)
  }
  // Packs in the data folder that another one asks for load by themselves: no mod of the player's list.
  const by = new Map(scan.packs.map((p) => [p.file.toLowerCase(), p.path]))
  const asked = new Map<string, Set<string>>()
  const asks = async (file: string) => {
    const k = file.toLowerCase()
    if (!asked.has(k)) asked.set(k, new Set(by.has(k) ? (await cachedPackIndex(by.get(k)!).catch(() => null))?.dependencies.map((d) => d.toLowerCase()) : []))
    return asked.get(k)!
  }
  return Promise.all(out.map(async (s) => {
    const needed = new Set((await Promise.all(s.packs.map((p) => asks(p.file)))).flatMap((d) => [...d]))
    return { ...s, packs: s.packs.map((p) => (p.folder === 'data' && needed.has(p.file.toLowerCase()) ? { ...p, needed: true as const } : p)) }
  }))
}

const leaders = new Map<string, Promise<Buffer | null>>()
/** The portrait a save names: the game's own, else that of the installed mod that brings the lord. */
export function leaderPicture(path: string, scan: GameScan): Promise<Buffer | null> {
  const file = path.replace(/\\/g, '/').toLowerCase()
  if (!/^ui\/portraits\/faction_leaders\/[^/]+\.png$/.test(file) || !scan.dataPath) return Promise.resolve(null)
  const known = leaders.get(file)
  if (known) return known
  const look = (async () => {
    for (const pack of (await readdir(scan.dataPath!).catch(() => [] as string[])).filter((f) => /^ui.*\.pack$/i.test(f)).sort((a, b) => a.length - b.length)) {
      const b = await readPackFile(join(scan.dataPath!, pack), file).catch(() => null)
      if (b) return b
    }
    for (const p of scan.packs) if ((await cachedPackIndex(p.path).catch(() => null))?.files.some((f) => f.path === file)) return readPackFile(p.path, file).catch(() => null)
    return null
  })()
  leaders.set(file, look)
  void look.then((b) => { if (!b) leaders.delete(file) }) // a mod installed later may bring it
  return look
}
