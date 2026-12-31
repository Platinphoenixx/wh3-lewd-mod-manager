import { describe, expect, it } from 'vitest'
import type { Mod } from '@catalog/schema'
import { compareLists, compareOrder } from './compare'

describe('comparing two lists', () => {
  it('says what only each has and how many are in both', () => {
    expect(compareLists(['mod:a', 'mod:b', 'mod:c', 'mod:c'], ['mod:b', 'mod:d'])).toEqual({ a: { only: ['mod:a', 'mod:c'], n: 3 }, b: { only: ['mod:d'], n: 2 }, both: 1 })
    expect(compareLists(['mod:a'], ['mod:a'])).toEqual({ a: { only: [], n: 1 }, b: { only: [], n: 1 }, both: 1 })
  })
  it('puts campaigns first and general mods last', () => {
    const m = (id: string, kind: Mod['kind'], tags: string[] = []) => ({ id, name: id, kind, tags }) as unknown as Mod
    const mods = new Map([m('cam', 'campaign'), m('skin', 'reskin'), m('ui', 'utility', ['general']), m('units', 'units'), m('b-skin', 'reskin')].map((x) => [`mod:${x.id}`, x]))
    const keys = ['mod:ui', 'pack:own.pack', 'mod:skin', 'mod:units', 'mod:cam', 'mod:b-skin']
    expect(keys.sort(compareOrder((k) => mods.get(k), (k) => mods.get(k)?.name ?? k))).toEqual(['mod:cam', 'mod:units', 'mod:b-skin', 'mod:skin', 'mod:ui', 'pack:own.pack'])
  })
})
