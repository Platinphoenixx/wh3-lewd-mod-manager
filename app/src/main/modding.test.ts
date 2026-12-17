import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, test, vi } from 'vitest'
import type { GameScan, InstalledPack } from '@shared/api'

vi.mock('./store', () => ({ readJson: async (_n: string, fallback: unknown) => fallback, writeJson: async () => {} }))
import { readLoc, readTable } from './dbtable'
import { eventPacks, moddingPicture, readEvents } from './modding'
import { locateFiles, readAt, unpackData } from './pack'
import { buildPack } from './repair'

const dir = mkdtempSync(join(tmpdir(), 'wh3lmm-modding-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const str = (s: string) => { const b = Buffer.from(s); const l = Buffer.alloc(2); l.writeUInt16LE(b.length); return Buffer.concat([l, b]) }
const num = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b }
const NO = Buffer.from([0])
const head = (version: number, rows: number) => Buffer.concat([Buffer.from([0xfc, 0xfd, 0xfe, 0xff]), num(version), Buffer.from([1]), num(rows)])
/** dilemmas_tables version 3, as the game 9.0 has it. */
const dilemmas = (...rows: [key: string, image: string][]) => Buffer.concat([head(3, rows.length),
  ...rows.map(([k, i]) => Buffer.concat([NO, str(k), str('dummy'), str('dummy'), str(i), NO, NO, NO, NO, NO, NO]))])
const loc = (texts: Record<string, string>) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('LOC\0'), num(1), num(Object.keys(texts).length),
  ...Object.entries(texts).flatMap(([k, v]) => [k, v].map((s) => { const l = Buffer.alloc(2); l.writeUInt16LE(s.length); return Buffer.concat([l, Buffer.from(s, 'utf16le')]) }).concat(NO))])
const png = (w: number) => { const b = Buffer.alloc(40); b.writeUInt32BE(0x89504e47); b.writeUInt32BE(w, 16); b.writeUInt32BE(9, 20); return b }

function pack(folder: string, file: string, files: Record<string, Buffer>): InstalledPack {
  mkdirSync(join(dir, folder), { recursive: true })
  const path = join(dir, folder, file)
  writeFileSync(path, buildPack(Object.entries(files).map(([p, data]) => ({ path: p, data }))))
  const s = statSync(path)
  return { file, source: 'data', path, size: s.size, mtime: s.mtimeMs }
}

test('reads tables and texts, and nothing it does not know', () => {
  expect(readTable('dilemmas_tables', dilemmas(['gift', 'all/gift']))).toMatchObject([{ key: 'gift', ui_image: 'all/gift', generate: false, event_category: null }])
  expect(readTable('dilemmas_tables', Buffer.concat([dilemmas(['a', 'b']), NO]))).toBeNull() // bytes left over
  expect(readTable('dilemmas_tables', Buffer.concat([head(99, 0)]))).toBeNull()
  expect(readTable('units_tables', dilemmas(['a', 'b']))).toBeNull()
  expect(readLoc(loc({ Dilemmas_Localised_Title_A: 'Größe', b: '' }))).toEqual([['dilemmas_localised_title_a', 'Größe'], ['b', '']])
})

test('unpacks lz4, as some mods store their files', () => {
  // "abcabcabcabc!": 3 letters as they are, 9 more by looking 3 back, then the last one.
  const block = Buffer.from([0x35, 97, 98, 99, 3, 0, 0x10, 33])
  const frame = Buffer.concat([num(0x184d2204), Buffer.from([0x40, 0x40, 0]), num(block.length), block, num(0)])
  expect(unpackData(Buffer.concat([num(13), frame]))?.toString()).toBe('abcabcabcabc!')
  expect(unpackData(Buffer.from('something else'))).toBeNull()
})

test('the events of a pack with its pictures from the mod, the game and other mods', async () => {
  const mod = pack('work', 'mod.pack', {
    'db/dilemmas_tables/mine': dilemmas(['gift', 'all/gift'], ['victory', 'victory'], ['lost', 'gone'], ['far', 'far']),
    'text/db/mine.loc': loc({ dilemmas_localised_title_gift: 'A Gift', dilemmas_localised_description_gift: 'For you.' }),
    'script/campaign/mod/mine.lua': Buffer.from('cm:trigger_dilemma(f, "gift")')
  })
  const assets = pack('work', 'mod_assets.pack', { 'ui/eventpics/all/gift.png': png(1920) })
  const other = pack('other', 'other.pack', { 'ui/eventpics/far.png': png(5) })
  pack('data', 'ui2.pack', { 'ui/eventpics/hef/victory.png': png(380) })
  pack('data', 'db.pack', { 'db/dilemmas_tables/data__': dilemmas(['victory', 'x']) })
  pack('data', 'local_en.pack', { 'text/db/dilemmas__.loc': loc({ dilemmas_localised_title_victory: 'Victory' }) })
  const scan = { packs: [mod, assets, other], dataPath: join(dir, 'data') } as GameScan

  expect((await eventPacks(scan, [])).map((p) => p.file)).toEqual(['mod.pack'])
  const r = await readEvents(mod.path, [assets.path], scan)
  expect(r.events.map((e) => [e.key, e.title, e.picture?.path, e.picture?.pack, e.picture?.width])).toEqual([
    ['gift', 'A Gift', 'ui/eventpics/all/gift.png', 'mod_assets.pack', 1920],
    ['victory', 'Victory', 'ui/eventpics/hef/victory.png', 'ui2.pack', 380], // by its name alone, in a race's folder
    ['lost', '', undefined, undefined, undefined],
    ['far', '', 'ui/eventpics/far.png', 'other.pack', 5]
  ])
  expect(r.events[0].startedBy).toMatchObject([{ by: 'script', ref: { file: 'mine.lua', line: 1 } }])
  expect(r.events[1].ofGame).toBe(true)
  expect(r.events[2].problems).toEqual(['title', 'text', 'picture', 'start'])

  expect((await moddingPicture('ui/eventpics/all/gift.png', 0, () => null))?.type).toBe('image/png')
  expect((await moddingPicture('UI\\EventPics\\far.png', 160, () => Buffer.from('small')))?.data.toString()).toBe('small')
  expect(await moddingPicture('script/campaign/mod/mine.lua', 0, () => null)).toBeNull() // pictures only

  // A pack opened from a folder, not installed: it is listed, and its neighbours give their pictures.
  const loose = { ...scan, packs: [other] } as GameScan
  expect((await eventPacks(loose, [mod.path, join(dir, 'gone.pack')])).map((p) => [p.file, p.picked])).toEqual([['mod.pack', true]])
  expect((await readEvents(mod.path, [], loose)).events[0].picture?.pack).toBe('mod_assets.pack')
})

test('finds a file in a pack and reads only its beginning', async () => {
  const p = pack('x', 'x.pack', { 'a.txt': Buffer.from('first'), 'ui/b.png': Buffer.from('second') })
  const at = (await locateFiles(p.path, (f) => f.endsWith('.png'))).get('ui/b.png')!
  expect((await readAt(p.path, at))?.toString()).toBe('second')
  expect((await readAt(p.path, at, 3))?.toString()).toBe('sec')
})
