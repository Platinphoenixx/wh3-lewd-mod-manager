// The window opens where and how big it was last time (userData/window.json; sizes are the content's). The first start opens it big enough for
// the start page to fit without a scrollbar, as far as the screen allows; a screen too small for that gets it maximized.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, screen, type BrowserWindow, type Rectangle } from 'electron'

export interface WindowState { x?: number; y?: number; width: number; height: number; maximized: boolean }
export const MIN = { width: 1100, height: 680 }
/** The smallest size the window may have: `MIN`, or the smallest screen when that has less room (1360 × 768 at 125 % leaves 1088 × 566): a window
 * bigger than the screen hides its lower edge with the menu. */
export const minSize = (areas: Rectangle[]): { width: number; height: number } => ({
  width: Math.min(MIN.width, ...areas.map((a) => a.width)), height: Math.min(MIN.height, ...areas.map((a) => a.height))
})
/** The size at which the start page needs no scrollbar (measured in every look, 2026-12-11). */
export const FIRST = { width: 1440, height: 1000 }

const file = () => join(app.getPath('userData'), 'window.json')

/** Where the window opens: the saved place if it is still on a screen, else a first-start size on the screen given. */
export function placeWindow(saved: WindowState | null, areas: Rectangle[], primary: Rectangle): WindowState {
  // A saved place counts while a good part of the title bar is on one of the screens (a screen may be gone since).
  const on = (s: WindowState) => s.x === undefined || s.y === undefined ? undefined : areas.find((a) =>
    s.x! < a.x + a.width - 100 && s.x! + s.width > a.x + 100 && s.y! >= a.y - 10 && s.y! < a.y + a.height - 100)
  const min = minSize([primary, ...areas])
  if (saved && saved.width >= min.width && saved.height >= min.height) {
    const area = on(saved)
    const width = Math.min(saved.width, (area ?? primary).width), height = Math.min(saved.height, (area ?? primary).height)
    return area ? { x: saved.x, y: saved.y, width, height, maximized: saved.maximized } : { width, height, maximized: saved.maximized }
  }
  if (primary.width < FIRST.width || primary.height < FIRST.height) {
    return { width: Math.min(FIRST.width, primary.width), height: Math.min(FIRST.height, primary.height), maximized: true }
  }
  return { width: FIRST.width, height: FIRST.height, maximized: false }
}

export function initialWindow(): WindowState {
  let saved: WindowState | null = null
  try {
    const s = JSON.parse(readFileSync(file(), 'utf8'))
    if (typeof s?.width === 'number' && typeof s?.height === 'number') saved = { x: s.x, y: s.y, width: s.width, height: s.height, maximized: !!s.maximized }
  } catch { /* first start */ }
  return placeWindow(saved, screen.getAllDisplays().map((d) => d.workArea), screen.getPrimaryDisplay().workArea)
}

/** Keeps the window's place: its normal size and position, and whether it was maximized, written when it closes. */
export function keepWindowState(win: BrowserWindow, placed: WindowState): void {
  win.on('close', () => {
    try {
      // The content's size, not the window's: a frameless window on a scaled screen reports a few pixels of invisible
      // frame, and restoring the outer size would grow it at every start.
      const outer = win.getNormalBounds(), now = win.getBounds(), content = win.getContentBounds()
      const b = { x: outer.x, y: outer.y, width: outer.width - (now.width - content.width), height: outer.height - (now.height - content.height) }
      // On a scaled screen the size comes back a pixel or two off (rounding): a size the player did not change stays as it was.
      if (Math.abs(b.width - placed.width) <= 3 && Math.abs(b.height - placed.height) <= 3) { b.width = placed.width; b.height = placed.height }
      writeFileSync(file(), JSON.stringify({ x: b.x, y: b.y, width: b.width, height: b.height, maximized: win.isMaximized() }))
    } catch { /* not worth stopping the close for */ }
  })
}
