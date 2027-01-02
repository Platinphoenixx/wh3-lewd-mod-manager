import { expect, test } from 'vitest'
import type { Catalog } from '@catalog/schema'
import { buildIndex } from './match'
import { assignSaves, fitOf, modsOfSave, partsOf, playsetOf, shownSaves } from './saves'

const mod = (id: string, file: string, steam?: string) => ({ id, name: id, kind: 'reskin', status: 'active', relations: [], characters: [], tags: [], packs: [{ file, role: 'main' }], sources: steam ? { steam: [{ id: steam, title: id }] } : {} })
const index = buildIndex({ mods: [mod('a', 'a.pack', '111111111'), mod('b', 'b.pack')], external: [], presets: [], collections: [] } as unknown as Catalog)
const packs = [{ file: 'a.pack', folder: '111111111' }, { file: 'b.pack', folder: 'data' }, { file: 'own.pack', folder: '333333333' }, { file: 'mine.pack', folder: 'data' }]

test('a save’s packs as mods; the app’s own packs, the map and what others bring along are none', () => {
  const mods = modsOfSave(index, { packs: [...packs, { file: '!!!!wh3lmm_script_guard.pack', folder: 'wh3lmm_repairs' }, { file: 'wh3lmm_repair_a.pack', folder: 'wh3lmm_repairs' }, { file: 'wh3_main_combi.pack', folder: 'campaigns' }, { file: 'asset.pack', folder: 'data', needed: true }] })
  expect(mods.also).toEqual(['pack:asset.pack'])
  expect(mods.mods.map((m) => m[0])).toEqual(['mod:a', 'mod:b', 'steamId:333333333', 'pack:mine.pack'])
})

test('what came and went since the save, and the playset it belongs to', () => {
  const save = modsOfSave(index, { packs })
  const all = new Set(['mod:a', 'mod:b', 'steamId:333333333', 'pack:mine.pack'])
  expect(fitOf(save, all)).toEqual({ added: [], gone: [], alike: 1 })
  const now = new Set(['mod:a', 'mod:b', 'steamId:333333333', 'mod:new'])
  expect(fitOf(save, now)).toEqual({ added: ['mod:new'], gone: ['pack:mine.pack'], alike: 0.6 })
  expect(playsetOf(save, [{ id: 'one', loaded: now }])).toBeNull()
  expect(playsetOf(save, [{ id: 'one', loaded: new Set([...all, 'mod:new']) }, { id: 'two', loaded: all }, { id: 'three', loaded: all }])?.id).toBe('two')
  expect(playsetOf({ mods: [], also: [] }, [{ id: 'one', loaded: new Set() }])).toBeNull() // a game without mods is no empty playset's
  expect(fitOf({ mods: [], also: [] }, new Set())).toEqual({ added: [], gone: [], alike: 0 })
})

test('a mod another one brings along, or one a rule loads a copy of, is there: neither added nor removed', () => {
  const save = modsOfSave(index, { packs: [packs[0], { file: 'b.pack', folder: 'data', needed: true }] })
  expect(fitOf(save, new Set(['mod:a', 'mod:b']))).toEqual({ added: [], gone: [], alike: 1 })
  expect(fitOf(save, new Set(['mod:a'])).gone).toEqual([])
  const ruled = modsOfSave(index, { packs: [{ file: 'wh3lmm_without_a.pack', folder: 'wh3lmm_rules' }, packs[1]] })
  expect(fitOf(ruled, new Set(['mod:a', 'mod:b']))).toEqual({ added: [], gone: [], alike: 1 })
})

test('a mod of which only some files load now, or did then, counts as removed or added', () => {
  const ix = buildIndex({ mods: [mod('a', 'a.pack', '111111111'), { ...mod('s', 'story.pack', '222222222'), packs: [{ file: 'story.pack' }, { file: 'assets.pack' }] }], external: [], presets: [], collections: [] } as unknown as Catalog)
  const save = (...files: string[]) => modsOfSave(ix, { packs: files.map((file) => ({ file, folder: 'data' })) })
  const now = (packs?: string[]) => partsOf(ix, [{ key: 'mod:a' }, { key: 'mod:s', needed: { files: ['assets.pack'], by: ['mod:a'], whole: [] }, packs }])
  const all = new Set(['mod:a', 'mod:s'])
  const [whole, part] = [save('a.pack', 'assets.pack', 'Story.pack'), save('a.pack', 'assets.pack')]
  expect(fitOf(whole, all, now(['assets.pack']))).toEqual({ added: [], gone: ['mod:s'], part: ['mod:s'], alike: 0.999 })
  // It stays this playset's save, unless another one has all of the mod.
  expect(playsetOf(whole, [{ id: 'part', loaded: all, parts: now(['assets.pack']) }])?.id).toBe('part')
  expect(playsetOf(whole, [{ id: 'part', loaded: all, parts: now(['assets.pack']) }, { id: 'whole', loaded: all, parts: now() }])?.id).toBe('whole')
  expect(fitOf(part, all, now())).toMatchObject({ added: ['mod:s'], gone: [] })
  // The rest of it is not on this PC: it did not load then and does not now.
  expect(fitOf(part, all, partsOf(ix, [{ key: 'mod:s', needed: { files: ['assets.pack'], by: ['mod:a'], whole: [] } }], new Set(['assets.pack'])))).toMatchObject({ added: [], gone: [], alike: 1 })
  expect(fitOf(whole, all, now())).toMatchObject({ added: [], gone: [], alike: 1 })
  expect(fitOf(part, all, now(['assets.pack']))).toMatchObject({ added: [], gone: [], alike: 1 })
  expect(fitOf(save('a.pack'), all, now())).toMatchObject({ added: ['mod:s'], gone: [] })
})

test('all saves of a campaign belong to one playset', () => {
  const m = (...k: string[]) => ({ mods: k.map((x) => [x]), also: [] })
  const sets = [{ id: 'one', loaded: new Set(['a', 'b']) }, { id: 'two', loaded: new Set(['x', 'y']) }]
  const saves = [{ save: { campaign: '1', at: 3 }, mods: m('a', 'b', 'c', 'd') }, { save: { campaign: '1', at: 2 }, mods: m('a', 'b') }, { save: { campaign: '2', at: 1 }, mods: m('q') }, { save: { campaign: '3', at: 0 }, mods: m('x', 'y') }]
  const ids = (certain?: Record<string, string>) => { const r = assignSaves(saves, sets, certain); return saves.map((s) => r.get(s.save)?.id) }
  expect(ids()).toEqual(['one', 'one', undefined, 'two'])
  expect(assignSaves(saves, sets).get(saves[0].save)!.fit.gone).toEqual(['c', 'd'])
  expect(ids({ 1: 'two', 2: 'one', 3: 'deleted' })).toEqual(['two', 'two', 'one', 'two'])
})

test('the list: the last saves of this campaign, the newest of each other', () => {
  const s = (campaign: string, at: number) => ({ campaign, at })
  const all = [...[1, 2, 3, 4, 5, 6].map((n) => s('x', n)), s('y', 10), s('y', 9), s('z', 0)]
  expect(shownSaves(all, 'x').map((v) => `${v.campaign}${v.at}`)).toEqual(['y10', 'x6', 'x5', 'x4', 'x3', 'z0'])
  expect(shownSaves(all, 'x', (v) => v.campaign !== 'y').map((v) => `${v.campaign}${v.at}`)).toEqual(['x6', 'x5', 'x4', 'x3', 'z0', 'y10'])
  expect(shownSaves(all, undefined).map((v) => `${v.campaign}${v.at}`)).toEqual(['y10', 'x6', 'z0'])
})
