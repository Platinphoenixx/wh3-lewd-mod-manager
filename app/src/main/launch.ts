import { spawn } from 'node:child_process'
import { appendFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app } from 'electron'
import type { GameScan, InstalledPack } from '@shared/api'
import type { ModRule } from '@shared/modrules'
import { buildModList, MOD_LIST_FILE } from '@shared/launch'
import { wineDrivePath } from '@shared/proton'
import { WH3_APP_ID } from './game'
import { protonFor } from './proton'
import { startCoop, withCoop } from './coop'
import { withGuard } from './guard'
import { TEST_RULE, withRules } from './modrules'
import { withRepairs } from './repair'

export interface LaunchResult {
  ok: boolean
  message: string
  modListPath?: string
  /** How many packs it started with (not said when the message has more to say: Proton). */
  mods?: number
  /** The packs the app loaded a repair for (main/repair.ts). */
  repaired?: string[]
  /** The recipes it used for them (main/recipe.ts). */
  recipes?: string[]
  /** Rules that could not be applied; the game started without them. */
  rulesFailed?: { id: string; what: string; why: string }[]
}

/** One line per start in userData/launch.log (what was run, and on Linux with which Proton), for players' questions. */
async function logLaunch(text: string): Promise<void> {
  await appendFile(join(app.getPath('userData'), 'launch.log'), `${new Date().toISOString()} ${text}\n`, 'utf8').catch(() => {})
}

/**
 * Writes the mod list for `packPaths` (load order, highest priority first) into the game folder and
 * starts the game with it. Only packs found by the given scan are used. On Linux the game runs through Proton, started
 * the way Steam starts it (`protonPath`: the player's own choice of Proton, else Steam's). `guard`: the script in front of the
 * game's broken string.find (guard.ts) when the list needs it. `rules`: what is taken out of its packs (modrules.ts).
 * `instead`: packs loaded from another place or under another name (a recipe's test, recipeDesk.ts).
 * `coop`: the code of the co-op test it is started for (coop.ts): the story mods' scripts for two players on top, and the log.
 * `save`: a campaign save (its file name) the game loads right away, as its own launcher's Continue does.
 */
export async function launchGame(scan: GameScan, packPaths: string[], protonPath?: string, guard = true, onExit?: (ranMs: number, code: number | null) => void, rules: ModRule[] = [], instead?: Map<string, InstalledPack>, save?: string, coop?: string): Promise<LaunchResult> {
  if (!scan.gamePath) return { ok: false, message: 'The game folder was not found. Choose it in Settings.' }
  const byPath = new Map(scan.packs.map((p) => [p.path, p]))
  let packs = packPaths.map((p) => byPath.get(p)).filter((p) => !!p)
  const mods = packs.length
  const repairedPacks = packs.filter((p) => p.repaired).map((p) => p.path)
  const recipes = [...new Set(packs.flatMap((p) => (p.repaired && p.recipe ? [p.recipe.id] : [])))]
  try {
    packs = await withRepairs(packs, scan.gamePath) // mods from before 9.0 the player had repaired
  } catch (e) {
    return { ok: false, message: `A repair could not be written: ${(e as Error).message}` }
  }
  const repaired = packs.length - mods
  const before = packs.length
  const rulesFailed: NonNullable<LaunchResult['rulesFailed']> = []
  try {
    packs = await withRules(packs, rules, scan.gamePath, scan.dataPath, rules.some((r) => r.id === TEST_RULE) ? undefined : (failed, why) => failed.forEach((r) => rulesFailed.push({ id: r.id, what: r.what, why })))
  } catch (e) {
    return { ok: false, message: `A rule could not be applied: ${(e as Error).message}` }
  }
  const ruled = packs.length - before
  if (coop) {
    try {
      packs = await withCoop(packs, scan.gamePath)
      await startCoop(scan.gamePath, coop)
    } catch (e) {
      return { ok: false, message: `The co-op test could not be prepared: ${(e as Error).message}` }
    }
  }
  // Without the guard the list still starts as it always did, so a failure here is only noted.
  if (guard) packs = await withGuard(packs, scan.gamePath).catch(async (e) => { await logLaunch(`script guard: ${(e as Error).message}`); return packs })
  if (instead?.size) packs = packs.map((p) => instead.get(p.path) ?? p)
  const guarded = packs.length > mods + repaired + ruled + (coop ? 1 : 0)
  const linux = process.platform !== 'win32'
  const modListPath = join(scan.gamePath, MOD_LIST_FILE)
  try {
    // Under Proton the game sees the Linux folders as drive Z:.
    await writeFile(modListPath, buildModList(packs, linux ? wineDrivePath : undefined, save), 'utf8')
  } catch (e) {
    return { ok: false, message: `Could not write ${MOD_LIST_FILE} into the game folder: ${(e as Error).message}` }
  }
  // The semicolon is part of the game's argument syntax; pass it as one argv value, without a shell.
  // Without SteamAppId the game restarts itself through Steam, which asks about the "custom
  // parameter" and then opens the CA launcher with all mods off: the mod list is lost.
  const args = [`${MOD_LIST_FILE};`]
  let command = join(scan.gamePath, 'Warhammer3.exe')
  let commandArgs = args
  let env: NodeJS.ProcessEnv = { ...process.env, SteamAppId: WH3_APP_ID, SteamGameId: WH3_APP_ID }
  let via = ''
  if (linux) {
    const p = await protonFor(scan, args, protonPath)
    if (!p.launch) {
      await logLaunch(`not started: ${p.error}`)
      return { ok: false, message: p.error ?? 'Proton was not found.', modListPath }
    }
    command = p.launch.command
    commandArgs = p.launch.args
    env = { ...process.env, ...p.launch.env }
    // An AppImage's own library folders must not leak into the game's runtime.
    if (process.env.APPDIR && env.LD_LIBRARY_PATH?.includes(process.env.APPDIR)) delete env.LD_LIBRARY_PATH
    via = ` with ${p.proton}`
  }
  await logLaunch(`start${via}: ${JSON.stringify([command, ...commandArgs])} (${save ? `save "${save}", ` : ''}${mods} mods${repaired ? `, ${repaired} repaired` : ''}${rules.length ? `, rules ${rules.map((r) => { const f = rulesFailed.find((x) => x.id === r.id); return f ? `${r.id} left out (${f.why})` : r.id }).join(' ')}` : ''}${guarded ? ', script guard' : ''})`)
  const child = spawn(command, commandArgs, { cwd: scan.gamePath, detached: true, stdio: 'ignore', env })
  const started = await new Promise<string | null>((resolve) => {
    child.once('error', (e) => resolve(e.message))
    child.once('spawn', () => resolve(null))
  })
  if (started) {
    await logLaunch(`could not start: ${started}`)
    return { ok: false, message: `Could not start the game: ${started}`, modListPath }
  }
  // The app still hears when the game closes (to check the script log), but does not keep it alive.
  const t0 = Date.now()
  // Its exit code too: 0 when the player quit the game, anything else when it crashed or was killed.
  child.once('exit', (code) => {
    void logLaunch(`ended after ${Math.round((Date.now() - t0) / 1000)} s, exit code ${code}`)
    onExit?.(Date.now() - t0, code)
  })
  child.unref()
  return { ok: true, message: `Started with ${mods} mods${via}.`, modListPath, ...(via ? {} : { mods }), repaired: repairedPacks, recipes, ...(rulesFailed.length ? { rulesFailed } : {}) }
}
