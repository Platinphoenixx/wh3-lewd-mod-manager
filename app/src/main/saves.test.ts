import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, test, vi } from 'vitest'
import type { GameScan, InstalledPack } from '@shared/api'

vi.mock('electron', () => ({ app: { getPath: () => tmpdir() }, net: {} }))
import { campaignSaves, nameWithout } from './saves'

const dir = mkdtempSync(join(tmpdir(), 'wh3lmm-saves-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
const u16 = (n: number) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b }
const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b }
const num = (n: number) => (n === 0 ? Buffer.from([0x14]) : n === 1 ? Buffer.from([0x15]) : n < 256 ? Buffer.from([0x16, n]) : Buffer.concat([Buffer.from([0x17]), u16(n)]))
type Came = [pack: string, folder: string, turn: number, went?: boolean]
/** A save as the game writes it, as far as the app reads it. */
function save(file: string, o: { turn: number; faction?: string; name?: string; campaign?: string; mods: Came[]; map?: number; day?: number; kind?: string }): void {
  const text: string[] = [], id = (s: string) => { if (!text.includes(s)) text.push(s); return Buffer.concat([Buffer.from([0x0f]), u32(text.indexOf(s))]) }
  const faction = o.faction ?? 'Avelorn'
  const head = Buffer.concat([Buffer.from([0x80, 0, 0, 0x0c, 0x80, 0x85]), id('wh2_main_hef_avelorn'), id('UI\\Portraits\\Faction_leaders\\hef_alarielle_0.png'), num(o.turn), num(o.turn), Buffer.from([0x0e]), u32(0), Buffer.alloc(600)])
  const all: Came[] = [['wh3_main_combi.pack', 'campaigns', 0], ...o.mods]
  // Each record behind its length; at turn 256 that is 0F, which begins a record too.
  const mods = Buffer.concat(all.map(([p, f, t, went]) => { const r = Buffer.concat([id(p), id(f), num(t), Buffer.from([0x23, went ? 1 : 0])]); return Buffer.concat([Buffer.from([r.length]), r]) }))
  const body = Buffer.concat([head, Buffer.alloc(o.map ?? 1000, 0xff), mods, Buffer.from([0x80, 8, 0x80, 1]), Buffer.alloc(500, 7)])
  const wide = ['Winter', faction, o.campaign ?? '123', o.name ?? faction]
  const kinds = [o.kind ?? 'CAMPAIGN_SAVE_GAME', 'BUILD']
  const names = Buffer.concat([
    u16(kinds.length), ...kinds.flatMap((k) => [u16(k.length), Buffer.from(k)]),
    u32(wide.length), ...wide.flatMap((w, i) => [u32(w.length), Buffer.from(w, 'utf16le'), u32(i)]),
    u32(text.length), ...text.map((s, i) => [s, i] as const).reverse().flatMap(([s, i]) => [u32(Buffer.byteLength(s)), Buffer.from(s), u32(i)])
  ])
  const start = Buffer.concat([u32(0xabcb), u32(0), u32(1), u32(16 + body.length)])
  const path = join(dir, file)
  writeFileSync(path, Buffer.concat([start, body, names]))
  const at = new Date(Date.UTC(2026, 11, o.day ?? 1))
  utimesSync(path, at, at)
}
const scan = (packs: InstalledPack[] = []) => ({ packs }) as unknown as GameScan

test('a save tells its faction, turn, name, campaign and the mods it was made with', async () => {
  save('Avelorn_Auto-save.1.save', { turn: 29, name: 'Avelorn_Auto-save', mods: [['a.pack', '111111111', 1], ['b.pack', 'data', 1], ['wh3_main_combi.pack', 'campaigns', 1, true]] })
  save('old.save', { turn: 300, name: 'Before the war', campaign: '9', day: 2, map: 4_000_000, mods: [['a.pack', '111111111', 1], ['b.pack', 'data', 1], ['b.pack', 'data', 8, true], ['c.pack', '222222222', 8]] })
  save('battle.save', { turn: 1, kind: 'BATTLE_SAVE_GAME', mods: [], day: 3 })
  writeFileSync(join(dir, 'broken.save'), 'no save at all')
  writeFileSync(join(dir, 'cut.save'), Buffer.concat([u32(0xabcb), u32(0), u32(1), u32(9999), Buffer.alloc(100)]))
  writeFileSync(join(dir, 'notes.txt'), 'x')
  const all = await campaignSaves(dir, scan())
  expect(all.map((s) => [s.file, s.turn, s.faction, s.name, s.campaign])).toEqual([['old.save', 300, 'Avelorn', 'Before the war', '9'], ['Avelorn_Auto-save.1.save', 29, 'Avelorn', 'Auto-save', '123']])
  expect(all[1].packs).toEqual([{ file: 'a.pack', folder: '111111111' }, { file: 'b.pack', folder: 'data' }])
  // What went at turn 8 is out, what came is in, although the history lies far behind a large map.
  expect(all[0].packs).toEqual([{ file: 'a.pack', folder: '111111111' }, { file: 'c.pack', folder: '222222222' }])
  expect(all[0].portrait).toContain('hef_alarielle')
  expect(all[0].at).toBe(Date.UTC(2026, 11, 2))
})

test('mods that came and went late, and one that moved to the Workshop', async () => {
  save('late.save', { turn: 301, day: 9, mods: [['a.pack', '111111111', 1], ['b.pack', 'data', 1], ['c.pack', '222222222', 300], ['b.pack', '333333333', 300], ['a.pack', '111111111', 300, true], ['b.pack', 'data', 300, true]] })
  expect((await campaignSaves(dir, scan())).find((s) => s.file === 'late.save')!.packs).toEqual([{ file: 'c.pack', folder: '222222222' }, { file: 'b.pack', folder: '333333333' }])
  rmSync(join(dir, 'late.save'))
})

test('a changed save is read again, no folder is no error', async () => {
  save('again.save', { turn: 2, day: 5, mods: [] })
  expect((await campaignSaves(dir, scan()))[0].turn).toBe(2)
  save('again.save', { turn: 3, day: 6, mods: [] })
  expect((await campaignSaves(dir, scan()))[0].turn).toBe(3)
  expect(await campaignSaves(join(dir, 'none'), scan())).toEqual([])
  expect(await campaignSaves(null, scan())).toEqual([])
})

test('the name without the faction', () => {
  expect([nameWithout('Avelorn', 'Avelorn'), nameWithout('Avelorn_Quick Save', 'Avelorn'), nameWithout('My save', 'Avelorn')]).toEqual(['', 'Quick Save', 'My save'])
})
