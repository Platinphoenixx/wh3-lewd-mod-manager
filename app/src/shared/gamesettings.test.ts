import { describe, expect, it } from 'vitest'
import type { Mod } from '@catalog/schema'
import { checkSettings, needLabel, parsePrefs, setPrefs } from './gamesettings'

const PREFS = [
  'gfx_texture_quality 3; # gfx_texture_quality <int>, Set the quality of textures. 0 - small, 3 - ultra #',
  'gfx_unit_quality 2; # gfx_unit_quality <int>, Set the quality of units. 0 - low, 3 - ultra #',
  'gfx_unit_size 3; # gfx_unit_size <int>, Set unit size. 0 - small, 3 - ultra #',
  'gfx_unit_quality_extra 1; # not the same setting #',
  'unit_test false; # unit_test <bool> #',
  ''
].join('\r\n')

const mod = (id: string, extra: Partial<Mod> = {}) =>
  ({ id, name: id, authors: [], kind: 'reskin', summary: '', tags: [], sources: {}, packs: [], relations: [], curation: { lastChecked: '', confidence: 'high' }, ...extra }) as Mod

describe('game settings', () => {
  it('reads the numeric settings of the preferences file', () => {
    expect(parsePrefs(PREFS)).toMatchObject({ gfx_texture_quality: 3, gfx_unit_quality: 2, gfx_unit_size: 3, gfx_unit_quality_extra: 1 })
    expect(parsePrefs(PREFS).unit_test).toBeUndefined()
  })

  it('changes only the line of a known setting and keeps the rest', () => {
    const out = setPrefs(PREFS, { gfx_unit_quality: 3, unknown_setting: 1, gfx_unit_size: 2.5 })
    expect(parsePrefs(out)).toMatchObject({ gfx_unit_quality: 3, gfx_unit_size: 3, gfx_unit_quality_extra: 1 })
    expect(out.replace('gfx_unit_quality 3;', 'gfx_unit_quality 2;')).toBe(PREFS)
  })

  it('checks the strictest need per setting against the game', () => {
    const tw3 = mod('tw3', { gameSettings: [{ key: 'gfx_unit_quality', min: 3, reason: 'models stretch', from: 'author' }] })
    const other = mod('other', { gameSettings: [{ key: 'gfx_unit_quality', min: 2, reason: 'x', from: 'players', hint: 't1' }, { key: 'gfx_unit_size', min: 2, reason: 'y', from: 'author' }] })
    const r = checkSettings([tw3, other, mod('plain')], parsePrefs(PREFS))
    expect(r.map((c) => [c.key, c.min, c.have, c.ok, c.by.map((b) => b.mod.id)])).toEqual([
      ['gfx_unit_quality', 3, 2, false, ['tw3', 'other']],
      ['gfx_unit_size', 2, 3, true, ['other']]
    ])
    // Without the file nothing counts as set.
    expect(checkSettings([tw3], null)[0]).toMatchObject({ have: undefined, ok: false })
  })

  it('names a need as the game does', () => {
    expect(needLabel('gfx_unit_quality', 3)).toBe('Ultra')
    expect(needLabel('gfx_unit_size', 2)).toBe('Large or better')
  })
})
