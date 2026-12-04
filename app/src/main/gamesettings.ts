import { execFile } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { GameScan } from '@shared/api'
import { GAME_SETTINGS, parsePrefs, setPrefs } from '@shared/gamesettings'
import { gameAppData } from './proton'

/**
 * The game's preferences file (graphics settings and more): …/The Creative Assembly/Warhammer3/scripts/preferences.script.txt
 * in the player's AppData, on Linux inside the game's Proton prefix. WH3LMM_PREFS points the tests at another file.
 */
export function prefsFile(scan: GameScan | null, windowsAppData: string): string | null {
  if (process.env.WH3LMM_PREFS) return process.env.WH3LMM_PREFS
  const appData = gameAppData(scan, windowsAppData)
  return appData ? join(appData, 'The Creative Assembly', 'Warhammer3', 'scripts', 'preferences.script.txt') : null
}

export async function readGameSettings(file: string | null): Promise<{ values: Record<string, number> | null; error?: string }> {
  if (!file) return { values: null, error: 'The game’s settings were not found.' }
  try {
    return { values: parsePrefs(await readFile(file, 'utf8')) }
  } catch {
    return { values: null, error: 'The game’s settings file could not be read – start the game once, then check again.' }
  }
}

/** Whether Warhammer3.exe runs (it writes its settings back when it closes, so they are changed only while it is closed). */
export function gameRunning(): Promise<boolean> {
  if (process.env.WH3LMM_PREFS) return Promise.resolve(process.env.WH3LMM_GAME_RUNNING === '1')
  return new Promise((resolve) => {
    if (process.platform === 'win32') {
      execFile('tasklist', ['/FI', 'IMAGENAME eq Warhammer3.exe', '/NH'], { windowsHide: true }, (err, out) =>
        resolve(!err && /warhammer3\.exe/i.test(out)))
    } else {
      execFile('pgrep', ['-f', 'Warhammer3.exe'], (err) => resolve(!err))
    }
  })
}

/** Sets the given settings (known ones only, never lower than the player has them) in the game's file. */
export async function writeGameSettings(file: string | null, changes: Record<string, number>): Promise<{ ok: boolean; message: string }> {
  if (!file) return { ok: false, message: 'The game’s settings were not found.' }
  if (await gameRunning()) return { ok: false, message: 'Close the game first – it writes its own settings back when it closes.' }
  let text: string
  try {
    text = await readFile(file, 'utf8')
  } catch {
    return { ok: false, message: 'The game’s settings file could not be read – start the game once, then try again.' }
  }
  const have = parsePrefs(text)
  const wanted = Object.fromEntries(Object.entries(changes).filter(([k, v]) => GAME_SETTINGS[k] && Number.isInteger(v) && v > (have[k] ?? -1)))
  const missing = Object.keys(wanted).filter((k) => have[k] === undefined)
  if (missing.length) return { ok: false, message: 'The game’s settings file has no line for this setting yet – set it in the game once.' }
  if (!Object.keys(wanted).length) return { ok: true, message: 'Already set.' }
  await writeFile(file, setPrefs(text, wanted), 'utf8')
  return { ok: true, message: 'Set – the game uses it from its next start.' }
}
