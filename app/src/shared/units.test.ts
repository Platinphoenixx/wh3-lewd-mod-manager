import { describe, expect, it } from 'vitest'
import { missingUnits, whoHas, type PackUnits, type UnitPack } from './units'

const pack = (file: string, u: Partial<PackUnits> & { has?: string[]; names?: string[]; table?: string }, inData = false): UnitPack<string> => {
  const t = u.table ?? file
  return { pack: file, file, inData, units: { tables: { ...(u.has ? { [`db/main_units_tables/${t}`]: { has: u.has } } : {}), ...(u.names ? { [`db/units_to_exclusive_faction_permissions_tables/${t}`]: { names: u.names } } : {}) }, needs: u.needs, unread: u.unread } }
}
const GAME = ['spears', 'bows']

describe('units nobody has', () => {
  it('finds nothing when the game or a pack of the list has them, whatever the spelling', () => {
    expect(missingUnits([pack('a.pack', { names: ['Spears', 'axes'] }), pack('b.pack', { has: ['Axes'] })], GAME)).toEqual([])
  })
  it('names the pack, its units and the older packs it builds on', () => {
    const list = [pack('compat.pack', { names: ['axes', 'bows', 'axes', 'halberds'], needs: ['Merged.pack', 'assets.pack', 'steam.pack'] }), pack('merged.pack', { has: ['other'] }, true), pack('assets.pack', {}, true), pack('steam.pack', { has: ['x'] })]
    expect(missingUnits(list, GAME)).toEqual([{ pack: 'compat.pack', units: ['axes', 'halberds'], old: ['merged.pack'] }])
  })
  it('a table file of the same path replaces the lower one whole', () => {
    const top = pack('old.pack', { has: ['other'], table: 'merged' }), low = pack('new.pack', { has: ['axes'], table: 'merged' }), user = pack('user.pack', { names: ['axes'] })
    expect(missingUnits([top, low, user], GAME).map((g) => g.pack)).toEqual(['user.pack'])
    expect(missingUnits([low, top, user], GAME)).toEqual([])
  })
  it('counts what the game adds by itself from the data folder', () => {
    const list = [pack('compat.pack', { names: ['axes'], needs: ['first.pack'] })]
    const data = [pack('first.pack', { needs: ['second.pack'] }, true), pack('second.pack', { has: ['axes'] }, true)]
    expect(missingUnits(list, GAME, data)).toEqual([])
    expect(missingUnits(list, GAME, data.slice(0, 1))).toHaveLength(1)
  })
  it('says nothing when a table could not be read or the game has no units', () => {
    const user = pack('user.pack', { names: ['axes'] })
    expect(missingUnits([user, pack('new.pack', { unread: true })], GAME)).toEqual([])
    expect(missingUnits([user], [])).toEqual([])
  })
  it('finds the installed packs that have them', () => {
    const others = [pack('one.pack', { has: ['axes'] }), pack('both.pack', { has: ['Axes', 'halberds'] }), pack('none.pack', { has: ['x'] })]
    expect(whoHas(['axes', 'halberds'], others)).toEqual({ packs: ['both.pack'], left: [] })
    expect(whoHas(['axes', 'swords'], others)).toEqual({ packs: ['one.pack'], left: ['swords'] })
  })
})
