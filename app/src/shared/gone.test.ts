import { describe, expect, it } from 'vitest'
import type { Catalog, Mod } from '@catalog/schema'
import { buildIndex } from './match'
import { goneNeeds, goneText, unobtainable } from './gone'
import { fitInProfile, missingNeeds } from './fit'
import type { Profile } from './profile'

function mod(id: string, extra: Partial<Mod> = {}): Mod {
  return {
    id, name: id, authors: [], kind: 'units', summary: '', tags: [], sources: {}, packs: [], relations: [],
    curation: { lastChecked: '2026-11-29', confidence: 'high' }, ...extra
  }
}
const src = { type: 'loverslab' as const }
const ll = (id: string, removed = false) => ({ loverslab: { fileId: id, url: `https://www.loverslab.com/files/file/${id}-x/`, category: 'mods', ...(removed ? { removed } : {}) } })

// Dead's Kislev Units: its Workshop item is gone, and a LoversLab reskin for its units needs it.
const catalog: Catalog = {
  schemaVersion: 1, generatedAt: '', sources: [], tiers: [], notes: [], campaignGuides: [], external: [],
  mods: [
    mod('kislev', { kind: 'campaign', playAs: [{ character: 'Katarin' }], sources: { steam: [{ id: '1' }] } }),
    mod('dead-units', { name: "Dead's Kislev Units (removed)", sources: { steam: [{ id: '2', removed: true }] } }),
    mod('reindeer', { kind: 'submod', sources: ll('3'), relations: [{ kind: 'requires', target: { mod: 'dead-units' }, source: src }] }),
    mod('on-top', { sources: ll('4'), relations: [{ kind: 'requires', target: { mod: 'reindeer' }, source: src }] }),
    mod('maybe', { sources: ll('5'), relations: [{ kind: 'requires', target: { mod: 'dead-units' }, condition: 'only with the units version', source: src }] }),
    mod('old-assets', { sources: { steam: [{ id: '6', removed: true }] } }),
    mod('new-assets', { sources: { steam: [{ id: '7' }] }, relations: [{ kind: 'supersedes', target: { mod: 'old-assets' }, source: src }] }),
    mod('skin', { sources: ll('8'), relations: [{ kind: 'requires', target: { mod: 'old-assets' }, source: src }] }),
    mod('ll-gone', { sources: ll('9', true) }),
    mod('ll-also-steam', { sources: { ...ll('10', true), steam: [{ id: '11' }] } })
  ],
  presets: [{
    id: 'katarin', name: 'Katarin', playAs: ['Katarin'], phase: 'early', origin: 'tested', source: { type: 'discord' },
    entries: [{ pack: 'kislev.pack', from: 'steam', steamId: '1', target: { mod: 'kislev' } }]
  }]
}
const index = buildIndex(catalog)
const m = (id: string) => index.mods.get(id)!
const profile: Profile = { id: 'p', name: 'P', presetId: 'katarin', extras: [], removed: [], createdAt: '', updatedAt: '' }

describe('mods nobody can get any more', () => {
  it('is told from the sources alone', () => {
    expect(unobtainable(m('dead-units'))).toBe(true)
    expect(unobtainable(m('ll-gone'))).toBe(true)
    expect(unobtainable(m('ll-also-steam'))).toBe(false) // the Workshop copy is still there
    expect(unobtainable(m('reindeer'))).toBe(false)
  })

  it('makes what strictly needs them unusable, also one step further, unless a successor stands in', () => {
    expect(goneNeeds(index, m('reindeer')).map((x) => x.id)).toEqual(['dead-units'])
    expect(goneNeeds(index, m('on-top')).map((x) => x.id)).toEqual(['dead-units'])
    expect(goneNeeds(index, m('maybe'))).toEqual([]) // only in a case
    expect(goneNeeds(index, m('skin'))).toEqual([]) // new-assets replaces old-assets
    expect(goneText(goneNeeds(index, m('reindeer')))).toBe("Needs Dead's Kislev Units, which nobody can get any more (removed from the Steam Workshop) – it cannot work without it.")
  })

  it('is no longer offered, and nothing waits for it', () => {
    const fit = fitInProfile(catalog, index, catalog.presets[0], profile, 'mod:reindeer')
    expect(fit.state).toBe('gone')
    expect(fit.canAdd).toBe(false)
    expect(fitInProfile(catalog, index, catalog.presets[0], profile, 'mod:dead-units').state).toBe('gone')
    expect(missingNeeds(index, m('reindeer'), () => false)).toEqual([])
  })
})
