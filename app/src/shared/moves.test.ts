import { describe, expect, it } from 'vitest'
import { applyMoves, freezeMoves, indexForPlace, movedKeys, moveTarget, type Moves, placesWithout } from './moves'

const list = (...keys: string[]) => keys.map((key) => ({ key }))
const keys = (l: { key: string }[]) => l.map((e) => e.key)

describe('moves in a load order', () => {
  it('puts a moved entry directly above its target, or at the bottom', () => {
    expect(keys(applyMoves(list('a', 'b', 'c', 'd'), { d: 'b' }))).toEqual(['a', 'd', 'b', 'c'])
    expect(keys(applyMoves(list('a', 'b', 'c', 'd'), { a: null }))).toEqual(['b', 'c', 'd', 'a'])
  })

  it('follows a chain of moves and skips keys no longer in the list', () => {
    expect(keys(applyMoves(list('a', 'b', 'c', 'd'), { d: 'c', c: 'a', x: 'b' }))).toEqual(['d', 'c', 'a', 'b'])
  })

  it('uses the next entry below a switched-off target', () => {
    expect(keys(applyMoves(list('a', 'c', 'd'), { d: 'b' }, ['a', 'b', 'c', 'd']))).toEqual(['a', 'd', 'c'])
  })

  it('names the entry a dropped row ends up above', () => {
    const order = ['a', 'b', 'c', 'd']
    expect(moveTarget(order, 'd', 1)).toBe('b')
    expect(moveTarget(order, 'a', 3)).toBe('d')
    expect(moveTarget(order, 'a', 4)).toBeNull()
  })

  it('finds the place for a typed number, counting only loaded mods', () => {
    const all = ['a', 'b', 'x', 'c', 'd', 'y'], loaded = ['a', 'b', 'c', 'd'] // x and y are switched off
    const at = (key: string, n: number) => {
      const to = indexForPlace(all, loaded, key, n)
      if (to === null) return null
      const target = moveTarget(all, key, to), list = all.filter((k) => k !== key)
      list.splice(target === null ? list.length : list.indexOf(target), 0, key)
      return list.filter((k) => loaded.includes(k)).join('')
    }
    expect([1, 2, 3, 4].map((n) => at('d', n))).toEqual(['dabc', 'adbc', 'abdc', null])
    expect([1, 2, 3, 4].map((n) => at('a', n))).toEqual([null, 'bacd', 'bcad', 'bcda'])
    expect([at('b', 0), at('b', -3), at('b', 99), at('b', NaN), at('x', 1)]).toEqual(['bacd', 'bacd', 'acdb', null, null])
  })

  it('counts only entries that stand somewhere else than recommended', () => {
    const rec = ['a', 'b', 'c', 'd']
    expect(movedKeys(['a', 'd', 'b', 'c'], rec, { d: 'b' })).toEqual(['d'])
    expect(movedKeys(rec, rec, { b: 'c' })).toEqual([])
  })

  it('keeps an earlier move in place when its neighbour moves away', () => {
    const rec = ['a', 'b', 'c', 'd']
    // d dragged above b, then b dragged to the bottom: d stays second
    let moved: Moves = { d: 'b' }
    const now = applyMoves(list(...rec), moved).map((e) => e.key)
    const next = now.filter((k) => k !== 'b').concat('b')
    moved = freezeMoves(next, ['d', 'b'])
    expect(keys(applyMoves(list(...rec), moved))).toEqual(['a', 'd', 'c', 'b'])
  })
})

describe('places next to a mod that leaves', () => {
  it('hold on to the next one below that stays', () => {
    const list = ['a', 'b', 'c', 'd']
    expect(placesWithout({ a: 'b', x: 'd', b: 'c', y: null, z: 'a' }, list, ['b', 'd'])).toEqual({ a: 'c', x: null, y: null, z: 'a' })
  })
})

describe('a place next to a mod that leaves', () => {
  it('never becomes the mod itself', () => {
    expect(placesWithout({ o: 'y' }, ['y', 'o', 'z'], ['y'])).toEqual({ o: 'z' })
  })
})
