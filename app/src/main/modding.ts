import { stat } from 'node:fs/promises'
import { existsSync, readdirSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import type { EventPack, GameScan } from '@shared/api'
import { buildEvents, pictureFacts, type EventPicture, type EventReport, type EventTables, type LuaFile } from '@shared/events'
import { readLoc, readTable, READS } from './dbtable'
import { canUndo, isLocal } from './modedit'
import { cachedPackIndex, locateFiles, readAt, readPackFiles, type FileAt } from './pack'

/**
 * Modding → Events: reads a mod's dilemmas and incidents from its pack – the tables, the texts and the scripts – and finds
 * their pictures, which often lie in another pack of the mod or in the game. Packs are only read, never changed.
 */

const isEvents = (p: string) => p.startsWith('db/dilemmas_tables/') || p.startsWith('db/incidents_tables/')
const tableOf = (p: string) => (p.startsWith('db/') ? p.split('/')[1] : '')
const isPicture = (p: string) => p.startsWith('ui/') && /\.(png|jpe?g)$/.test(p)

/** The installed packs that bring events of their own, and those the modder opened from a folder. */
export async function eventPacks(scan: GameScan, picked: string[]): Promise<EventPack[]> {
  const out: EventPack[] = []
  const local = (path: string) => (isLocal(path, scan) ? { local: true } : {})
  for (const path of picked) {
    const s = scan.packs.some((p) => p.path === path) ? null : await stat(path).catch(() => null)
    if (s) out.push({ path, file: basename(path), source: 'data', mtime: s.mtimeMs, size: s.size, picked: true, ...local(path) })
  }
  for (const p of scan.packs) {
    const index = await cachedPackIndex(p.path).catch(() => null)
    if (index?.files.some((f) => isEvents(f.path))) out.push({ path: p.path, file: p.file, source: p.source, steamId: p.steamId, modId: p.modId, mtime: p.mtime, size: p.size, ...local(p.path) })
  }
  return out
}

// ---- pictures: found by name in the mod's packs, then in the game's, then in any other installed pack -------------------

const located = new Map<string, { key: string; files: Promise<Map<string, FileAt>> }>()
async function picturesIn(path: string): Promise<Map<string, FileAt>> {
  const s = await stat(path)
  const key = `${s.size}:${s.mtimeMs}`
  const hit = located.get(path)
  if (hit?.key === key) return hit.files
  const files = locateFiles(path, isPicture)
  located.set(path, { key, files })
  files.catch(() => located.delete(path))
  return files
}

/** The game's own packs with pictures (ui.pack, ui2.pack, …). */
function gamePacks(scan: GameScan): string[] {
  const data = scan.dataPath
  if (!data || !existsSync(data)) return []
  return readdirSync(data).filter((f) => /^ui_?\d*\.pack$/i.test(f)).map((f) => join(data, f))
}

/** Which packs to look in for the mod shown: its own first. Set when a pack's events are read. */
let sources: string[] = []
async function findPicture(path: string): Promise<{ pack: string; at: FileAt } | null> {
  for (const pack of sources) {
    const at = (await picturesIn(pack).catch(() => null))?.get(path)
    if (at) return { pack, at }
  }
  return null
}

/** An event picture by the name its table has. One without a folder may lie in a race's folder ("victory" → "hef/victory"). */
async function eventPictures(names: string[]): Promise<Map<string, { path: string; pack: string; at: FileAt }>> {
  const out = new Map<string, { path: string; pack: string; at: FileAt }>()
  const open = new Set(names)
  const look = async (match: (files: Map<string, FileAt>, name: string) => string | undefined) => {
    for (const pack of sources) {
      if (!open.size) return
      const files = await picturesIn(pack).catch(() => null)
      if (!files) continue
      for (const name of open) {
        const path = match(files, name)
        if (!path) continue
        out.set(name, { path, pack, at: files.get(path)! })
        open.delete(name)
      }
    }
  }
  const at = (name: string) => `ui/eventpics/${name.replace(/\\/g, '/').toLowerCase()}`
  await look((files, name) => ['.png', '.jpg', '.jpeg'].map((x) => at(name) + x).find((p) => files.has(p)))
  if (open.size) {
    const byEnd = new Map<Map<string, FileAt>, Map<string, string>>()
    await look((files, name) => {
      if (name.includes('/') || name.includes('\\')) return undefined
      let ends = byEnd.get(files)
      if (!ends) {
        ends = new Map()
        for (const p of files.keys()) if (p.startsWith('ui/eventpics/')) { const end = basename(p).replace(/\.\w+$/, ''); if (!ends.has(end)) ends.set(end, p) }
        byEnd.set(files, ends)
      }
      return ends.get(name.toLowerCase())
    })
  }
  return out
}

/** wh3lmm://modding/<path in the packs>?w=<width>: a picture of the mod shown, made smaller for the lists. */
export async function moddingPicture(path: string, width: number, shrink: (data: Buffer, width: number) => Buffer | null): Promise<{ data: Buffer; type: string } | null> {
  const p = path.replace(/\\/g, '/').toLowerCase()
  if (!isPicture(p)) return null
  const hit = await findPicture(p)
  const data = hit && (await readAt(hit.pack, hit.at).catch(() => null))
  if (!data) return null
  const small = width ? shrink(data, width) : null
  return small ? { data: small, type: 'image/jpeg' } : { data, type: data[0] === 0xff ? 'image/jpeg' : 'image/png' }
}

// ---- events ------------------------------------------------------------------------------------------------------------

/** English texts of the game, for an event of the game a mod changes without a text of its own. */
let gameTexts: { pack: string; texts: Promise<Map<string, string>> } | null = null
function textsOfGame(scan: GameScan): Promise<Map<string, string>> {
  const pack = scan.dataPath ? join(scan.dataPath, 'local_en.pack') : ''
  if (!pack || !existsSync(pack)) return Promise.resolve(new Map())
  if (gameTexts?.pack !== pack) {
    const want = /^(dilemmas|incidents|missions|cdir_events_dilemma_choice_details)_localised_/
    const texts = readPackFiles(pack, (p) => p.endsWith('.loc')).then((files) => {
      const out = new Map<string, string>()
      for (const f of files) if (f.data) for (const [k, t] of readLoc(f.data)) if (want.test(k)) out.set(k, t)
      return out
    }).catch(() => new Map<string, string>())
    gameTexts = { pack, texts }
  }
  return gameTexts.texts
}

/** The game's own dilemmas and incidents ("dilemma:key"). */
let gameEvents: { pack: string; keys: Promise<Set<string>> } | null = null
function eventsOfGame(scan: GameScan): Promise<Set<string>> {
  const pack = scan.dataPath ? join(scan.dataPath, 'db.pack') : ''
  if (!pack || !existsSync(pack)) return Promise.resolve(new Set())
  if (gameEvents?.pack !== pack) {
    const keys = readPackFiles(pack, isEvents).then((files) => {
      const out = new Set<string>()
      for (const f of files) for (const r of (f.data && readTable(tableOf(f.path), f.data)) || []) out.add(`${tableOf(f.path) === 'dilemmas_tables' ? 'dilemma' : 'incident'}:${String(r.key)}`)
      return out
    }).catch(() => new Set<string>())
    gameEvents = { pack, keys }
  }
  return gameEvents.keys
}

const isColors = (p: string) => p.startsWith('db/ui_colours_tables/')
const hex = (n: unknown) => Math.max(0, Math.min(255, Number(n) || 0)).toString(16).padStart(2, '0')
async function colorsIn(pack: string): Promise<Record<string, string>> {
  const files = await readPackFiles(pack, isColors).catch(() => [])
  return Object.fromEntries(files.flatMap((f) => (f.data && readTable('ui_colours_tables', f.data)) || []).map((r) => [String(r.key), `#${hex(r.red)}${hex(r.green)}${hex(r.blue)}`]))
}
let gameColors: { pack: string; colors: Promise<Record<string, string>> } | null = null
function colorsOfGame(scan: GameScan): Promise<Record<string, string>> {
  const pack = scan.dataPath ? join(scan.dataPath, 'db.pack') : ''
  if (!pack || !existsSync(pack)) return Promise.resolve({})
  if (gameColors?.pack !== pack) gameColors = { pack, colors: colorsIn(pack) }
  return gameColors.colors
}

/**
 * The events of the pack at `path`; `also` are the mod's other packs (its pictures, texts or scripts may lie there). Throws
 * when the pack cannot be read.
 */
export async function readEvents(path: string, also: string[], scan: GameScan): Promise<EventReport> {
  const s = await stat(path)
  const own = [path, ...also.filter((p) => p !== path)]
  const others: string[] = []
  for (const p of scan.packs) {
    if (own.includes(p.path)) continue
    const index = await cachedPackIndex(p.path).catch(() => null)
    if (index?.files.some((f) => f.path.startsWith('ui/eventpics/'))) others.push(p.path)
  }
  // Packs next to a picked file too (a modder's folder with the mod and its pictures).
  const inGame = new Set(scan.packs.map((p) => p.path.toLowerCase()))
  const beside = inGame.has(path.toLowerCase()) ? [] : readdirSync(dirname(path)).filter((f) => f.toLowerCase().endsWith('.pack')).map((f) => join(dirname(path), f)).filter((p) => !own.includes(p)).slice(0, 40)
  sources = [...own, ...beside, ...gamePacks(scan), ...others]

  const tables: EventTables = {}
  const unread = new Set<string>()
  const texts = new Map<string, string>()
  const scripts: LuaFile[] = []
  for (const pack of own) {
    const first = pack === path
    const files = await readPackFiles(pack, (p) => (first && READS.has(tableOf(p))) || p.endsWith('.lua') || (p.startsWith('text/') && p.endsWith('.loc')))
      .catch((err) => { if (first) throw err; return [] })
    for (const f of files.sort((a, b) => (a.path < b.path ? -1 : 1))) {
      const table = tableOf(f.path)
      if (table) {
        const rows = f.data && readTable(table, f.data)
        if (rows) (tables[table] ??= []).push(...rows)
        else unread.add(f.path.slice(3))
      } else if (!f.data) unread.add(f.path)
      else if (f.path.endsWith('.lua')) scripts.push({ file: basename(f.path), text: f.data.toString('utf8') })
      else for (const [k, t] of readLoc(f.data)) if (!texts.has(k)) texts.set(k, t)
    }
  }
  const game = await textsOfGame(scan)

  const names = [...new Set([...(tables.dilemmas_tables ?? []), ...(tables.incidents_tables ?? [])].map((r) => String(r.ui_image ?? '')).filter(Boolean))]
  const pictures = new Map<string, EventPicture>()
  for (const [name, p] of await eventPictures(names)) {
    const head = await readAt(p.pack, p.at, 64 * 1024).catch(() => null)
    const own1 = own.includes(p.pack)
    const facts = head ? pictureFacts(head) : {}
    // A folder in a picture of the game or of somebody else's mod is not this modder's to fix.
    if (!own1) delete facts.folder
    pictures.set(name, { path: p.path, ...(p.pack === path ? {} : { pack: basename(p.pack) }), ...facts })
  }
  const vanilla = await eventsOfGame(scan)
  // Tables this view does not read can start an event too (a rite, a skill): they are searched for the key as it is. The
  // events' own tables (conditions, voices) name every event and start none.
  const rest = (await readPackFiles(path, (p) => p.startsWith('db/') && !READS.has(tableOf(p)) && !/^cdir_events_|_vo_events_tables$/.test(tableOf(p)))).flatMap((f) => (f.data ? [{ table: tableOf(f.path), data: f.data }] : []))
  const otherTables = (key: string): string[] => {
    const n = Buffer.alloc(2)
    n.writeUInt16LE(Buffer.byteLength(key))
    const want = Buffer.concat([n, Buffer.from(key)]) // a text in a table has its length in front
    return [...new Set(rest.filter((t) => t.data.includes(want)).map((t) => t.table))]
  }
  const built = buildEvents({
    tables, scripts, text: (k) => texts.get(k) ?? game.get(k), picture: (image) => pictures.get(image),
    ofGame: (kind, key) => vanilla.has(`${kind}:${key}`), otherTables
  })
  // Colours are named by the game, by the mod, or by a mod both build on.
  const colors = { ...(await colorsOfGame(scan)) }
  for (const pack of [...scan.packs.map((p) => p.path), ...own.slice().reverse()]) {
    const index = await cachedPackIndex(pack).catch(() => null)
    if (index?.files.some((f) => isColors(f.path))) Object.assign(colors, await colorsIn(pack))
  }
  const ownPictures = (await Promise.all(own.map((p) => picturesIn(p).catch(() => new Map<string, FileAt>())))).flatMap((m) => [...m.keys()])
    .flatMap((p) => /^ui\/eventpics\/(.+)\.png$/.exec(p)?.[1] ?? [])
  const editable = isLocal(path, scan)
  return {
    file: basename(path), path, size: s.size, mtime: s.mtimeMs, ...built, unread: [...unread], colors, pictures: [...new Set(ownPictures)].sort(),
    editable, ...(editable && (await canUndo(path)) ? { undo: true } : {})
  }
}
