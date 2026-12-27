import { describe, expect, it } from 'vitest'
import type { Catalog, Mod, Relation } from '@catalog/schema'
import type { InstalledPack } from './api'
import { buildIndex } from './match'
import type { Profile } from './profile'
import { replacementFor, replaceMod, successorOf, withReplaced } from './replaced'

const rel = (kind: Relation['kind'], mod: string, more: Partial<Relation> = {}): Relation => ({ kind, target: { mod }, ...more }) as Relation
const mod = (id: string, more: Partial<Mod> = {}): Mod =>
  ({ id, name: id, kind: 'units', authors: [], summary: '', tags: [], sources: { steam: [{ id: `9${id}` }] }, packs: [{ file: `${id}.pack`, from: 'steam', steamId: `9${id}` }], relations: [], status: 'stable', ...more }) as unknown as Mod
const catalog = {
  mods: [
    mod('old', { status: 'superseded' }), mod('new', { relations: [rel('supersedes', 'old'), rel('supersedes', 'old2'), rel('requires', 'lib')] }), mod('lib'), mod('other'),
    mod('older', { status: 'superseded' }), mod('between', { status: 'superseded', relations: [rel('supersedes', 'older')] }), mod('today', { relations: [rel('supersedes', 'between')] }),
    mod('left', { status: 'abandoned' }), mod('heir', { relations: [rel('supersedes', 'left'), rel('incompatible', 'other')] }),
    mod('lone', { status: 'superseded' }), mod('two', { status: 'superseded' }), mod('two-a', { relations: [rel('supersedes', 'two')] }), mod('two-b', { relations: [rel('supersedes', 'two')] }),
    mod('case', { status: 'superseded' }), mod('case-new', { relations: [rel('supersedes', 'case', { condition: 'when playing as Dechala' })] }),
    mod('clash', { status: 'superseded' }), mod('clash-new', { relations: [rel('supersedes', 'clash'), rel('incompatible', 'other')] }),
    mod('fine'), mod('fine-new', { relations: [rel('supersedes', 'fine')] }), mod('needs-new', { relations: [rel('requires', 'new')] }),
    mod('old2', { status: 'superseded' })
  ],
  external: [], campaignGuides: [],
  presets: [{ id: 't', name: 'T', playAs: ['X'], phase: 'any', origin: 'tested', source: { type: 'twmods' }, entries: [{ pack: 'old.pack', steamId: '9old', from: 'steam', target: { mod: 'old' } }, { pack: 'other.pack', steamId: '9other', from: 'steam', target: { mod: 'other' } }] }]
} as unknown as Catalog
const index = buildIndex(catalog)
// The same with a template that has the new mod itself.
const cat2 = { ...catalog, mods: catalog.mods, presets: [{ ...catalog.presets[0], id: 't2', entries: [{ pack: 'new.pack', steamId: '9new', from: 'steam', target: { mod: 'new' } }, { pack: 'lib.pack', steamId: '9lib', from: 'steam', target: { mod: 'lib' } }] }] } as unknown as Catalog
const ix2 = buildIndex(cat2)
const has = (id: string): InstalledPack => ({ file: `${id}.pack`, source: 'workshop', steamId: `9${id}`, path: `D:/${id}.pack`, size: 1, mtime: 1 })
const profile = (more: Partial<Profile>): Profile => ({ id: 'p', name: 'P', presetId: 'empty', extras: [], removed: [], createdAt: '', updatedAt: '', ...more })
const run = (more: Partial<Profile>, packs: InstalledPack[] = []) => withReplaced(catalog, index, profile(more), packs)

describe('mods another one took the place of', () => {
  it('finds the current one, over several steps, and only when it is clear', () => {
    expect(successorOf(index, 'mod:old')?.id).toBe('new')
    expect(successorOf(index, 'mod:older')?.id).toBe('today')
    expect(successorOf(index, 'mod:left')?.id).toBe('heir')
    for (const k of ['mod:lone', 'mod:two', 'mod:case', 'mod:fine', 'mod:new', 'mod:nobody', 'steamId:9']) expect(successorOf(index, k)).toBeUndefined()
  })

  it('replaces one that is not on the PC by itself and says so', () => {
    const p = run({ extras: ['mod:old', 'mod:other'], moved: { 'mod:old': 'mod:other', 'mod:other': 'mod:old' }, files: { 'mod:old': ['old.pack'] } })
    expect(p.extras).toEqual(['mod:other', 'mod:new'])
    expect(p.replaced).toEqual([{ from: 'mod:old', to: 'mod:new' }])
    expect(p.moved).toEqual({ 'mod:other': 'mod:new' })
    expect(p.files).toEqual({})
    expect(p.takenOut ?? []).toEqual([])
    // Read again it stays the same.
    expect(withReplaced(catalog, index, p, [])).toBe(p)
  })

  it('leaves one that is installed, and one the player put back', () => {
    expect(run({ extras: ['mod:old'] }, [has('old')]).extras).toEqual(['mod:old'])
    expect(run({ extras: ['mod:old'], replaced: [{ from: 'mod:old', to: 'mod:new' }] }).extras).toEqual(['mod:old'])
  })

  it('only takes it out when the new one is in the playset, also as a requirement', () => {
    expect(run({ extras: ['mod:old', 'mod:new'] })).toMatchObject({ extras: ['mod:new'], replaced: [{ from: 'mod:old', to: 'mod:new', there: true }] })
    expect(run({ extras: ['mod:old', 'mod:needs-new'] })).toMatchObject({ extras: ['mod:needs-new'], replaced: [{ there: true }] })
  })

  it('keeps it off when the old one was off, and never switches the new one on', () => {
    expect(run({ extras: ['mod:old'], off: ['mod:old'] })).toMatchObject({ extras: ['mod:new'], off: ['mod:new'] })
    expect(run({ extras: ['mod:old', 'mod:new'], off: ['mod:new'] }).extras).toEqual(['mod:old', 'mod:new'])
  })

  it('does nothing when the new one does not go with the playset, is not clear, or the playset is a friend’s', () => {
    expect(run({ extras: ['mod:clash', 'mod:other'] }).extras).toEqual(['mod:clash', 'mod:other'])
    expect(run({ extras: ['mod:clash'] }).extras).toEqual(['mod:clash-new'])
    expect(run({ extras: ['mod:lone', 'mod:two', 'mod:case'] }).extras).toEqual(['mod:lone', 'mod:two', 'mod:case'])
    // An abandoned one is replaced, too, unless its successor clashes.
    expect(run({ extras: ['mod:left'] }).extras).toEqual(['mod:heir'])
    expect(run({ extras: ['mod:left', 'mod:other'] }).extras).toEqual(['mod:left', 'mod:other'])
    expect(run({ extras: ['mod:old'], friend: { code: 'A' } as Profile['friend'] }).extras).toEqual(['mod:old'])
  })

  it('never brings back what the player took out or keeps off', () => {
    const t = { presetId: 't2' }
    expect(withReplaced(cat2, ix2, profile({ ...t, extras: ['mod:old'], removed: ['mod:new'], takenOut: ['mod:new'] }), []).extras).toEqual(['mod:old'])
    expect(withReplaced(cat2, ix2, profile({ ...t, extras: ['mod:old'], removed: ['mod:new'] }), []).extras).toEqual(['mod:old'])
    expect(run({ extras: ['mod:old'], forcedOff: ['mod:new'] }).extras).toEqual(['mod:old'])
    // Off with an old one that was off too: the old one goes, nothing is switched on.
    expect(withReplaced(cat2, ix2, profile({ ...t, extras: ['mod:old'], off: ['mod:old'], removed: ['mod:new'] }), [])).toMatchObject({ extras: [], removed: ['mod:new'] })
  })

  it('leaves no stale entry when the new one only comes along as a requirement', () => {
    expect(run({ extras: ['mod:old', 'mod:needs-new'], off: ['mod:old'] })).toMatchObject({ extras: ['mod:needs-new'], off: [] })
  })

  it('two old mods with one successor, the first off: both go', () => {
    expect(run({ extras: ['mod:old', 'mod:old2'], off: ['mod:old'] })).toMatchObject({ extras: ['mod:new'], off: [] })
  })

  it('counts an installed copy of the same file name as on the PC', () => {
    expect(run({ extras: ['mod:old'] }, [{ ...has('old'), source: 'data', steamId: undefined }]).extras).toEqual(['mod:old'])
    // The successor's own Workshop file of that name does not count for the old one.
    expect(run({ extras: ['mod:old'] }, [{ ...has('old'), steamId: '9new' }]).extras).toEqual(['mod:new'])
  })

  it('keeps the place of an own mod pinned above the old one', () => {
    const p = run({ extras: ['mod:other', 'mod:old', 'pack:mine.pack'], pins: { 'pack:mine.pack': 'mod:old' }, imported: { source: 's', at: '', order: ['mod:other', 'pack:mine.pack', 'mod:old', 'mod:lib'], packs: {} } })
    expect(p.pins).toEqual({ 'pack:mine.pack': 'mod:lib' })
    expect(run({ extras: ['mod:old', 'pack:mine.pack'], pins: { 'pack:mine.pack': 'mod:old' } }).pins).toEqual({ 'pack:mine.pack': 'mod:new' })
  })

  it('takes it out of an imported list with its packs', () => {
    const p = run({ extras: ['mod:other', 'mod:old'], imported: { source: 's', at: '', order: ['mod:other', 'mod:old'], packs: { 'mod:other': ['other.pack'], 'mod:old': ['old.pack'] }, files: ['other.pack', 'old.pack'] } })
    expect(p.extras).toEqual(['mod:other', 'mod:new'])
    expect(p.imported).toMatchObject({ order: ['mod:other'], packs: { 'mod:other': ['other.pack'] }, files: ['other.pack'] })
  })

  it('“Replace with …” works for a template’s own mod, which can be put back', () => {
    const preset = catalog.presets[0]
    expect(replacementFor(catalog, index, preset, profile({ presetId: 't' }), 'mod:old')).toMatchObject({ key: 'mod:new', fit: { state: 'fits' } })
    const p = replaceMod(profile({ presetId: 't' }), ['mod:old', 'mod:other'], 'mod:old', 'mod:new', ['old.pack'])
    expect(p).toMatchObject({ extras: ['mod:new'], removed: ['mod:old'], takenOut: ['mod:old'] })
    // The new one was off: replacing by hand switches it on.
    expect(replaceMod(profile({ extras: ['mod:old', 'mod:new'], off: ['mod:new'] }), [], 'mod:old', 'mod:new')).toMatchObject({ extras: ['mod:new'], off: [] })
    expect(replacementFor(catalog, index, preset, profile({ presetId: 't', extras: ['mod:clash'] }), 'mod:clash')?.fit.state).toBe('conflict')
  })
})
