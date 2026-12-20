import { describe, expect, it } from 'vitest'
import type { Catalog } from '@catalog/schema'
import { buildIndex } from './match'
import { catalogMod, goodShare, joined, kindOf, majorUpdate, plainText, stateIn, steamProblem, steamStopped, steamWords, validQuery, workshopKey, type WorkshopItem } from './workshop'

const mod = (id: string, steam: string) => ({ id, name: id, kind: 'reskin', authors: [], tags: [], packs: [], relations: [], sources: { steam: [{ id: steam }] }, curation: { confidence: 'high' } })
const catalog = { mods: [mod('a', '111111')], external: [{ id: 'ext-mct', name: 'MCT', steamId: '222222' }], presets: [] } as unknown as Catalog

describe('the query main lets through', () => {
  it('takes a plain one and trims it', () => {
    expect(validQuery({ text: ' alarielle ', order: 'match', page: 1 })).toEqual({ text: 'alarielle', order: 'match', page: 1 })
    expect(validQuery({ text: '', order: 'updated', kind: 'ui', page: 3 })).toEqual({ text: '', order: 'updated', kind: 'ui', page: 3 })
  })
  it('refuses anything else', () => {
    for (const q of [null, {}, { text: 1, order: 'match', page: 1 }, { text: 'x', order: 'toString', page: 1 }, { text: 'x', order: 'match', kind: 'nope', page: 1 }, { text: 'x', order: 'match', page: 0 }, { text: 'x', order: 'match', page: 1.5 }]) expect(validQuery(q)).toBeNull()
  })
})

describe('what an item is', () => {
  it('reads the kind from Steam’s tags', () => {
    expect(kindOf({ tags: ['mod', 'Graphical'] })).toBe('graphical')
    expect(kindOf({ tags: ['mod', 'compilation'] })).toBeUndefined()
  })
  it('names the last big update', () => {
    expect(majorUpdate([{ date: '2026-09-24', title: 'Total War: WARHAMMER III – Update 9.0' }, { date: '2026-03-01', title: 'Update 8.0' }])).toEqual({ date: '2026-09-24', name: '9.0' })
    expect(majorUpdate([{ date: '2026-09-24', title: 'Lords of the End Times' }]).name).toBe('2026-09-24')
    expect(majorUpdate([{ date: '2026-09-24', title: 'Lords of the End Times' }], '9.0.6').name).toBe('9.0')
    expect(majorUpdate(undefined)).toEqual({ date: '', name: '' })
  })
  it('rates only with enough ratings', () => {
    expect(goodShare({ up: 158, down: 30 })).toBe(84)
    expect(goodShare({ up: 3, down: 0 })).toBeUndefined()
  })
})

describe('next to the catalog', () => {
  const index = buildIndex(catalog)
  it('finds the catalog’s page, and none for a tool it only names', () => {
    expect(catalogMod(index, '111111')).toBe('a')
    expect(catalogMod(index, '222222')).toBeUndefined()
    expect(catalogMod(index, '333333')).toBeUndefined()
  })
  it('names the item as a playset would', () => {
    expect([workshopKey(index, '111111'), workshopKey(index, '222222'), workshopKey(index, '333333')]).toEqual(['mod:a', 'external:ext-mct', 'steamId:333333'])
  })
  it('knows whether a playset has it', () => {
    expect(stateIn({ extras: ['steamId:3'], removed: [] }, 'steamId:3')).toBe('in')
    expect(stateIn({ extras: ['steamId:3'], off: ['steamId:3'], removed: [] }, 'steamId:3')).toBe('off')
    expect(stateIn({ extras: [], removed: [] }, 'steamId:3')).toBe('new')
    expect(stateIn({ extras: [], removed: [] }, 'steamId:3', ['steamId:3'])).toBe('in')
    expect(stateIn({ extras: [], removed: ['steamId:3'] }, 'steamId:3', ['steamId:3'])).toBe('off')
  })
})

describe('Steam’s trouble', () => {
  it('says plainly that Steam is closed', () => {
    const m = steamProblem('Cannot create IPC pipe to Steam client process.  Steam is probably not running.')
    expect(m).toBe('Steam is not running. Start Steam, then try again.')
    expect(steamWords(m)).toBe(m)
  })
  it('keeps any other reason', () => {
    expect(steamProblem('ConnectToGlobalUser failed.')).toBe('Steam: ConnectToGlobalUser failed. Is Steam running and does this account own the game?')
    expect(steamProblem(undefined)).toMatch(/^Steam: no answer\. /)
    expect(steamWords(undefined)).toBeUndefined()
    expect(steamWords(steamStopped(5))).toBe('The Steam helper stopped unexpectedly (code 5).')
  })
})

describe('its text', () => {
  it('loses Steam’s markup', () => {
    expect(plainText('[h1]Hi[/h1]\r\n[img]https://x.y/z.png[/img][b]Bold[/b] [url=https://a.b]link[/url]\n[list]\n[*] one\n[*]two\n[/list]\n\n\n\n[previewyoutube=abc;full][/previewyoutube]End [LIG]'))
      .toBe('Hi\nBold link\n\n• one\n• two\n\nEnd [LIG]')
  })
  it('does not show an item twice', () => {
    const i = (id: string) => ({ id }) as WorkshopItem
    expect(joined([i('1'), i('2')], [i('2'), i('3')]).map((x) => x.id)).toEqual(['1', '2', '3'])
  })
})
