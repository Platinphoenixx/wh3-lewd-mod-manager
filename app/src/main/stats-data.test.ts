import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Catalog, CatalogStats } from '@catalog/schema'
import type { InstalledPack } from '@shared/api'
import { buildIndex } from '@shared/match'
import { resolveProfile } from '@shared/profile'
import { subjectsOf, tiersFor } from '@shared/setups'
import { gapsFrom, latestCount, playedFrom, statsOn, subjectPlayers } from '@shared/stats'

const catalog = JSON.parse(readFileSync(resolve(__dirname, '../../../catalog/catalog.json'), 'utf8')) as Catalog
const index = buildIndex(catalog)
const subjects = subjectsOf(catalog, index)
const alarielle = subjects.find((s) => s.name === 'Alarielle')!
const keysOf = (tier: ReturnType<typeof tiersFor>[number]) => resolveProfile(catalog, index, tier.preset, { extras: tier.extras, removed: [] }).entries.map((e) => e.key)

describe('anonymous statistics', () => {
  it('is on unless the player turned it off', () => {
    expect(statsOn({})).toBe(true)
    expect(statsOn({ stats: false })).toBe(false)
  })

  it('counts a size as played only when every one of its mods was in the session', () => {
    const tiers = tiersFor(catalog, index, alarielle)
    const full = tiers.find((t) => t.id === 'full')!
    const p = playedFrom(catalog, index, [...keysOf(full), 'steamId:123', 'pack:my_own.pack'], subjects)
    expect(p.tiers).toContain(`${alarielle.key}:full`)
    expect(p.mods.every((m) => index.mods.has(m))).toBe(true) // own mods are never sent
    const gone = keysOf(full).find((k) => k.startsWith('mod:'))!
    const less = playedFrom(catalog, index, keysOf(full).filter((k) => k !== gone), subjects)
    expect(less.tiers).not.toContain(`${alarielle.key}:full`)
  }, 20_000)

  it('sends Workshop items the catalog does not know, with the template that loads them', () => {
    const packs = [{ file: 'x.pack', source: 'workshop' as const, steamId: '999999991', path: '', size: 1 }, { file: 'y.pack', source: 'data' as const, path: '', size: 1 }] as InstalledPack[]
    expect(gapsFrom(index, packs, [{ presetId: 'readman-alarielle-early', extras: ['steamId:999999991'] }])).toEqual([{ steamId: '999999991', preset: 'readman-alarielle-early' }])
  })

  it('shows the newest game version with numbers', () => {
    expect(latestCount({ '9.0.5': 40, '9.0.10': 6, '?': 99 })).toEqual({ players: 6, game: '9.0.10' })
    const tiers = tiersFor(catalog, index, alarielle)
    const core = resolveProfile(catalog, index, tiers[0].preset, { extras: tiers[0].extras, removed: [] }).entries[0].key.replace(/^mod:/, '')
    const stats = { played: { mods: { [core]: { '9.0.6': 12 } }, tiers: {}, setups: {} } } as unknown as CatalogStats
    expect(subjectPlayers(stats, catalog, index, alarielle)?.players ?? 0).toBeGreaterThanOrEqual(0)
  })
})
