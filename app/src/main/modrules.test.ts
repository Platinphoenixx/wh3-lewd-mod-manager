import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import type { InstalledPack } from '@shared/api'
import { choiceOf, foldFiles, loadedMods, ruleAsText, ruleFromText, ruleState, rulesFor, searchFor, valueFor, withoutSolved, type ModRule } from '@shared/modrules'
vi.mock('electron', () => ({ app: { getPath: () => tmpdir() } }))
vi.mock('./store', () => ({ readJson: async (_: string, f: unknown) => f, writeJson: async () => {} }))
import { emptyTable, openAny, withoutRows } from './anytable'
import { newLoc, openLoc, writeLoc } from './dbtable'
import { checkRule, planRules, RULES_FOLDER, ruleStop, withRules } from './modrules'
import { readPackFile, readPackIndex } from './pack'
import { buildPack } from './repair'

const root = mkdtempSync(join(tmpdir(), 'wh3lmm-rules-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))
const game = join(root, 'game'), data = join(game, 'data')
mkdirSync(data, { recursive: true })
const str = (s: string) => { const b = Buffer.from(s); const l = Buffer.alloc(2); l.writeUInt16LE(b.length); return Buffer.concat([l, b]) }
const num = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b }
// ancillary_types-like: the junction table every test here uses, three texts, all of them key (version 1).
const T = 'land_units_to_unit_abilites_junctions_tables'
const table = (rows: string[][], version = 1) => Buffer.concat([...(version ? [Buffer.from([0xfc, 0xfd, 0xfe, 0xff]), num(version)] : []), Buffer.from([1]), num(rows.length), ...rows.flat().map(str)])
const loc = (t: Record<string, string>) => writeLoc({ ...newLoc('x'), texts: Object.entries(t).map(([key, text]) => ({ key, text, mark: 0 })) })

function pack(file: string, files: Record<string, Buffer | string>, where: 'data' | 'workshop' = 'workshop', deps: string[] = []): InstalledPack {
  const dir = where === 'data' ? data : join(root, 'ws')
  mkdirSync(dir, { recursive: true })
  let b = buildPack(Object.entries(files).map(([path, d]) => ({ path, data: Buffer.from(d as string) })))
  if (deps.length) { const d = Buffer.from(deps.map((x) => `${x}\0`).join('')); const h = Buffer.from(b.subarray(0, 28)); h.writeUInt32LE(deps.length, 8); h.writeUInt32LE(d.length, 12); b = Buffer.concat([h, d, b.subarray(28)]) }
  writeFileSync(join(dir, file), b)
  const s = statSync(join(dir, file))
  return { file, source: where, path: join(dir, file), size: s.size, mtime: s.mtimeMs }
}
pack('db.pack', { [`db/${T}/data__`]: table([['a', 'u', '*']]), 'tex/face.dds': 'game face', 'tex/both.dds': 'game both' }, 'data')
writeFileSync(join(data, 'manifest.txt'), 'db.pack\t1\t1\n')
const x = pack('x.pack', { 'tex/face.dds': 'x face', 'tex/both.dds': 'x both', 'tex/only.dds': 'x only', [`db/${T}/x`]: table([['a', 'u', '*'], ['b', 'u', '*'], ['c', 'u', '*']]), 'text/x.loc': loc({ k1: 'one', k2: 'two' }), 'script/x.lua': 'x()' }, 'workshop', ['old.pack', 'other.pack'])
const y = pack('y.pack', { 'tex/both.dds': 'y both', 'tex/y.dds': 'y' })
const rule = (take: ModRule['take'], more: Partial<ModRule> = {}): ModRule => ({ id: 'r', when: { mods: [{ key: 'mod:x', name: 'X' }] }, take, what: 'w', by: 'b', at: '2026-12-22', ...more })
const top = async (list: InstalledPack[], path: string) => { for (const p of list) { const b = await readPackFile(p.path, path); if (b) return b } return null }

describe('tables by row', () => {
  it('takes rows out and keeps the rest byte for byte', () => {
    const b = table([['a', 'u', '*'], ['b', 'u', '*'], ['a', 'u', '*']])
    expect(openAny(T, b)?.rows.map((r) => r.key)).toHaveLength(3)
    const key = openAny(T, b)!.rows[0].key
    expect(withoutRows(T, b, [key, 'nobody'])).toEqual({ data: table([['b', 'u', '*']]), missing: ['nobody'], twice: [] })
    expect(withoutRows(T, b, [])!.data).toEqual(b)
    expect(withoutRows('no_such_table_tables', b, [key])).toBeNull()
    expect(emptyTable(table([['a', 'u']], 0), table([['a', 'u', '*']]))).toEqual(table([])) // the version the game wants
    expect(emptyTable(b)).toEqual(table([]))
  })
})

describe('other values in a row', () => {
  // caravan_contracts_tables v0: s o o f f b i, key: the first
  const C = 'caravan_contracts_tables'
  const row = (key: string, sold: string | null, rate: number, off: boolean, max: number) => { const f = Buffer.alloc(8); f.writeFloatLE(rate); f.writeFloatLE(2, 4); const m = Buffer.alloc(4); m.writeInt32LE(max); return Buffer.concat([str(key), sold === null ? Buffer.from([0]) : Buffer.concat([Buffer.from([1]), str(sold)]), Buffer.from([0]), f, Buffer.from([off ? 1 : 0]), m]) }
  const file = (...rows: Buffer[]) => Buffer.concat([Buffer.from([1]), num(rows.length), ...rows])
  const b = file(row('a', 'jade', 1.15, false, 5), row('b', null, 1, true, 6))
  it('writes only what was changed', () => {
    expect(openAny(C, b)?.rows[0].values).toEqual(['a', 'jade', '', '1.15', '2', 'no', '5'])
    const r = withoutRows(C, b, [], new Map<string, Record<string, string>>([['a', { resource_sold: '', cargo_to_resource_sold_rate: '1,5', irrevocable: 'yes', max_cargo: '-7' }]]))!
    expect(r).toEqual({ data: file(row('a', null, 1.5, true, -7), row('b', null, 1, true, 6)), missing: [], twice: [] })
    // every value written as it is read gives the same file
    expect(withoutRows(C, b, [], new Map(openAny(C, b)!.rows.map((q) => [q.key, Object.fromEntries(openAny(C, b)!.fields.map((f, i) => [f, q.values[i]]))])))!.data).toEqual(b)
  })
  it('says what is not there, does not fit, or gives a name twice', () => {
    const r = withoutRows(C, b, ['b'], new Map<string, Record<string, string>>([['a', { max_cargo: 'many', nothing: '1' }], ['z', { max_cargo: '1' }], ['b', { max_cargo: '1' }]]))!
    expect(r).toEqual({ data: file(row('a', 'jade', 1.15, false, 5)), missing: ['a · max_cargo', 'a · nothing', 'z'], twice: [] })
    expect(withoutRows(C, b, [], new Map([['a', { key: 'b' }]]))!.twice).toEqual(['a'])
    expect(withoutRows(C, b, [], new Map([['a', { key: 'c' }]]))!.twice).toEqual([])
  })
  it('takes only values a field can hold', () => {
    expect([valueFor('i', ' 12 '), valueFor('i', '1.5'), valueFor('h', '40000'), valueFor('H', ''), valueFor('i', ''), valueFor('f', '1,5'), valueFor('f', 'x'), valueFor('b', 'yes'), valueFor('b', '1'), valueFor('s', 'a b '), valueFor('c', '00FF00aa')])
      .toEqual(['12', null, null, '', null, '1.5', null, 'yes', null, 'a b ', '00ff00aa'])
  })
  it('in a list: the value of the mod, next to a row taken out; a text; and who wins anyway', async () => {
    const m = pack('m.pack', { [`db/${C}/m`]: b, 'text/m.loc': loc({ k1: 'one', k2: 'two' }) })
    const take: ModRule['take'] = [{ pack: 'm.pack', rows: [{ file: `db/${C}/m`, keys: ['b'] }], set: [{ file: `db/${C}/m`, key: 'a', values: { max_cargo: '9' } }, { file: 'text/m.loc', key: 'k2', values: { text: 'zwei' } }] }]
    const r = await withRules([m], [rule(take), { ...rule([{ pack: 'm.pack', set: [{ file: `db/${C}/m`, key: 'a', values: { max_cargo: '10', irrevocable: 'yes' } }] }]), id: 'r2' }], game, data)
    expect(await top(r, `db/${C}/m`)).toEqual(file(row('a', 'jade', 1.15, true, 9)))
    expect(openLoc('x', (await top(r, 'text/m.loc'))!)!.texts.map((t) => t.text)).toEqual(['one', 'zwei'])
    const first = pack('first.pack', { [`db/${C}/!first`]: file(row('a', null, 1, false, 1)) }), last = pack('last.pack', { [`db/${C}/z`]: file(row('a', null, 1, false, 1)) })
    const c = await checkRule([last, m, first], take, data)
    expect(c.over).toEqual([{ pack: 'm.pack', path: `db/${C}/m · a`, by: 'first.pack (!first)' }])
    expect([c.gone, c.twice, c.instead]).toEqual([[], [], [{ from: '', files: 0, rows: 1 }, { from: '=', files: 0, rows: 2 }]])
    expect((await checkRule([m], [{ pack: 'm.pack', set: [{ file: `db/${C}/m`, key: 'q', values: { max_cargo: '1' } }] }], data)).gone).toEqual([{ pack: 'm.pack', path: `db/${C}/m · q` }])
  })
})

describe('a list with rules', () => {
  it('loads what the game would take without the file', async () => {
    const r = await withRules([x, y], [rule([{ pack: 'X.pack', files: ['tex/face.dds', 'tex/both.dds'] }])], game, data)
    expect(r.map((p) => p.file)).toEqual(['!!!wh3lmm_rules.pack', 'x.pack', 'y.pack'])
    expect(String(await top(r, 'tex/face.dds'))).toBe('game face')
    expect(String(await top(r, 'tex/both.dds'))).toBe('y both')
    expect(String(await top(r, 'tex/only.dds'))).toBe('x only')
    expect((await readPackIndex(r[0].path)).files.map((f) => f.path)).toEqual(['tex/both.dds', 'tex/face.dds'])
  })
  it('takes the version somebody picked', async () => {
    const r = await withRules([x, y], [rule([{ pack: 'x.pack', files: ['tex/both.dds'], use: { 'tex/both.dds': '' } }])], game, data)
    expect(String(await top(r, 'tex/both.dds'))).toBe('game both')
  })
  it('makes empty what the game reads by folder, and takes out single rows and texts', async () => {
    const keys = openAny(T, table([['b', 'u', '*']]))!.rows.map((q) => q.key)
    let r = await withRules([x, y], [rule([{ pack: 'x.pack', files: ['script/x.lua'], rows: [{ file: `db/${T}/x`, keys }, { file: 'text/x.loc', keys: ['k1'] }] }])], game, data)
    expect(await top(r, `db/${T}/x`)).toEqual(table([['a', 'u', '*'], ['c', 'u', '*']]))
    expect(openLoc('x', (await top(r, 'text/x.loc'))!)!.texts.map((t) => t.key)).toEqual(['k2'])
    expect(String(await top(r, 'script/x.lua'))).not.toContain('x()')
    r = await withRules([x, y], [rule([{ pack: 'x.pack', files: [`db/${T}/`, 'text/x.loc'] }])], game, data)
    expect(await top(r, `db/${T}/x`)).toEqual(table([]))
    expect(openLoc('x', (await top(r, 'text/x.loc'))!)!.texts).toEqual([])
  })
  it('loads a copy where a file has to be gone, or a required pack', async () => {
    const before = readFileSync(x.path)
    const r = await withRules([x, y], [rule([{ pack: 'x.pack', files: ['tex/only.dds'], needs: ['old.pack'] }])], game, data)
    expect(r.map((p) => p.file)).toEqual(['wh3lmm_without_x.pack', 'y.pack'])
    const i = await readPackIndex(r[0].path)
    expect([i.dependencies, i.files.length, i.files.some((f) => f.path === 'tex/only.dds')]).toEqual([['other.pack'], 5, false])
    expect(String(await top(r, 'tex/face.dds'))).toBe('x face')
    expect(readFileSync(x.path)).toEqual(before)
  })
  it('does nothing where another mod wins anyway, and says so', async () => {
    const plan = await planRules([y, x], [rule([{ pack: 'x.pack', files: ['tex/both.dds'] }])], data)
    expect([plan.pieces, plan.idle]).toEqual([[], [{ pack: 'x.pack', path: 'tex/both.dds', by: 'y.pack' }]])
  })
  it('puts several rules together, gives the same bytes again, and cleans up', async () => {
    const rules = [rule([{ pack: 'x.pack', files: ['tex/face.dds'] }]), rule([{ pack: 'x.pack', files: ['tex/both.dds'] }, { pack: 'y.pack', files: ['tex/both.dds'] }], { id: 's' })]
    const a = await withRules([x, y], rules, game, data)
    expect(String(await top(a, 'tex/both.dds'))).toBe('game both')
    const bytes = readFileSync(a[0].path), mtime = a[0].mtime
    expect((await withRules([x, y], rules, game, data))[0].mtime).toBe(mtime) // nothing changed: used again
    rmSync(join(game, RULES_FOLDER), { recursive: true })
    expect(readFileSync((await withRules([x, y], rules, game, data))[0].path)).toEqual(bytes)
    expect(await withRules([x, y], [], game, data)).toEqual([x, y])
    expect(existsSync(join(game, RULES_FOLDER))).toBe(false)
  })
  it('takes it out of the app\'s repair of the mod too', async () => {
    const repair = pack('wh3lmm_repair_x.pack', { 'tex/face.dds': 'repaired face', 'script/x.lua': 'repaired()' })
    const r = await withRules([repair, { ...x, repaired: true }, y], [rule([{ pack: 'x.pack', files: ['tex/face.dds'] }])], game, data)
    expect([String(await top(r, 'tex/face.dds')), String(await top(r, 'script/x.lua'))]).toEqual(['game face', 'repaired()'])
  })
  it('takes a pack that is there twice for one', async () => {
    const own = pack('x.pack', { 'tex/face.dds': 'x face', 'tex/only.dds': 'x only' }, 'data')
    const r = await withRules([own, x, y], [rule([{ pack: 'x.pack', files: ['tex/face.dds', 'tex/only.dds'] }])], game, data)
    expect(String(await top(r, 'tex/face.dds'))).toBe('game face')
    expect(await top(r, 'tex/only.dds')).toBeNull()
    expect(r.map((p) => p.file)).toEqual(['!!!wh3lmm_rules.pack', 'wh3lmm_without_x.pack', 'y.pack'])
    rmSync(own.path)
  })
  it('leaves a mod above alone, whatever somebody picked for the one below', async () => {
    const skin = pack('skin.pack', { 'tex/face.dds': 'my face' })
    const take = [{ pack: 'x.pack', files: ['tex/face.dds'], use: { 'tex/face.dds': '' } }]
    expect(String(await top(await withRules([skin, x], [rule(take)], game, data), 'tex/face.dds'))).toBe('my face')
    expect((await checkRule([skin, x], take, data)).idle).toEqual([{ pack: 'x.pack', path: 'tex/face.dds', by: 'skin.pack' }])
  })
  it('does not touch another mod\'s repair, and leaves nothing in the own one', async () => {
    const P = `db/${T}/x`, other = pack('b.pack', { [P]: table([['b']], 0) })
    const theirs = pack('wh3lmm_repair_b.pack', { [P]: table([['b', 'u', '*']]) }), own = pack('wh3lmm_repair_x.pack', { 'tex/only.dds': 'repaired only' })
    const r = await withRules([own, { ...x, repaired: true }, theirs, { ...other, repaired: true }], [rule([{ pack: 'x.pack', files: [`db/${T}/`, 'tex/only.dds'] }])], game, data)
    expect(await top(r, P)).toEqual(table([['b', 'u', '*']]))
    expect(await top(r, 'tex/only.dds')).toBeNull()
  })
  it('starts without a rule it cannot apply, and says which', async () => {
    const odd = pack('odd.pack', { [`db/${T}/odd`]: table([['a']], 77) })
    const bad = { ...rule([{ pack: 'odd.pack', rows: [{ file: `db/${T}/odd`, keys: ['a'] }] }]), id: 'bad' }, good = { ...rule([{ pack: 'x.pack', files: ['tex/face.dds'] }]), id: 'good' }
    const failed: string[] = []
    const r = await withRules([odd, x], [bad, good], game, data, (l, why) => failed.push(...l.map((q) => `${q.id}: ${why}`)))
    expect(failed).toEqual([`bad: db/${T}/odd could not be read`])
    expect(String(await top(r, 'tex/face.dds'))).toBe('game face')
    await expect(withRules([odd, x], [bad], game, data)).rejects.toThrow('could not be read')
    expect(await withRules([odd, x], [bad], game, data, () => {})).toEqual([odd, x])
    expect(existsSync(join(game, RULES_FOLDER))).toBe(false)
  })
  it('keeps a copy while only the rest of the list changes, and asks for the original no more', async () => {
    const dx = pack('dx.pack', { 'tex/dx.dds': 'dx' }, 'data'), dz = pack('dz.pack', { 'tex/z.dds': 'z' }, 'workshop', ['dx.pack', 'else.pack'])
    const rules = [rule([{ pack: 'dx.pack', files: ['tex/dx.dds'] }])]
    const r = await withRules([dz, dx], rules, game, data)
    expect(r.map((p) => p.file)).toEqual(['wh3lmm_without_dz.pack', 'wh3lmm_without_dx.pack'])
    expect((await readPackIndex(r[0].path)).dependencies).toEqual(['else.pack'])
    const again = await withRules([y, dz, dx], rules, game, data)
    expect(again.map((p) => p.mtime).slice(1)).toEqual(r.map((p) => p.mtime))
    rmSync(dx.path)
  })
  it('says whose table the game stopped on', async () => {
    await withRules([x, y], [{ ...rule([{ pack: 'x.pack', files: [`db/${T}/x`] }]), id: 'r9' }], game, data)
    const stop = { at: 1, pack: '!!!wh3lmm_rules.pack', table: T, badMods: [] }
    expect(await ruleStop(game, stop)).toEqual({ ...stop, pack: 'x.pack', rules: ['r9'] })
    expect(await ruleStop(game, { ...stop, pack: 'y.pack' })).toEqual({ ...stop, pack: 'y.pack' })
  })
  it('checks a rule: what is gone, what it needs a copy for, what counts instead', async () => {
    const c = await checkRule([x, y], [{ pack: 'x.pack', files: ['tex/face.dds', 'tex/both.dds', 'tex/only.dds', 'tex/no.dds'], rows: [{ file: 'text/x.loc', keys: ['k1', 'k9'] }] }], data)
    expect(c.gone.map((g) => g.path)).toEqual(['tex/no.dds', 'text/x.loc · k9'])
    expect(c.same).toEqual([])
    const z = pack('z.pack', { 'tex/face.dds': 'game face' })
    expect((await checkRule([z, x], [{ pack: 'z.pack', files: ['tex/face.dds'], use: { 'tex/face.dds': '' } }], data)).same).toEqual([{ pack: 'z.pack', path: 'tex/face.dds' }])
    expect(c.copies).toEqual([{ pack: 'x.pack', size: x.size, files: ['tex/only.dds'], needs: [] }])
    expect(c.instead.map((i) => [i.from, i.files, i.rows]).sort()).toEqual([['', 1, 2], ['-', 1, 0], ['y.pack', 1, 0]])
  })
})

describe('which rules apply', () => {
  const l = (key: string, file: string, size = 1) => ({ key, packs: [{ file, size }] })
  const r = (when: ModRule['when'], packName = 'x.pack') => rule([{ pack: packName, files: ['a'] }], { when })
  const m = (k: string, size?: number) => ({ key: `mod:${k}`, name: k, ...(size ? { packs: [{ file: `${k}.pack`, size }] } : {}) })
  const list = [l('mod:x', 'x.pack'), l('mod:y', 'y.pack')]
  const applies = (when: ModRule['when'], p?: string) => rulesFor([r(when, p)], list).length === 1
  it('all, any, not with, a version, and a pack that is loaded', () => {
    expect(applies({ mods: [m('x'), m('y')] })).toBe(true)
    expect(applies({ mods: [m('x'), m('z')] })).toBe(false)
    expect(applies({ mods: [m('x'), m('z')], any: true })).toBe(true)
    expect(applies({ mods: [m('x')], not: [m('y')] })).toBe(false)
    expect(applies({ mods: [m('x')], not: [m('z')] })).toBe(true)
    expect([applies({ mods: [m('x', 1)] }), applies({ mods: [m('x', 2)] })]).toEqual([true, false])
    expect([applies({ mods: [m('x')] }, 'Y.pack'), applies({ mods: [m('x')] }, 'z.pack')]).toEqual([true, false])
    expect(applies({ mods: [] })).toBe(false)
  })
  it('knows a mod by every name it has, and an earlier version\'s choice', () => {
    const loaded = loadedMods([{ file: 'New.pack', size: 1, steamId: '123456' }], () => ['mod:a', 'mod:a-old'])
    const on = (key: string) => rulesFor([rule([{ pack: 'new.pack', files: ['a'] }], { when: { mods: [{ key, name: '' }] } })], loaded).length
    expect(['mod:a', 'mod:a-old', 'steamId:123456', 'pack:new.pack', 'mod:b'].map(on)).toEqual([1, 1, 1, 1, 0])
    expect([choiceOf({ ...rule([]), id: 'n', replaced: ['m', 'l'] }, { l: true, m: false }), choiceOf(rule([]), {})]).toEqual([false, undefined])
  })
  it('is on for a mod author\'s, off once most say it does not work, and as the player says', () => {
    const base = rule([{ pack: 'x.pack', files: ['a'] }])
    expect(ruleState(base, undefined, false)).toBe('offered')
    expect(ruleState(base, undefined, true)).toBe('on')
    expect(ruleState({ ...base, author: 'a' }, undefined, false)).toBe('on')
    expect(ruleState({ ...base, author: 'a', votes: { up: 1, down: 4 } }, undefined, false)).toBe('off')
    expect(ruleState({ ...base, author: 'a' }, false, false)).toBe('off')
    expect(ruleState({ ...base, votes: { up: 1, down: 4 } }, true, false)).toBe('on')
    expect(ruleState({ ...base, votes: { up: 9, down: 0 } }, undefined, false)).toBe('offered') // without a key: votes cannot switch it on
  })
})

describe('a rule that makes mods go together', () => {
  const m = (id: string, to: string[]) => ({ id, relations: to.map((mod) => ({ kind: 'incompatible' as const, target: { mod } })) }) as never
  const cat = (r: Partial<ModRule>) => ({ mods: [m('x', ['y', 'z']), m('y', ['x']), m('z', [])], rules: [rule([{ pack: 'x.pack', files: ['a'] }], { author: 'a', solves: true, when: { mods: [{ key: 'mod:x', name: 'X' }, { key: 'mod:y', name: 'Y' }] }, ...r })] })
  const left = (r: Partial<ModRule>) => withoutSolved(cat(r)).mods.map((x: { relations: { target: { mod: string } }[] }) => x.relations.map((q) => q.target.mod))
  it('ends the conflict between them only, and only when it says so and an author stands for it', () => {
    expect(left({})).toEqual([['z'], [], []])
    expect(left({ solves: undefined })).toEqual([['y', 'z'], ['x'], []])
    expect(left({ author: undefined })).toEqual([['y', 'z'], ['x'], []])
  })
  it('goes to somebody else as text and back', () => {
    const r = rule([{ pack: 'x.pack', files: ['a'] }], { solves: true })
    expect(ruleFromText(ruleAsText(r))).toEqual({ when: r.when, take: r.take, what: 'w', by: 'b', solves: true })
    expect([ruleFromText('{}'), ruleFromText('no'), ruleFromText(ruleAsText({ ...r, take: [] }))]).toEqual([null, null, null])
  })
})

describe('marking', () => {
  it('keeps a wholly marked folder as the folder', () => {
    const all = ['a/b/c/1', 'a/b/c/2', 'a/b/d/1', 'a/b/d/2', 'a/e']
    expect(foldFiles(['a/b/c/1', 'a/b/c/2', 'a/b/d/1'], all, 2)).toEqual(['a/b/c/', 'a/b/d/1'])
    expect(foldFiles(['a/b/c/1', 'a/b/c/2', 'a/b/d/1', 'a/b/d/2'], all, 2)).toEqual(['a/b/'])
    expect(foldFiles(['a/b/c/1', 'a/b/c/2'], all)).toEqual(['a/b/c/1', 'a/b/c/2']) // a few files stay what was marked
    expect(foldFiles(all, all, 2)).toEqual(['a/b/', 'a/e'])
  })
  it('searches with words, and with commas for one or the other', () => {
    const f = searchFor('dragon storm, jade')!
    expect(['cth_dragon/storm.dds', 'jade.png', 'dragon.dds'].map(f)).toEqual([true, true, false])
    expect(searchFor(' , ')).toBeNull()
  })
})
