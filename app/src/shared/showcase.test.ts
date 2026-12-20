import { describe, expect, it } from 'vitest'
import type { Catalog, Mod, Preset } from '@catalog/schema'
import type { Subject } from './setups'
import { farLine, plainName, playersSay, playsetShowcase, playsetTitle, rootTemplate, sharedAgo } from './showcase'

const mod = (id: string, extra: Partial<Mod> = {}): Mod => ({
  id, name: id, authors: [], kind: 'reskin', summary: '', tags: [], sources: {}, packs: [], relations: [],
  curation: { lastChecked: '2026-12-19', confidence: 'high' }, images: [{ url: `https://img/${id}.png`, kind: 'cover', source: 'steam' }], ...extra
} as Mod)
const list = (id: string, mods: string[], extra: Partial<Preset> = {}): Preset => ({
  id, name: id, playAs: ['Ala'], phase: 'any', origin: 'community', source: { type: 'community', date: '2026-12-01' },
  entries: mods.map((m) => ({ pack: `${m}.pack`, from: 'steam', target: { mod: m } })), community: { base: 'base' }, ...extra
} as Preset)
const mods = ['core', 'common', 'a', 'b', 'c'].map((x) => mod(x)).concat(
  mod('camera', { tags: ['general'] }), mod('tool', { kind: 'utility' }), mod('camp', { kind: 'campaign' }),
  mod('onlyLL', { images: [{ url: 'https://static.loverslab.com/x.jpg', kind: 'cover', source: 'loverslab' }] }), mod('bare', { images: [] }))
const presets = [
  list('base', ['core'], { origin: 'tested', community: undefined }),
  list('one', ['core', 'common', 'a', 'camera', 'tool', 'onlyLL', 'bare'], { votes: { up: 3, down: 0 } }),
  list('two', ['core', 'common', 'camp', 'b'], { community: { base: 'one' } }),
  list('broken', ['core', 'common'], { votes: { up: 0, down: 1 }, uses: 30 }),
  list('solo', ['c'], { playAs: ['Val'], community: {}, votes: { up: 9, down: 0 } }),
  list('makers', ['core', 'c'], { managedBy: ['x'] }),
  list('official', ['core', 'b'], { managedBy: ['x'], official: true })
]
const catalog = { mods, presets } as unknown as Catalog
const subjects = [{ key: 'ala', name: 'Ala', presets: presets.filter((p) => p.playAs?.[0] === 'Ala') }] as unknown as Subject[]
const { makers, groups } = playsetShowcase(catalog, subjects)
const card = (id: string) => [...makers, ...groups.flatMap((g) => g.cards)].find((c) => c.preset.id === id)!

describe('the players\' playsets', () => {
  it('stand by character, the most shared first, what fails last, makers\' apart', () => {
    expect(groups.map((g) => [g.name, g.cards.map((c) => c.preset.id)])).toEqual([['Ala', ['one', 'two', 'broken']], ['Val', ['solo']]])
    expect(makers.map((c) => c.preset.id)).toEqual(['makers'])
  })
  it('put the character the start page leads with first, with the official list of their campaign on top', () => {
    const subs = [subjects[0], { key: 'val', name: 'Val', characters: ['Val'], presets: presets.filter((p) => p.playAs?.[0] === 'Val') }] as unknown as Subject[]
    const led = playsetShowcase(catalog, subs, 'Ala').groups
    expect(led.map((g) => [g.name, g.cards.map((c) => c.preset.id)])).toEqual([['Ala', ['official', 'one', 'two', 'broken']], ['Val', ['solo']]])
    expect(playsetShowcase(catalog, subs, 'Val').groups.map((g) => g.name)).toEqual(['Val', 'Ala'])
  })
  it('say what a player added, the mods few others have first', () => {
    expect(card('one').added).toBe(6)
    expect(card('one').own.map((m) => m.id)).toEqual(['a', 'onlyLL', 'bare', 'common'])
    expect(card('two').own.map((m) => m.id)).toEqual(['camp', 'b', 'common'])
  })
  it('show pictures of these mods, then the template\'s; none without a picture', () => {
    expect(card('one').pics.map((m) => m.id)).toEqual(['a', 'onlyLL', 'common', 'core'])
    expect(card('one').ownPics).toBe(3)
  })
  it('show what no other card shows as long as there is enough', () => {
    const many = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6']
    const cat = { mods: many.map((x) => mod(x)), presets: [list('p', many.slice(0, 5), { community: {}, uses: 9 }), list('q', many, { community: {} })] } as unknown as Catalog
    const cards = playsetShowcase(cat, []).groups[0].cards
    expect(cards[1].pics.map((m) => m.id)).toContain('m6')
    expect(cards[1].pics).toHaveLength(5)
  })
  it('find the template through other shared lists, and no endless circle', () => {
    const by = new Map(presets.map((p) => [p.id, p]))
    expect(rootTemplate(by, by.get('two')!)?.id).toBe('base')
    const x = list('x', [], { community: { base: 'y' } }), y = list('y', [], { community: { base: 'x' } })
    expect(rootTemplate(new Map([['x', x], ['y', y]]), x)).toBeUndefined()
  })
  it('keep a name the player chose and drop the app\'s own', () => {
    const title = (name: string, group = 'Alarielle') => playsetTitle({ group, preset: list('t', ['a', 'b'], { name }) })
    expect(title('Alarielle – Everything')).toBe('Alarielle, 2 mods')
    expect(title('Alarielle')).toBe('Alarielle, 2 mods')
    expect(title('Alarielle (imported list)')).toBe('Alarielle, 2 mods')
    expect(title('Alarielle – All in one')).toBe('Alarielle – All in one')
    expect(title('My Morathi', 'Morathi')).toBe('My Morathi')
  })
  it('say in words what other players think', () => {
    const p = (up: number, down: number) => list('v', [], { votes: { up, down } })
    expect(playersSay(p(5, 0))).toEqual({ text: '5 players say it works', mood: 'good' })
    expect(playersSay(p(1, 0)).text).toBe('1 player says it works')
    expect(playersSay(p(2, 0), 9).text).toBe('9 players ran it 1 h+ without a crash')
    expect(playersSay(p(2, 1), 9)).toEqual({ text: '2 of 3 say it works', mood: 'mixed' })
    expect(playersSay(p(0, 1))).toEqual({ text: "1 player: it didn't work", mood: 'bad' })
    expect(playersSay(list('n', [])).mood).toBe('none')
  })
  it('count only turns that say something, and the days since', () => {
    expect(farLine('turn 100 corruption stage 3')).toBe('played to turn 100')
    expect(farLine('finished the campaign')).toBe('played to the end')
    expect(farLine('turn 1')).toBe('')
    expect(farLine()).toBe('')
    const now = Date.parse('2026-12-19T10:00:00Z')
    expect(['2026-12-19', '2026-12-18', '2026-12-09', '2026-11-16', '2026-09-01'].map((d) => sharedAgo(d, now)))
      .toEqual(['shared today', 'shared yesterday', 'shared 10 days ago', 'shared 4 weeks ago', 'shared 3 months ago'])
    expect(sharedAgo(undefined)).toBe('')
  })
  it('read mod names without their brackets', () => {
    expect(plainName('Valkyrie Legions (Multiple Faction Pack)')).toBe('Valkyrie Legions')
    expect(plainName('[Endo] Wood Elves')).toBe('Wood Elves')
    expect(plainName('[Endo] Cathay')).toBe('[Endo] Cathay')
    expect(plainName('(X)')).toBe('(X)')
    expect(plainName('Dark Elves - Loreful (9.0)')).toBe('Dark Elves')
    expect(plainName('Katarin Optional: another version')).toBe('Katarin Optional')
  })
})
