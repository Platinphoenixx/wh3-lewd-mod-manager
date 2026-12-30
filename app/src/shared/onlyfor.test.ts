import { describe, expect, it } from 'vitest'
import type { Catalog, Mod } from '@catalog/schema'
import { buildIndex } from './match'
import { askWhom, onlyForIssues, playsetCharacters, sameCharacter, wrongCharacter } from './onlyfor'
import { EMPTY_PRESET } from './profile'

const mod = (id: string, extra: Partial<Mod> = {}): Mod => ({
  id, name: id, authors: [], kind: 'submod', summary: '', tags: [], sources: {}, packs: [], relations: [],
  curation: { lastChecked: '2026-12-30', confidence: 'high' }, ...extra
})
const catalog = {
  schemaVersion: 1, generatedAt: '', sources: [], tiers: [], notes: [], campaignGuides: [], external: [], presets: [],
  mods: [
    mod('miao-override', { onlyFor: ['Miao Ying'] }), mod('pulvis-compat', { onlyFor: ['Pulvis Libinde'] }),
    mod('atb', { kind: 'campaign', playAs: [{ character: 'Alarielle' }] }), mod('skin', { kind: 'reskin' })
  ]
} as Catalog
const index = buildIndex(catalog)

describe('play-as packs only for their own campaign', () => {
  it('knows one character under two spellings', () => {
    expect(sameCharacter('Miao', 'Miao Ying')).toBe(true)
    expect(sameCharacter('Pulvis Libinde', 'pulvis')).toBe(true)
    expect(sameCharacter('Miao Ying', 'Morathi')).toBe(false)
    expect(sameCharacter('Mia', 'Miao Ying')).toBe(false)
  })
  it('names the character a pack is for when the playset plays someone else', () => {
    expect(wrongCharacter(index.mods.get('miao-override'), ['Alarielle'])).toBe('Miao Ying')
    expect(wrongCharacter(index.mods.get('miao-override'), ['Miao'])).toBeNull()
    expect(wrongCharacter(index.mods.get('miao-override'), [])).toBeNull()
    expect(wrongCharacter(index.mods.get('skin'), ['Alarielle'])).toBeNull()
  })
  it('finds whom a playset plays: the template, the import, and a list of the player\'s own by its campaigns', () => {
    expect(playsetCharacters(index, { id: 'x', playAs: ['Pulvis Libinde'] }, {}, ['mod:atb'])).toEqual(['Pulvis Libinde'])
    expect(playsetCharacters(index, EMPTY_PRESET, { playAs: ['Miao Ying'] }, ['mod:atb'])).toEqual(['Miao Ying', 'Alarielle'])
    expect(playsetCharacters(index, EMPTY_PRESET, {}, ['mod:skin'])).toEqual([])
    // what the player chose ("Plays as") counts alone
    expect(playsetCharacters(index, EMPTY_PRESET, { playAs: ['Miao Ying'], playAsChosen: true }, ['mod:atb'])).toEqual(['Miao Ying'])
  })
  it('asks whom a list of the player\'s own plays while a play-as pack is in it and nobody chose', () => {
    expect([...askWhom(index, EMPTY_PRESET, {}, ['mod:atb', 'mod:miao-override'])]).toEqual([['mod:miao-override', 'Miao Ying']])
    expect(askWhom(index, EMPTY_PRESET, { playAs: ['Alarielle'] }, ['mod:miao-override']).size).toBe(1) // an import\'s guess is no answer
    expect(askWhom(index, EMPTY_PRESET, { playAs: ['Alarielle'], playAsChosen: true }, ['mod:miao-override']).size).toBe(0)
    expect(askWhom(index, { id: 'x' }, {}, ['mod:miao-override']).size).toBe(0)
  })
  it('lists the packs that do not belong, and two for different characters when nobody is named', () => {
    expect(onlyForIssues(index, ['Pulvis Libinde'], ['mod:pulvis-compat', 'mod:miao-override', 'mod:atb']).map((i) => [i.key, i.forWho, i.played]))
      .toEqual([['mod:miao-override', 'Miao Ying', 'Pulvis Libinde']])
    expect(onlyForIssues(index, [], ['mod:pulvis-compat', 'mod:miao-override']).map((i) => i.key)).toEqual(['mod:pulvis-compat', 'mod:miao-override'])
    expect(onlyForIssues(index, [], ['mod:miao-override'])).toEqual([])
    // a list of the player's own whose campaigns play both: still only one can be right
    expect(onlyForIssues(index, ['Miao Ying', 'Pulvis Libinde'], ['mod:pulvis-compat', 'mod:miao-override']).map((i) => [i.key, i.played])).toEqual([['mod:pulvis-compat', undefined], ['mod:miao-override', undefined]])
  })
})
