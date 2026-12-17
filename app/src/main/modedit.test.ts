import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, expect, test, vi } from 'vitest'
import type { GameScan } from '@shared/api'
import { draftOf, formOf, newForm, type EventDraft } from '@shared/events'

const saved = vi.hoisted(() => new Map<string, string>())
vi.mock('./store', () => ({
  readJson: async (name: string, fallback: unknown) => (saved.has(name) ? JSON.parse(saved.get(name)!) : fallback),
  writeJson: async (name: string, value: unknown) => { saved.set(name, JSON.stringify(value)) }
}))
import { comparePacks } from './compare'
import { newLoc, newTable, openLoc, openTable, readTable, writeLoc, writeTable } from './dbtable'
import { readEvents } from './modding'
import { isLocal, removeEvent, saveEvent, undoEvent } from './modedit'
import { readPackFile, readPackIndex } from './pack'
import { changePack, stampOf } from './packwrite'
import { buildPack } from './repair'
import { changelog, saveWarnings, wordChange } from '@shared/packdiff'

const dir = mkdtempSync(join(tmpdir(), 'wh3lmm-modedit-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
beforeEach(() => saved.clear())

const table = (name: string, version: number, rows: Record<string, unknown>[]) => writeTable({ ...newTable('', name, version), rows: rows as never })
const loc = (t: Record<string, string>) => writeLoc({ ...newLoc(''), texts: Object.entries(t).map(([key, text]) => ({ key, text, mark: 0 })) })
const ROWS = [{ key: 'gift', ui_image: 'gift', event_category: 'Event', generate: false }, { key: 'wine', ui_image: 'shared', event_category: 'Event' }, { key: 'last', ui_image: 'shared' }]
const BIG = Buffer.alloc(3_000_000, 7)
const FILES: Record<string, Buffer> = {
  'audio/a.wem': BIG,
  'db/cdir_events_dilemma_choice_details_tables/mine': table('cdir_events_dilemma_choice_details_tables', 4, [{ dilemma_key: 'gift', choice_key: 'FIRST' }, { dilemma_key: 'gift', choice_key: 'SECOND' }, { dilemma_key: 'wine', choice_key: 'FIRST' }]),
  'db/dilemmas_tables/mine': table('dilemmas_tables', 3, ROWS),
  'script/campaign/mod/mine.lua': Buffer.from('cm:trigger_dilemma(f, "gift")'),
  'text/db/mine.loc': loc({
    dilemmas_localised_title_gift: 'A Gift', dilemmas_localised_description_gift: 'For you.', dilemmas_localised_title_Wine: 'Wine',
    cdir_events_dilemma_choice_details_localised_choice_label_giftFIRST: 'Open it', cdir_events_dilemma_choice_details_localised_choice_label_giftSECOND: 'Leave it'
  }),
  'ui/eventpics/gift.png': Buffer.from('old picture'),
  'ui/eventpics/shared.png': Buffer.from('shared')
}
const scan = (packs: object[] = []) => ({ packs, dataPath: join(dir, 'data') }) as unknown as GameScan
let n = 0
function pack(files = FILES, name = `m${++n}.pack`): string {
  const path = join(dir, name)
  writeFileSync(path, buildPack(Object.entries(files).map(([p, data]) => ({ path: p, data }))))
  return path
}
const PNG = async () => Buffer.from('new picture')
const edit = async (path: string, key: string, change: (d: EventDraft) => EventDraft = (d) => d) => {
  const was = (await readEvents(path, [], scan())).events.find((e) => e.key === key)!
  await saveEvent(path, await stampOf(path), change(draftOf(formOf(was), was)), PNG)
  return (await readEvents(path, [], scan())).events
}

test('tables and texts come back byte for byte', () => {
  const t = FILES['db/dilemmas_tables/mine']
  expect(writeTable(openTable('', 'dilemmas_tables', t)!).equals(t)).toBe(true)
  const l = loc({ a: 'Größe 漢', B: '' })
  expect(writeLoc(openLoc('', l)!).equals(l)).toBe(true)
  expect(openTable('', 'dilemmas_tables', Buffer.concat([t, Buffer.from([1])]))).toBeNull()
})

test('only packs on this PC: no Workshop item, nothing of the game', () => {
  const at = (p: string) => join(dir, p)
  const s = scan([{ path: at('data/mine.pack'), source: 'data' }, { path: at('ws/1/x.pack'), source: 'workshop' }])
  expect(['data/mine.pack', 'work/mine.pack', 'ws/1/x.pack', 'data/db.pack', 'steamapps/workshop/content/1142710/5/y.pack'].map((p) => isLocal(at(p), s))).toEqual([true, true, false, false, false])
})

test('a changed text changes its file and nothing else', async () => {
  const path = pack()
  const before = readFileSync(path)
  const events = await edit(path, 'gift', (d) => ({ ...d, title: 'A [[col:red]]Present[[/col]]' }))
  expect(events[0]).toMatchObject({ title: 'A [[col:red]]Present[[/col]]', text: 'For you.' })
  for (const [p, data] of Object.entries(FILES)) expect((await readPackFile(path, p))!.equals(data), p).toBe(p !== 'text/db/mine.loc')
  expect((await readPackIndex(path)).files.map((f) => f.path)).toEqual(Object.keys(FILES))
  expect((await readEvents(path, [], scan())).undo).toBe(true)
  await undoEvent(path)
  expect(readFileSync(path).equals(before)).toBe(true)
  await expect(undoEvent(path)).rejects.toThrow()
})

test('choices and what follows them', async () => {
  const path = pack()
  let [gift, wine] = await edit(path, 'gift', (d) => ({ ...d, choices: [{ ...d.choices[0], follow: [{ kind: 'dilemma', key: 'wine' }] }, { key: 'THIRD', label: 'Burn it', text: 'All of it.', follow: [] }] }))
  expect(gift.choices.map((c) => [c.key, c.label, c.next.map((x) => x.key)])).toEqual([['FIRST', 'Open it', ['wine']], ['THIRD', 'Burn it', []]])
  expect(wine.startedBy).toMatchObject([{ by: 'event', key: 'gift' }])
  // The follow-up gets its chance, as every mod has it.
  const options = readTable('cdir_events_dilemma_option_junctions_tables', (await readPackFile(path, 'db/cdir_events_dilemma_option_junctions_tables/mine'))!)!
  expect(options).toMatchObject([{ dilemma_key: 'wine', option_key: 'VAR_FOLLOWUP_CHANCE', value: '100', target: 'default' }])
  // New files stand where their names belong.
  const files = (await readPackIndex(path)).files.map((f) => f.path)
  expect(files).toEqual([...files].sort())
  ;[gift, wine] = await edit(path, 'gift', (d) => ({ ...d, choices: d.choices.map((c) => ({ ...c, follow: [] })) }))
  expect(gift.choices[0].next).toEqual([])
})

test('a new event, one like another, and one taken out', async () => {
  const path = pack()
  const stamp = () => stampOf(path)
  const form = { ...newForm('fresh'), title: 'Fresh', text: 'News.', choices: [{ key: 'FIRST', label: 'Fine', text: '', follow: [] }] }
  await saveEvent(path, await stamp(), draftOf(form), PNG)
  let events = (await readEvents(path, [], scan())).events
  expect(events[3]).toMatchObject({ key: 'fresh', title: 'Fresh', text: 'News.', choices: [{ label: 'Fine' }], large: true })
  await expect(saveEvent(path, await stamp(), draftOf(form), PNG)).rejects.toThrow('already')
  const copy = newForm('gift_2', events[0])
  expect(copy.choices.map((c) => c.label)).toEqual(['Open it', 'Leave it'])
  await removeEvent(path, await stamp(), 'dilemma', 'gift')
  events = (await readEvents(path, [], scan())).events
  expect(events.map((e) => e.key)).toEqual(['wine', 'last', 'fresh'])
  const texts = openLoc('', (await readPackFile(path, 'text/db/mine.loc'))!)!.texts.map((t) => t.key)
  expect(texts.filter((k) => /gift/.test(k))).toEqual([])
})

test('a new picture goes over the event’s own, and never over one another event shows', async () => {
  const path = pack()
  let events = await edit(path, 'gift', (d) => ({ ...d, picture: 'C:/pic.png' }))
  expect(events[0].image).toBe('gift')
  expect((await readPackFile(path, 'ui/eventpics/gift.png'))?.toString()).toBe('new picture')
  events = await edit(path, 'wine', (d) => ({ ...d, picture: 'C:/pic.png' }))
  expect(events[1].image).toBe('wine')
  expect((await readPackFile(path, 'ui/eventpics/shared.png'))?.toString()).toBe('shared')
})

test('texts the game or another pack gives are not copied into the mod', async () => {
  const path = pack()
  await edit(path, 'last', (d) => ({ ...d, large: true }))
  expect((await readPackFile(path, 'text/db/mine.loc'))!.equals(FILES['text/db/mine.loc'])).toBe(true)
})

test('a pack another program saved in the meantime is left alone', async () => {
  const path = pack()
  const before = readFileSync(path)
  await expect(changePack(path, [{ path: 'a.txt', data: Buffer.from('x') }], '1:1')).rejects.toThrow('meantime')
  expect(readFileSync(path).equals(before)).toBe(true)
  expect(() => statSync(`${path}.wh3lmm-new`)).toThrow()
})

test('what changed between two versions', async () => {
  const unit = (rows: string[]) => { // main_units_tables version 7
    const types = 'oisibsiiioiiiisiooibssibsoboffbsbsibbibbofbib'
    const str = (s: string) => { const b = Buffer.from(s); const l = Buffer.alloc(2); l.writeUInt16LE(b.length); return Buffer.concat([l, b]) }
    const head = Buffer.alloc(13); head.writeUInt32LE(0xfffefdfc); head.writeInt32LE(7, 4); head[8] = 1; head.writeUInt32LE(rows.length, 9)
    return Buffer.concat([head, ...rows.map((r) => Buffer.concat([...types].map((c, i) => (c === 's' ? str(i === 14 ? r : '') : Buffer.alloc(c === 'o' || c === 'b' ? 1 : 4)))))])
  }
  const a = pack({ ...FILES, 'db/main_units_tables/mine': unit(['spears', 'bows']), 'script/campaign/mod/old.lua': Buffer.from('x'), 'text/db/u.loc': loc({ land_units_onscreen_name_spears: 'Spears', effects_description_x: 'Pasive ability' }) }, 'mod.pack')
  mkdirSync(join(dir, 'new'))
  const b = pack({ ...FILES, 'db/main_units_tables/mine': unit(['bows', 'swords']), 'text/db/u.loc': loc({ land_units_onscreen_name_swords: 'Swords', effects_description_x: 'Passive ability' }),
    'ui/pic.png': Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(40), Buffer.from('C:\\Users\\Somebody\\a.blend')]) }, 'new/mod.pack')
  await edit(b, 'gift', (d) => ({ ...d, text: 'For you alone.' }))
  const r = await comparePacks(a, b, scan())
  expect(r.diff.events).toEqual({ added: [], removed: [], changed: [{ key: 'gift', name: 'A Gift', parts: ['text'] }] })
  expect(r.diff.things).toEqual([{ thing: 'units', added: [{ key: 'swords', name: 'Swords' }], removed: [{ key: 'spears', name: 'Spears' }], changed: [] }])
  expect(r.diff.texts.changes).toEqual([{ before: '', was: 'Pasive', now: 'Passive', n: 1 }])
  expect(r.diff.scripts).toEqual({ added: [], removed: ['script/campaign/mod/old.lua'], changed: [] })
  expect(changelog(r.diff)).toBe('- New unit: Swords\n- 1 new picture\n- Revised event: A Gift\n- Removed unit: Spears\n- Corrected texts')
  expect(saveWarnings(r.diff)).toEqual([{ thing: 'units', n: 1, names: ['Spears'] }, { thing: 'scripts', n: 1, names: ['old.lua'] }])
  expect(r.folders).toEqual([{ path: 'ui/pic.png', folder: 'C:\\Users\\Somebody\\a.blend' }])
  expect(r.stops).toBe(false)
  expect((await comparePacks(a, a, scan())).diff.same).toBe(true)
  expect(wordChange('a b c', 'a x c')).toEqual({ before: 'a', was: 'b', now: 'x' })
})
