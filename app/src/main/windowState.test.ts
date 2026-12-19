import { describe, expect, it, vi } from 'vitest'
vi.mock('electron', () => ({ app: { getPath: () => '' }, screen: {} }))
import { FIRST, MIN, minSize, placeWindow } from './windowState'

const big = { x: 0, y: 0, width: 2560, height: 1392 }
const small = { x: 0, y: 0, width: 1536, height: 816 }

describe('placeWindow', () => {
  it('opens the first start big enough for the start page', () => {
    expect(placeWindow(null, [big], big)).toEqual({ width: FIRST.width, height: FIRST.height, maximized: false })
  })
  it('maximizes the first start on a screen too small for that', () => {
    expect(placeWindow(null, [small], small)).toMatchObject({ maximized: true, height: 816 })
  })
  it('opens where the window was last time', () => {
    const saved = { x: 300, y: 120, width: 1500, height: 1050, maximized: false }
    expect(placeWindow(saved, [big], big)).toEqual(saved)
    expect(placeWindow({ ...saved, maximized: true }, [big], big).maximized).toBe(true)
  })
  it('a place on a screen that is gone opens on the main screen, its size kept as far as it fits', () => {
    const r = placeWindow({ x: 3000, y: 100, width: 1700, height: 1000, maximized: false }, [small], small)
    expect(r.x).toBeUndefined()
    expect(r).toMatchObject({ width: 1536, height: 816 })
  })
  it('never asks for more room than the smallest screen has', () => {
    const laptop = { x: 0, y: 0, width: 1088, height: 566 }
    expect(minSize([big])).toEqual(MIN)
    expect(minSize([big, laptop])).toEqual({ width: 1088, height: 566 })
    expect(placeWindow(null, [laptop], laptop)).toEqual({ width: 1088, height: 566, maximized: true })
    const saved = { x: 0, y: 0, width: 1088, height: 566, maximized: false }
    expect(placeWindow(saved, [laptop], laptop)).toEqual(saved)
  })
  it('ignores a saved size below the minimum', () => {
    expect(placeWindow({ x: 0, y: 0, width: 200, height: 100, maximized: false }, [big], big).width).toBe(FIRST.width)
  })
})
