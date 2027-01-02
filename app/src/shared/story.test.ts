import { expect, test } from 'vitest'
import type { Catalog, Mod, Preset } from '@catalog/schema'
import { buildIndex } from './match'
import { candidates, EMPTY_PRESET, resolveProfile, takeModsOut, putModsBack, type Profile } from './profile'
import { partsOf } from './saves'
import { storyFor, withStory } from './story'
import { suggestForProfile } from './suggest'

const mod = (id: string, extra: Partial<Mod> = {}): Mod => ({ id, name: id, authors: ['x'], kind: 'submod', summary: '', tags: [], sources: {}, packs: [], relations: [], curation: { lastChecked: '2026-10-31', confidence: 'high' }, ...extra } as Mod)
const src = { type: 'discord' as const }
const atb = mod('atb', { kind: 'campaign', playAs: [{ character: 'Alarielle' }] as never, packs: [{ file: 'atb.pack', from: 'steam', steamId: '1' }, { file: 'assets.pack', from: 'steam', steamId: '2' }, { file: 'extra.pack', from: 'download', optional: true }] })
const realm = mod('realm', { kind: 'campaign', playAs: [{ character: 'Miao Ying' }] as never, packs: [{ file: 'realm.pack', from: 'steam' }], relations: [{ kind: 'requires', target: { mod: 'atb' }, files: ['assets.pack'], source: src }] })
const patch = mod('patch', { onlyFor: ['Miao Ying'], story: { short: 'ATB', text: '' }, packs: [{ file: 'patch.pack', from: 'download' }], loadOrder: { above: [{ mod: 'atb' }] }, relations: [{ kind: 'requires', target: { mod: 'atb' }, pack: 'atb.pack', source: src }] })
const more = mod('more', { relations: [{ kind: 'requires', target: { mod: 'atb' }, pack: 'atb.pack', source: src }] })
const catalog = { mods: [atb, realm, patch, more], external: [], presets: [], collections: [] } as unknown as Catalog
const index = buildIndex(catalog)
const entry = (m: string, pack: string) => ({ pack, target: { mod: m }, from: 'steam' as const })
const list = (playAs: string[], ...packs: string[]): Preset => ({ id: 'l', name: 'l', playAs, phase: 'any', origin: 'tested', source: { type: 'derived' }, entries: [entry('realm', 'realm.pack'), ...packs.map((p) => entry('atb', p))] } as Preset)
const miao = list(['Miao'], 'assets.pack')
const plain = { extras: [], removed: [] } as unknown as Profile
const load = (p: Partial<Profile>, preset = miao) => resolveProfile(catalog, index, preset, { ...plain, ...p }).entries.flatMap((e) => e.packs ?? [e.key])

test('a list that has only files of the campaign can take its story in, for the character the patch is for', () => {
  expect(storyFor(index, miao)).toMatchObject({ pack: 'mod:patch', target: 'mod:atb', character: 'Alarielle', plays: 'Miao', rest: ['atb.pack'] })
  expect(storyFor(index, list(['Miao Ying'], 'atb.pack', 'assets.pack'))).toBeNull() // it has all of it
  expect(storyFor(index, list(['Katarin'], 'assets.pack'))).toBeNull()
  expect(storyFor(index, list(['Miao Ying']))).toBeNull()
  expect(storyFor(index, list([], 'assets.pack'))).toBeNull()
})

test('a list that has the patch without the campaign, and an imported one, can take it in too', () => {
  const shared = { ...miao, entries: [...miao.entries, entry('patch', 'patch.pack')] }
  const s = storyFor(index, shared)!
  expect(s.listed).toBe(true)
  expect(load({}, shared)).toEqual(['realm.pack', 'atb.pack', 'assets.pack', 'patch.pack'])
  const on = withStory(plain, s, true)
  expect(on.extras).toEqual([])
  expect(load(on, shared)).toEqual(['realm.pack', 'atb.pack', 'assets.pack', 'patch.pack'])
  expect(load(withStory(on, s, false), shared)).toEqual(['realm.pack', 'assets.pack'])
  const imported = { ...plain, extras: ['mod:realm', 'mod:atb'], playAs: ['Miao Ying'], imported: { source: 't', at: '', order: ['mod:realm', 'mod:atb'], packs: { 'mod:realm': ['realm.pack'], 'mod:atb': ['assets.pack'] } } } as Profile
  const t = storyFor(index, EMPTY_PRESET, imported)!
  expect(load(imported, EMPTY_PRESET)).toEqual(['realm.pack', 'assets.pack'])
  expect(load(withStory(imported, t, true), EMPTY_PRESET)).toEqual(['realm.pack', 'mod:patch', 'atb.pack', 'assets.pack'])
  expect(storyFor(index, EMPTY_PRESET, { ...imported, playAs: ['Katarin'] })).toBeNull()
})

test('with the story the patch and the whole campaign load, without it nothing changes', () => {
  const story = storyFor(index, miao)!
  expect(load({})).toEqual(['realm.pack', 'assets.pack'])
  const on = withStory(plain, story, true)
  expect(load(on)).toEqual(['realm.pack', 'mod:patch', 'atb.pack', 'assets.pack'])
  const e = resolveProfile(catalog, index, miao, on).entries.find((x) => x.key === 'mod:atb')!
  expect(e).toMatchObject({ pack: 'atb.pack', steamId: '1', exact: ['atb.pack'] })
  expect(partsOf(index, [e]).get('mod:atb')).toMatchObject({ on: true })
  expect(load(withStory(on, story, false))).toEqual(['realm.pack', 'assets.pack'])
  // Switched off, the patch takes the campaign with it; taken out and put back it is as it was.
  expect(load({ ...on, extras: [] })).toEqual(['realm.pack', 'assets.pack'])
  const back = putModsBack(takeModsOut(on, new Set(['mod:realm', 'mod:atb']), ['mod:patch']), new Set(['mod:realm', 'mod:atb']), ['mod:patch'])
  expect(load(back)).toContain('atb.pack')
})

test('the patch never loads without the campaign, however it came in, and wins over it', () => {
  // Without the campaign its tables name things nobody has, and the game stops.
  expect(load({ extras: ['mod:patch'] })).toEqual(['realm.pack', 'mod:patch', 'atb.pack', 'assets.pack'])
  // A mod the catalog calls outdated later still brings it: a running campaign keeps what it has.
  const old = buildIndex({ ...catalog, mods: [atb, realm, { ...patch, status: 'superseded' }, more] } as Catalog)
  expect(resolveProfile(catalog, old, miao, { ...plain, extras: ['mod:patch'] }).entries.flatMap((e) => e.packs ?? [e.key])).toContain('atb.pack')
  // Added to an imported list without the campaign, it stands above what comes along with it.
  const own = { ...plain, extras: ['mod:more2', 'mod:patch'], playAs: ['Miao Ying'], imported: { source: 't', at: '', order: ['mod:more2'], packs: {} } } as Profile
  const keys = resolveProfile(catalog, index, EMPTY_PRESET, own).entries.map((e) => e.key)
  expect(keys.indexOf('mod:patch')).toBeLessThan(keys.indexOf('mod:atb'))
})

test('the patch is no suggestion of its own, and with the story what needs the campaign counts as at home', () => {
  const of = (p: Profile) => candidates(catalog, index, miao, p)
  const s = suggestForProfile(catalog, index, miao, plain, of(plain))
  expect(JSON.stringify(s)).not.toContain('"mod:patch"')
  const whole = { ...plain, extras: ['mod:more'] }
  expect(JSON.stringify(suggestForProfile(catalog, index, miao, whole, of(whole)))).toContain('"mod:patch"')
  expect(of(plain).find((c) => c.key === 'mod:more')!.needsWhole).toEqual(['mod:atb'])
  expect(of(withStory(plain, storyFor(index, miao)!, true)).find((c) => c.key === 'mod:more')!.needsWhole).toEqual([])
})

test('an imported list with the patch and only the assets gets the campaign; ATB taken out comes back whole with an added patch', () => {
  const packs = { 'mod:realm': ['realm.pack'], 'mod:atb': ['assets.pack'], 'mod:patch': ['patch.pack'] }
  const came = { ...plain, extras: ['mod:realm', 'mod:atb', 'mod:patch'], playAs: ['Miao Ying'], imported: { source: 't', at: '', order: ['mod:realm', 'mod:atb', 'mod:patch'], packs } } as Profile
  expect(load(came, EMPTY_PRESET)).toEqual(['realm.pack', 'patch.pack', 'atb.pack', 'assets.pack'])
  const s = storyFor(index, EMPTY_PRESET, came)!
  const off = withStory(came, s, false)
  expect(load(off, EMPTY_PRESET)).toEqual(['realm.pack', 'assets.pack'])
  expect(load(withStory(off, s, true), EMPTY_PRESET)).toContain('atb.pack')
  // A list that was played with both keeps its order.
  const both = { ...came, imported: { ...came.imported!, packs: { ...packs, 'mod:atb': ['atb.pack', 'assets.pack'] } } } as Profile
  expect(load(both, EMPTY_PRESET)).toEqual(['realm.pack', 'atb.pack', 'assets.pack', 'patch.pack'])
  // Taken out of the list and needed by a patch the player added, ATB comes back as a whole mod, not as its campaign alone.
  const out = { ...came, extras: ['mod:realm', 'mod:patch'], imported: { ...came.imported!, order: ['mod:realm', 'mod:atb'], packs: { 'mod:realm': ['realm.pack'], 'mod:atb': ['assets.pack'] } } } as Profile
  expect(load(out, EMPTY_PRESET)).toContain('mod:atb')
})
