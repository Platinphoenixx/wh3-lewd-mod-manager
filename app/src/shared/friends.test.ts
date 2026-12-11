import { describe, expect, it } from 'vitest'
import type { InstalledPack } from './api'
import { compareCopies, friendList, friendStatus, importedMods, listChanges, normFriendCode, parseWorkshopState, type FriendEntry } from './friends'

const ws = (file: string, steamId: string, size = 10): InstalledPack => ({ file, source: 'workshop', steamId, path: `w/${steamId}/${file}`, size, mtime: 0 })
const data = (file: string, size = 10): InstalledPack => ({ file, source: 'data', path: `d/${file}`, size, mtime: 0 })

describe('Play with friends', () => {
  it('reads the installed Workshop versions from Steam\'s state file', () => {
    const acf = '"AppWorkshop"\r\n{\r\n\t"appid"\t\t"1142710"\r\n\t"WorkshopItemsInstalled"\r\n\t{\r\n\t\t"2789845079"\r\n\t\t{\r\n\t\t\t"size"\t\t"5"\r\n\t\t\t"timeupdated"\t\t"1794611909"\r\n\t\t\t"manifest"\t\t"5173487583817975048"\r\n\t\t}\r\n\t}\r\n\t"WorkshopItemDetails"\r\n\t{\r\n\t\t"2789845079"\r\n\t\t{\r\n\t\t\t"timeupdated"\t\t"1"\r\n\t\t\t"manifest"\t\t"1"\r\n\t\t}\r\n\t}\r\n}'
    expect(parseWorkshopState(acf)).toEqual({ '2789845079': { t: 1794611909, m: '5173487583817975048' } })
  })

  it('makes the host\'s list from the packs the game starts with', () => {
    const keys: Record<string, string> = { 'atb.pack': 'mod:atb', 'll.pack': 'mod:ll-mod', 'mine.pack': 'pack:mine.pack', 'odd.pack': 'steamId:123456' }
    const list = friendList([ws('atb.pack', '111111'), data('ll.pack', 50), data('mine.pack', 7), ws('odd.pack', '123456'), data('ATB.pack')], (p) => keys[p.file], { '111111': { t: 5, m: '9' } }, { 'd/ll.pack': 'f'.repeat(64) })
    expect(list).toEqual([
      { pack: 'atb.pack', size: 10, mod: 'atb', steamId: '111111', t: 5, m: '9' },
      { pack: 'll.pack', mod: 'll-mod', size: 50, h: 'f'.repeat(64) },
      { pack: 'mine.pack', size: 7, own: true },
      { pack: 'odd.pack', size: 10, steamId: '123456' }
    ])
    expect(importedMods(list)).toEqual([{ pack: 'atb.pack', steamId: '111111', key: 'mod:atb' }, { pack: 'll.pack', key: 'mod:ll-mod' }, { pack: 'mine.pack' }, { pack: 'odd.pack', steamId: '123456' }])
  })

  it('compares the friend\'s copies with the host\'s', () => {
    const list: FriendEntry[] = [
      { pack: 'same.pack', steamId: '100000', t: 5, m: 'a' },
      { pack: 'old.pack', steamId: '200000', t: 5, m: 'b' },
      { pack: 'new.pack', steamId: '300000', t: 5, m: 'c' },
      { pack: 'odd.pack', steamId: '400000', t: 5, m: 'd' },
      { pack: 'gone.pack', steamId: '500000', t: 5, m: 'e' },
      { pack: 'll.pack', size: 50 },
      { pack: 'll2.pack', size: 50 },
      { pack: 'mine.pack', size: 7, own: true }
    ]
    const packs = [ws('same.pack', '100000'), ws('old.pack', '200000'), ws('new.pack', '300000'), ws('odd.pack', '400000'), data('ll.pack', 50), data('LL2.pack', 49)]
    const v = { '100000': { t: 5, m: 'a' }, '200000': { t: 3, m: 'x' }, '300000': { t: 9, m: 'y' }, '400000': { t: 5, m: 'z' } }
    const checks = compareCopies(list, packs, v)
    expect(checks.map((c) => c.state)).toEqual(['ok', 'older', 'newer', 'differs', 'missing', 'ok', 'differs', 'missing'])
    // With hashes on both sides they decide: the same file whatever the size or version says, another file even at the same
    // Workshop version (changed or damaged on disk) – and of two copies with the name, the one with the host's hash counts.
    const H = (c: string) => c.repeat(64)
    const hashed = compareCopies(
      [{ pack: 'a.pack', steamId: '800000', t: 5, m: 'k', h: H('1') }, { pack: 'b.pack', steamId: '900000', t: 5, m: 'k', h: H('2') }, { pack: 'c.pack', size: 10, h: H('3') }, { pack: 'd.pack', size: 10, h: H('4') }],
      [ws('a.pack', '800000'), ws('b.pack', '900000'), data('c.pack', 10), data('d.pack', 10), ws('d.pack', '111111', 10)],
      { '800000': { t: 1, m: 'old' }, '900000': { t: 5, m: 'k' } },
      { 'w/800000/a.pack': H('1'), 'w/900000/b.pack': H('9'), 'd/c.pack': H('8'), 'w/111111/d.pack': H('4') })
    expect(hashed.map((c) => c.state)).toEqual(['ok', 'differs', 'differs', 'ok'])
    expect(hashed[3].have?.path).toBe('w/111111/d.pack')
    // A host's Workshop pack that the friend has from elsewhere (a LoversLab copy in data) is compared by its size.
    const elsewhere = compareCopies([{ pack: 'x.pack', steamId: '600000', size: 10 }, { pack: 'y.pack', steamId: '700000', size: 10 }], [data('x.pack', 10), data('y.pack', 11)], {})
    expect(elsewhere.map((c) => c.state)).toEqual(['ok', 'differs'])
    const s = friendStatus(checks, (e) => e.pack.replace('.pack', ''), 3)
    expect(s.ready).toBe(false)
    expect(s.missing).toBe(2)
    expect(s.differs).toEqual([
      { pack: 'old.pack', name: 'old', steamId: '200000', newer: 'host' },
      { pack: 'new.pack', name: 'new', steamId: '300000', newer: 'friend' },
      { pack: 'odd.pack', name: 'odd', steamId: '400000' },
      { pack: 'll2.pack', name: 'll2' }
    ])
  })

  it('counts a Workshop pack the friend has from elsewhere when its size matches', () => {
    const list: FriendEntry[] = [{ pack: 'x.pack', steamId: '100000', size: 10 }]
    expect(compareCopies(list, [data('x.pack', 10)], {})[0].state).toBe('ok')
    expect(compareCopies(list, [data('x.pack', 11)], {})[0].state).toBe('differs')
  })

  it('names what changed between two lists', () => {
    const e = (pack: string, m?: string): FriendEntry => ({ pack, ...(m ? { m } : {}) })
    const before = [e('a.pack'), e('b.pack', '1'), e('c.pack'), e('d.pack'), e('gone.pack')]
    const after = [e('new.pack'), e('c.pack'), e('a.pack'), e('b.pack', '2'), e('d.pack')]
    const changes = listChanges(before, after)
    expect(changes.map((c) => `${c.kind} ${c.entry.pack}${c.kind === 'moved' ? ` above ${c.above?.pack}` : ''}`).sort()).toEqual([
      'added new.pack', 'moved c.pack above a.pack', 'removed gone.pack', 'version b.pack'
    ])
    expect(listChanges(after, after)).toEqual([])
  })

  it('reads a code however it was typed', () => {
    expect(normFriendCode('k7pq m2xd')).toBe('K7PQ-M2XD')
    expect(normFriendCode(' K7PQ-M2XD ')).toBe('K7PQ-M2XD')
    expect(normFriendCode('K7PQ-M2X0')).toBeNull()
  })
})
