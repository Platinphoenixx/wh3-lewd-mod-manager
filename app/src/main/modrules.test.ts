import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import type { InstalledPack } from '@shared/api'
import { foldFiles, ruleAsText, ruleFromText, ruleState, rulesFor, searchFor, withoutSolved, type ModRule } from '@shared/modrules'
vi.mock('electron', () => ({ app: { getPath: () => tmpdir() } }))
vi.mock('./store', () => ({ readJson: async (_: string, f: unknown) => f, writeJson: async () => {} }))
import { emptyTable, openAny, withoutRows } from './anytable'
import { newLoc, openLoc, writeLoc } from './dbtable'
import { checkRule, planRules, RULES_FOLDER, withRules } from './modrules'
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
    expect(withoutRows(T, b, [key, 'nobody'])).toEqual({ data: table([['b', 'u', '*']]), missing: ['nobody'] })
    expect(withoutRows(T, b, [])!.data).toEqual(b)
    expect(withoutRows('no_such_table_tables', b, [key])).toBeNull()
    expect(emptyTable(table([['a', 'u']], 0), table([['a', 'u', '*']]))).toEqual(table([])) // the version the game wants
    expect(emptyTable(b)).toEqual(table([]))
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
  it('is on for a mod author\'s, off once most say it does not work, and as the player says', () => {
    const base = rule([{ pack: 'x.pack', files: ['a'] }])
    expect(ruleState(base, undefined, false)).toBe('offered')
    expect(ruleState(base, undefined, true)).toBe('on')
    expect(ruleState({ ...base, author: 'a' }, undefined, false)).toBe('on')
    expect(ruleState({ ...base, author: 'a', votes: { up: 1, down: 4 } }, undefined, false)).toBe('off')
    expect(ruleState({ ...base, author: 'a' }, false, false)).toBe('off')
    expect(ruleState({ ...base, votes: { up: 1, down: 4 } }, true, false)).toBe('on')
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
