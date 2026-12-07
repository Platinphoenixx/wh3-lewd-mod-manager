import type { GameSettingNeed, Mod } from '@catalog/schema'
import { say } from './text'

/**
 * Game settings a mod needs (Total Warmaidens III: Unit Detail on Ultra, or its reskinned models stretch). The game keeps
 * them in …/The Creative Assembly/Warhammer3/scripts/preferences.script.txt as lines like
 * `gfx_unit_quality 3; # gfx_unit_quality <int>, Set the quality of units. 0 - low, 3 - ultra #`.
 * Only the settings listed here can be asked for, checked and set: their names and levels as the game's options show them.
 */
export const GAME_SETTINGS: Record<string, { label: string; levels: string[] }> = {
  gfx_unit_quality: { label: 'Unit Detail', levels: ['Low', 'Medium', 'High', 'Ultra'] },
  gfx_unit_size: { label: 'Unit Size', levels: ['Small', 'Medium', 'Large', 'Ultra'] },
  gfx_texture_quality: { label: 'Texture Quality', levels: ['Low', 'Medium', 'High', 'Ultra'] }
}

/** A setting's name and a level, in the player's language. */
export const settingLabel = (key: string) => (GAME_SETTINGS[key] ? say(GAME_SETTINGS[key].label) : key)
export const levelLabel = (key: string, value: number | undefined) =>
  value === undefined ? say('unknown') : GAME_SETTINGS[key]?.levels[value] !== undefined ? say(GAME_SETTINGS[key].levels[value]) : String(value)
/** "Ultra", or "High or better" for a minimum below the top level. */
export const needLabel = (key: string, min: number) => {
  const levels = GAME_SETTINGS[key]?.levels ?? []
  return min >= levels.length - 1 ? levelLabel(key, min) : say('{level} or better', { level: levelLabel(key, min) })
}

/** The numeric settings of the game's preferences file. */
export function parsePrefs(text: string): Record<string, number> {
  const out: Record<string, number> = {}
  for (const m of text.matchAll(/^\s*([a-z0-9_]+)\s+(-?\d+)\s*;/gim)) out[m[1]] = Number(m[2])
  return out
}

/** The file with these settings changed: only their own lines, the rest (and the game's comments) stays as it is. */
export function setPrefs(text: string, changes: Record<string, number>): string {
  let out = text
  for (const [key, value] of Object.entries(changes)) {
    if (!GAME_SETTINGS[key] || !Number.isInteger(value)) continue
    out = out.replace(new RegExp(`^(\\s*${key}\\s+)-?\\d+(\\s*;)`, 'm'), `$1${value}$2`)
  }
  return out
}

export interface SettingCheck {
  key: string
  label: string
  min: number
  /** What the player's game has; undefined when the file could not be read. */
  have?: number
  ok: boolean
  /** The mods that need it, with their reasons. */
  by: { mod: Mod; need: GameSettingNeed }[]
}

/** What the mods of a list need from the game's settings, against what the game has (strictest need per setting). */
export function checkSettings(mods: Mod[], values: Record<string, number> | null): SettingCheck[] {
  const byKey = new Map<string, SettingCheck>()
  for (const mod of mods) {
    for (const need of mod.gameSettings ?? []) {
      if (!GAME_SETTINGS[need.key]) continue
      const c = byKey.get(need.key) ?? { key: need.key, label: settingLabel(need.key), min: need.min, ok: true, by: [] }
      c.min = Math.max(c.min, need.min)
      c.by.push({ mod, need })
      byKey.set(need.key, c)
    }
  }
  return [...byKey.values()].map((c) => {
    const have = values?.[c.key]
    return { ...c, have, ok: have !== undefined && have >= c.min }
  })
}
