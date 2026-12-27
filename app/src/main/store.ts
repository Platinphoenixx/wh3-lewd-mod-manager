import { existsSync } from 'node:fs'
import { copyFile, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { app } from 'electron'
import type { Profile } from '@shared/profile'
import type { Settings } from '@shared/api'
import type { Contribution, UserRule } from '@shared/community'

/** What is done with a file one after the other: two saves at once must not lose each other's change. */
const turns = new Map<string, Promise<unknown>>()
function inTurn<T>(key: string, run: () => Promise<T>): Promise<T> {
  const next = (turns.get(key) ?? Promise.resolve()).then(run, run)
  turns.set(key, next.catch(() => {}))
  return next
}

/**
 * The first whole JSON value of a text that has more behind it. Up to 1.5.0 two saves at the same moment wrote into one file, which left
 * the one's text with the end of the other's behind it: nothing could be read or saved any more (issue 124).
 */
export function firstJson(text: string): unknown {
  let depth = 0
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) { if (c === '\\') i++; else if (c === '"') quoted = false; continue }
    if (c === '"') quoted = true
    else if (c === '[' || c === '{') depth++
    else if ((c === ']' || c === '}') && --depth === 0) try { return JSON.parse(text.slice(0, i + 1)) } catch { return undefined }
  }
  return undefined
}

/** Small JSON files in the app's user-data folder (per user, never inside the install). */
export async function readJson<T>(name: string, fallback: T): Promise<T> {
  const file = join(app.getPath('userData'), name)
  if (!existsSync(file)) return fallback
  // A file edited by hand in a Windows editor may start with a byte-order mark (trimStart removes it).
  const text = (await readFile(file, 'utf8')).trimStart()
  try {
    return JSON.parse(text) as T
  } catch {
    // Damaged: what can be read of it counts, and the file as it was stays next to it.
    await copyFile(file, `${file}.damaged`).catch(() => {})
    const value = firstJson(text)
    return value === undefined ? fallback : (value as T)
  }
}

let writes = 0
export const writeJson = (name: string, value: unknown): Promise<void> => {
  const file = join(app.getPath('userData'), name)
  const text = JSON.stringify(value, null, 2) // as it is now, not when its turn comes
  return inTurn(`write ${file}`, async () => {
    await mkdir(dirname(file), { recursive: true })
    // Write-then-rename so a crash never leaves a half-written file behind; each write has a file of its own.
    const tmp = `${file}.${process.pid}-${++writes}.tmp`
    try {
      await writeFile(tmp, text, 'utf8')
      await rename(tmp, file)
    } catch (e) {
      await rm(tmp, { force: true }).catch(() => {})
      throw e
    }
  })
}

/** Reads a file, changes what it holds and writes it, before anyone else does. */
export const changeJson = <T>(name: string, fallback: T, change: (now: T) => T): Promise<T> => inTurn(`change ${name}`, async () => {
  const next = change(await readJson(name, fallback))
  await writeJson(name, next)
  return next
})

export const listProfiles = () => readJson<Profile[]>('profiles.json', [])

export const saveProfile = (profile: Profile): Promise<Profile[]> =>
  changeJson<Profile[]>('profiles.json', [], (all) => [...all.filter((p) => p.id !== profile.id), { ...profile, updatedAt: new Date().toISOString() }])

/** Every playset changed in one step (a mod the catalog calls outdated, replaced in all of them). */
export const changeProfiles = (change: (p: Profile) => Profile): Promise<Profile[]> => changeJson<Profile[]>('profiles.json', [], (all) => all.map(change))
export const deleteProfile = (id: string): Promise<Profile[]> => changeJson<Profile[]>('profiles.json', [], (all) => all.filter((p) => p.id !== id))

export const getSettings = () => readJson<Settings>('settings.json', {})
export const saveSettings = (s: Settings) => writeJson('settings.json', s)

export const listRules = () => readJson<UserRule[]>('rules.json', [])
export const saveRules = (rules: UserRule[]) => writeJson('rules.json', rules)

export const listContributions = () => readJson<Contribution[]>('contributions.json', [])
export const addContribution = (c: Contribution): Promise<Contribution[]> => changeJson<Contribution[]>('contributions.json', [], (all) => [...all, c])
