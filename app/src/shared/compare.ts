import type { Mod } from '@catalog/schema'

/**
 * Compare (a character's page, mocks/co5–co7): two lists of a character – the app's sizes, the community's setups, the player's own playsets – side by
 * side, each with what only it has. Players asked for it instead of going through 100 and more mods by hand (Discord, 2026-12-19).
 */

export interface CompareSide { only: string[]; n: number }
export interface Compared { a: CompareSide; b: CompareSide; both: number }

/** What only each list has; the keys of the lists' mods, each once. */
export function compareLists(a: string[], b: string[]): Compared {
  const A = new Set(a), B = new Set(b)
  return {
    a: { only: [...A].filter((k) => !B.has(k)), n: A.size },
    b: { only: [...B].filter((k) => !A.has(k)), n: B.size },
    both: [...A].filter((k) => B.has(k)).length
  }
}

const KIND_ORDER = ['campaign', 'progression', 'framework', 'units', 'submod', 'reskin']
/** The big things first: campaigns, progressions, frameworks, units, submods, reskins; general mods (camera, UI) at the end; then by name. */
export function compareOrder(mod: (key: string) => Mod | undefined, name: (key: string) => string) {
  const rank = (k: string) => {
    const m = mod(k)
    if (!m) return 30
    const i = KIND_ORDER.indexOf(m.kind)
    return (m.tags.includes('general') ? 20 : 0) + (i < 0 ? 9 : i)
  }
  return (x: string, y: string) => rank(x) - rank(y) || name(x).localeCompare(name(y))
}
