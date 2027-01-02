import { appendFileSync, existsSync, readdirSync } from 'node:fs'
import { readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { homedir, release as osRelease } from 'node:os'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, crashReporter, dialog, ipcMain, Menu, nativeImage, net, protocol, screen, shell } from 'electron'
import type { CoopAnswers } from '@shared/coop'
import type { FileHint } from '@shared/install'
import type { EventDraft } from '@shared/events'
import { DEFAULTS, type AuthorOp, type AuthorProfileEdit, type FlagDecision, type GameScan, type RelayBug, type RelayFeedback, type IdeaDecision, type RelayContribution, type OwnHint, type RelayFlag, type RelayReport, type RelayHint, type RelayResult, type ScriptReport, type Settings, type StatsNote, type StatsPing } from '@shared/api'
import { buildIndex, type CatalogIndex } from '@shared/match'
import { withLearned } from '@shared/learned'
import { withReplaced } from '@shared/replaced'
import { asOwnList } from '@shared/importlist'
import type { Catalog } from '@catalog/schema'
import { statsOn } from '@shared/stats'
import { dropPendingStats, forgetStats, noteStats, publicStats, sendDailyStats, statsLog } from './stats'
import { parseLuaLog } from '@shared/health'
import { parseBadModsReport, type DbStop } from '@shared/dbstop'
import { parseCaModdata, parseTwmods, parseUsedMods, parseWh3mm, wh3mmNames, withWorkshopIds, type ImportSource } from '@shared/importlist'
import type { Contribution, NewsSeen, SharedRecord, UserRule } from '@shared/community'
import type { Profile } from '@shared/profile'
import { runEnd } from '@shared/crash'
import { repairedNames, type LaunchSnapshot } from '@shared/report'
import type { SharedSetup } from '@shared/setups'
import { catalogCheckDue, loadCatalog } from './catalog'
import { initialWindow, keepWindowState, minSize } from './windowState'
import { scanSourceFolders } from './localfiles'
import type { LocalMatch, LocalScan } from '@shared/localfiles'
import { gameFolderOf, scanGame } from './game'
import { cachedPackIndex, packConflicts, packFacts, readPackFile } from './pack'
import { launchGame } from './launch'
import { coopLog, coopPlayed, coopResults, makeCoop, oneLog, sendCoop, takeCoopLog } from './coop'
import { eventPacks, moddingPicture, readEvents } from './modding'
import { comparePacks } from './compare'
import { campaignSaves, leaderPicture } from './saves'
import { isLocal, removeEvent, saveEvent, undoEvent } from './modedit'
import { gameAppData, protonFor } from './proton'
import { prefsFile, readGameSettings, writeGameSettings } from './gamesettings'
import { checkAppUpdate, installUpdateNow, startAutoUpdate } from './appUpdate'
import { lastCrash, osName } from '@shared/bugreport'
import { accept, addAuthorNames, answerIdea, clearToken, closeBug, decideFlag, inviteAuthor, listAuthorKeys, listReview, listSupporterCodes, makeSupporterCode, reject, revokeAuthor, setToken, status as maintainerStatus } from './maintainer'
import { redeemSupporter, supporterStatus } from './supporter'
import { authorClaim, authorClaimCheck, authorDecide, authorEdit, authorPlayset, authorProfile, authorStatus, authorWaiting, clearAuthorKey, setAuthorKey, storedAuthorKey } from './author'
import { contributionStatus } from './contribStatus'
import { saveTranslationDraft, translationDraft, translationFile, translationList } from './translations'
import { searchWorkshop, itemFolder, redownloadWorkshop, subscribeLeftovers, subscribeWorkshop, workshopDetails } from './steam'
import { markCopies, packHashes } from './packHash'
import { markOldPacks, repairFailed, setRepair } from './repair'
import { unitGaps } from './units'
import { recipeInfo } from './recipe'
import { recipeVoteId } from '@shared/recipes'
import { dropMyRule, myRules, ruleFiles, rulePreview, ruleTable, rulesById, saveMyRule, shareRule, testRule } from './ruleDesk'
import { checkRule, ruleStop } from './modrules'
import { ruleVoteId, type ModRule, type MyRule, type RuleTake } from '@shared/modrules'
import { draftRecipe, forgetMine, insideOf, myRecipes, saveRepaired, shareDraft, testDraft, type Picks, type RecipeWords } from './recipeDesk'
import { modifiedReport, modifiedSummary } from './modified'
import * as texts from './modtexts'
import { storedToken } from './maintainer'
import { modLang, type TextDraft, type Origin, type TextSuggestion } from '@shared/modtexts'
import {
  backupPacks, downloadFromLoversLab, downloadFromNexus, downloadQueueFromLoversLab, installFile, installFiles, setCatalogPacks, type InstalledRecord, type QueueJob
} from './installer'
import {
  addContribution, changeJson, changeProfiles, deleteProfile, getSettings, listContributions, listProfiles, listRules, readJson, saveProfile, saveRules, saveSettings, writeJson
} from './store'

// WH3LMM_USER_DATA puts profiles/settings into another folder (portable use, tests with throwaway data).
if (process.env.WH3LMM_USER_DATA) app.setPath('userData', process.env.WH3LMM_USER_DATA)

function createWindow(): void {
  const place = initialWindow()
  const min = minSize(screen.getAllDisplays().map((d) => d.workArea))
  const win = new BrowserWindow({
    ...(place.x !== undefined ? { x: place.x, y: place.y } : {}),
    width: place.width,
    height: place.height,
    useContentSize: true,
    minWidth: min.width,
    minHeight: min.height,
    show: false,
    title: 'WH3 Lewd Mod Manager',
    backgroundColor: '#0b0d10',
    // No system frame: the app draws its own title bar with its own buttons (renderer/src/TitleBar.tsx).
    frame: false,
    webPreferences: { preload: join(__dirname, '../preload/index.js'), sandbox: false }
  })
  if (place.maximized) win.maximize()
  // Windows adds a few pixels when it makes a frameless window on a scaled screen; set the size once more so a saved
  // size comes back exactly (else the window grows a little at every start).
  if (!place.maximized) {
    const c = win.getContentBounds()
    if (c.width !== place.width || c.height !== place.height) win.setContentSize(place.width, place.height)
  }
  win.once('ready-to-show', () => win.show())
  keepWindowState(win, place)
  const sendMax = () => win.webContents.send('win:max', win.isMaximized())
  win.on('maximize', sendMax)
  win.on('unmaximize', sendMax)
  // Links in mod descriptions open in the user's browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  // --tab=<name> opens a given tab first (handy for checking a view after a change).
  const tab = process.argv.find((a) => a.startsWith('--tab='))?.slice(6)
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL + (tab ? `#${tab}` : ''))
  else void win.loadFile(join(__dirname, '../renderer/index.html'), tab ? { hash: tab } : undefined)
}

// The installer gives downloaded packs their catalog names (Discord drops a leading "@" or "!") and keeps old optional
// copies from overwriting a fixed one; it asks the catalog the app uses.
let catalogNow: ReturnType<typeof loadCatalog> | null = null
const currentCatalog = async () => (catalogNow ??= loadCatalog((await getSettings()).catalogUrl || DEFAULTS.catalogUrl))
setCatalogPacks(async (id) => {
  const mods = (await currentCatalog()).mods
  return id ? mods.find((m) => m.id === id)?.packs ?? [] : mods.flatMap((m) => m.packs)
})
ipcMain.handle('catalog:get', async () => (catalogNow = loadCatalog((await getSettings()).catalogUrl || DEFAULTS.catalogUrl)))
// While the app stays open: a newer catalog when one was published since (null when it is not due or nothing changed).
ipcMain.handle('catalog:refresh', async (_e, generatedAt: string) => {
  const url = (await getSettings()).catalogUrl || DEFAULTS.catalogUrl
  if (!(await catalogCheckDue(url))) return null
  const next = loadCatalog(url)
  const c = await next
  if (c.generatedAt === generatedAt) return null
  catalogNow = next
  return c
})
ipcMain.handle('rules:list', () => listRules())
ipcMain.handle('rules:save', (_e, r: UserRule[]) => saveRules(r))
ipcMain.handle('contributions:list', () => listContributions())
ipcMain.handle('contributions:add', (_e, c: Contribution) => addContribution(c))
// Every scan knows which data packs this app installed and for which mod (installed.json).
let lastScan: GameScan | null = null
const currentScan = async () => {
  const scan = await scanGame((await getSettings()).gamePath, await readJson<InstalledRecord[]>('installed.json', []))
  await markCopies(scan.packs).catch(() => {}) // "x - Kopie.pack" next to x.pack: the hashes say whether it is the same file
  await currentCatalog().catch(() => {}) // it names the fixes players shared
  await markOldPacks(scan.packs, scan.dataPath, (await getSettings()).catalogUrl || DEFAULTS.catalogUrl).catch(() => {}) // mods the game stops on, and what repairs them
  return (lastScan = scan)
}
ipcMain.handle('install:file', async (e, modId?: string, fix?: string) => {
  const scan = await currentScan()
  if (!scan.dataPath) return { ok: false, message: 'The game folder was not found.', packs: [] }
  const pick = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender)!, {
    title: 'Choose a downloaded mod file',
    properties: ['openFile'],
    filters: [{ name: 'Mod files', extensions: ['pack', '7z', 'zip', 'rar'] }]
  })
  // The picked download is moved into the game, not copied: nothing is left behind in Downloads.
  return pick.canceled ? { ok: false, message: '', packs: [] } : installFile(pick.filePaths[0], scan.dataPath, modId, true, typeof fix === 'string' ? fix : undefined)
})
// Files the player already has (Settings → Files you already have): looked through once per session or on request.
let localScan: LocalScan | null = null
let localLook: Promise<LocalScan> | null = null
const sourceFolders = async () => (await getSettings()).sourceFolders ?? [app.getPath('downloads')]
ipcMain.handle('local:files', async (_e, force?: boolean) => {
  if (localScan && !force) return localScan
  // One look at a time: the settings page and the install step asking together share it (two looks writing the
  // cache at once could fail and leave the install step without anything found).
  if (!localLook) {
    localLook = sourceFolders()
      .then((folders) => scanSourceFolders(folders))
      .then((s) => (localScan = s))
      .finally(() => { localLook = null })
  }
  return localLook
})
ipcMain.handle('local:install', async (_e, items: LocalMatch[]) => {
  const scan = await currentScan()
  if (!scan.dataPath) return { ok: false, message: 'The game folder was not found.', packs: [] }
  // Only files the last look through the player's folders found: the renderer cannot point the installer elsewhere.
  const known = new Set((localScan?.files ?? []).map((f) => `${f.path}|${f.name}`.toLowerCase()))
  const move = (await getSettings()).sourceMove === true
  const byFile = new Map<string, LocalMatch[]>()
  for (const m of items) if (known.has(`${m.file.path}|${m.file.name}`.toLowerCase())) byFile.set(m.file.path, [...(byFile.get(m.file.path) ?? []), m])
  const results = []
  for (const [path, ms] of byFile) {
    const only = Object.fromEntries(ms.map((m) => [m.file.name.toLowerCase(), m.pack]))
    results.push(await installFile(path, scan.dataPath, ms[0].modId, move, undefined, only))
  }
  localScan = null // what was moved is gone, what was copied is in data now
  return { ok: results.some((r) => r.ok), message: results.map((r) => r.message).join(' · '), packs: results.flatMap((r) => r.packs) }
})
ipcMain.handle('install:loverslab', async (e, url: string, modId?: string, hints?: FileHint[]) => {
  const scan = await currentScan()
  if (!scan.dataPath) return { ok: false, message: 'The game folder was not found.', packs: [] }
  if (!/^https:\/\/www\.loverslab\.com\/files\/file\//.test(url)) return { ok: false, message: 'Not a LoversLab file page.', packs: [] }
  return downloadFromLoversLab(url, scan.dataPath, modId, BrowserWindow.fromWebContents(e.sender), hints ?? [])
})
ipcMain.handle('install:loverslabQueue', async (e, jobs: QueueJob[]) => {
  const scan = await currentScan()
  if (!scan.dataPath) return []
  const valid = jobs.filter((j) => /^https:\/\/www\.loverslab\.com\/files\/file\//.test(j.url))
  return downloadQueueFromLoversLab(valid, scan.dataPath, BrowserWindow.fromWebContents(e.sender), (p) => e.sender.send('install:queue', p))
})
ipcMain.handle('install:paths', async (_e, paths: string[]) => {
  const scan = await currentScan()
  if (!scan.dataPath) return { ok: false, message: 'The game folder was not found.', packs: [] }
  return installFiles(paths.filter((p) => typeof p === 'string'), scan.dataPath)
})
// Only Nexus Mods pages of this game open in the Nexus window.
ipcMain.handle('install:nexus', async (e, url: string, modId?: string, hints?: FileHint[]) => {
  const scan = await currentScan()
  if (!scan.dataPath) return { ok: false, message: 'The game folder was not found.', packs: [] }
  if (!/^https:\/\/www\.nexusmods\.com\/totalwarwarhammer3\/mods\/\d+/.test(url)) return { ok: false, message: 'Not a Nexus Mods page of this game.', packs: [] }
  return downloadFromNexus(url, scan.dataPath, modId, BrowserWindow.fromWebContents(e.sender), hints ?? [])
})
ipcMain.handle('install:backup', async (_e, paths: string[]) => {
  const scan = await currentScan()
  const dataPacks = new Set(scan.packs.filter((p) => p.source === 'data').map((p) => p.path))
  return scan.dataPath ? backupPacks(paths.filter((p) => dataPacks.has(p)), scan.dataPath) : { moved: [], folder: '' }
})
const scanned = async (paths: string[]) => (lastScan ?? (await currentScan())).packs.filter((p) => paths.includes(p.path))
ipcMain.handle('repair:set', async (_e, paths: string[], on: boolean, recipe?: string) => {
  const packs = (await scanned(paths)).filter((p) => p.old || p.recipe)
  const one = typeof recipe === 'string' ? recipe : undefined
  await setRepair(packs, on, one)
  await currentScan() // what asks next ("Repair and play": units:gaps) sees the mod as it will be loaded
  // "N players use it": once per install and fix, and only with the statistics on (like a shared setup's).
  if (on && statsOn(await getSettings())) for (const id of new Set(packs.flatMap((p) => one ?? p.recipe?.id ?? []))) if (recipeInfo(id)) void relay('/use', { setup: recipeVoteId(id), installId: await installId() })
})
ipcMain.handle('repair:failed', async (_e, paths: string[]) => { await repairFailed((await scanned(paths)).filter((p) => p.repaired)); await currentScan() })
// Asked by ▶ Play before each start; a pack that cannot be read never keeps the game from starting.
ipcMain.handle('units:gaps', async (_e, paths: string[], ruleIds: (string | ModRule)[] = []) => {
  const scan = lastScan ?? (await currentScan())
  const rules = await rulesById(ruleIds, (await currentCatalog().catch(() => null))?.rules ?? [])
  const byPath = new Map(scan.packs.map((p) => [p.path, p]))
  return scan.dataPath ? unitGaps(paths.flatMap((p) => byPath.get(p) ?? []), scan.packs, scan.dataPath, rules).catch(() => []) : []
})
// Modding (main/modding.ts, modedit.ts): the installed packs and those the modder picked in the dialog; only local ones are written.
const PICKED = 'modding-packs.json' // the last packs opened from a folder
const pickedPacks = async () => (await readJson<string[]>(PICKED, [])).filter((p) => existsSync(p))
const readable = async (path: string) => (await pickedPacks()).includes(path) || (lastScan ?? (await currentScan())).packs.some((p) => p.path === path)
ipcMain.handle('modding:packs', async () => eventPacks(lastScan ?? (await currentScan()), await pickedPacks()))
ipcMain.handle('modding:pick', async (e) => {
  const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender)!, { title: 'Open a pack', properties: ['openFile'], filters: [{ name: 'Packs', extensions: ['pack'] }] })
  if (r.canceled) return null
  const path = r.filePaths[0]
  if (!(lastScan ?? (await currentScan())).packs.some((p) => p.path === path)) await writeJson(PICKED, [path, ...(await pickedPacks()).filter((p) => p !== path)].slice(0, 12))
  return path
})
ipcMain.handle('modding:events', async (_e, path: string, also: string[]) => {
  if (!(await readable(path))) return { error: 'This pack is not installed any more.' }
  const scan = lastScan ?? (await currentScan())
  const known = new Set(scan.packs.map((p) => p.path))
  return readEvents(path, also.filter((p) => known.has(p)), scan).catch((err) => ({ error: String((err as Error).message ?? err) }))
})
ipcMain.handle('modding:stamp', async (_e, path: string) => ((await readable(path)) ? stat(path).then((s) => `${s.size}:${s.mtimeMs}`, () => null) : null))
const change = async (path: string, run: () => Promise<void>): Promise<{ error?: string }> => {
  if (!(await readable(path)) || !isLocal(path, lastScan ?? (await currentScan()))) return { error: 'Only packs on your PC can be changed, not Workshop mods.' }
  return run().then(() => ({}), (err) => ({ error: String((err as Error).message ?? err) }))
}
/** A picture as PNG, drawn anew: without the folder names and other notes a program left in the file. */
const toPng = async (file: string): Promise<Buffer> => {
  const img = nativeImage.createFromBuffer(await readFile(file))
  if (img.isEmpty()) throw new Error('This picture could not be read. PNG and JPEG work.')
  return img.toPNG()
}
ipcMain.handle('modding:compare', async (_e, a: string, b: string) => {
  if (!(await readable(a)) || !(await readable(b))) return { error: 'This pack is not installed any more.' }
  return comparePacks(a, b, lastScan ?? (await currentScan())).catch((err) => ({ error: String((err as Error).message ?? err) }))
})
ipcMain.handle('modding:save', async (_e, path: string, stamp: string, draft: EventDraft) => change(path, () => saveEvent(path, stamp, draft, toPng)))
ipcMain.handle('modding:remove', async (_e, path: string, stamp: string, kind: EventDraft['kind'], key: string) => change(path, () => removeEvent(path, stamp, kind, key)))
ipcMain.handle('modding:undo', async (_e, path: string) => change(path, () => undoEvent(path)))
ipcMain.handle('modding:picture', async (e) => {
  const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender)!, { title: 'Choose a picture', properties: ['openFile'], filters: [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg'] }] })
  if (r.canceled) return null
  const img = nativeImage.createFromBuffer(await readFile(r.filePaths[0]))
  if (img.isEmpty()) return { error: 'This picture could not be read. PNG and JPEG work.' }
  return { file: r.filePaths[0], preview: (img.getSize().width > 1200 ? img.resize({ width: 1200 }) : img).toDataURL() }
})
const shrink = (data: Buffer, width: number) => {
  const img = nativeImage.createFromBuffer(data)
  return img.isEmpty() || img.getSize().width <= width ? null : img.resize({ width, quality: 'good' }).toJPEG(82)
}
async function moddingImage(u: URL): Promise<Response> {
  const width = Math.min(Number(u.searchParams.get('w')) || 0, 2000)
  const r = await moddingPicture(decodeURIComponent(u.pathname.slice(1)), width, shrink).catch(() => null)
  return r ? new Response(new Uint8Array(r.data), { headers: { 'content-type': r.type } }) : new Response(null, { status: 404 })
}
ipcMain.handle('steam:subscribe', (e, ids: string[]) => subscribeWorkshop(ids.filter((x) => /^\d{6,12}$/.test(x)), e.sender))
// Play with friends: hashes of installed packs only (the last scan's), never of other files.
ipcMain.handle('packs:hash', async (_e, paths: string[]) => {
  const scan = lastScan ?? (await currentScan())
  const ok = new Set(scan.packs.map((p) => p.path))
  return packHashes(paths.filter((p) => ok.has(p)))
})
ipcMain.handle('steam:redownload', async (e, ids: string[]) => redownloadWorkshop(ids.filter((x) => /^\d{6,12}$/.test(x)), itemFolder((lastScan ?? (await currentScan())).packs), e.sender))
// Continue campaign (saves.ts): the game's saves, only read. WH3LMM_SAVES points the tests at another folder.
async function savesHere() {
  const scan = lastScan ?? (await currentScan())
  const appData = gameAppData(scan, app.getPath('appData'))
  return campaignSaves(process.env.WH3LMM_SAVES ?? (appData ? join(appData, 'The Creative Assembly', 'Warhammer3', 'save_games') : null), scan)
}
async function leaderImage(u: URL): Promise<Response> {
  const b = await leaderPicture(decodeURIComponent(u.pathname.slice(1)), lastScan ?? (await currentScan())).catch(() => null)
  return b ? new Response(new Uint8Array(b), { headers: { 'content-type': 'image/png' } }) : new Response(null, { status: 404 })
}
ipcMain.handle('saves:list', () => savesHere().catch(() => []))
// The snapshot of what was started is kept for problem reports; the renderer hears when the game closes.
ipcMain.handle('game:launch', async (e, paths: string[], snapshot?: LaunchSnapshot, ruleIds: (string | ModRule)[] = [], save?: string, coop?: string) => {
  if (save !== undefined && !(await savesHere()).some((s) => s.file === save)) return { ok: false, message: 'This save is not there any more.' }
  const startedAt = Date.now()
  const settings = await getSettings()
  const rules = await rulesById(ruleIds, (await currentCatalog().catch(() => null))?.rules ?? [])
  // Mods' texts in the player's language (Translation Hub): never keeps the game from starting.
  const scanNow0 = await currentScan()
  const byPath = new Map(scanNow0.packs.map((p) => [p.path, p]))
  const textLang = settings.modTexts === 'off' ? '' : settings.modTexts || settings.language || 'en'
  const cat = await currentCatalog().catch(() => null)
  const modTags = new Map((cat?.mods ?? []).map((m) => [`mod:${m.id}`, m.tags]))
  const textRuleList = await texts.textRules(textCtx, paths.flatMap((p) => byPath.get(p) ?? []), textLang, (mod) => { const tags = modTags.get(mod); return tags ? modLang(tags) : undefined }).catch(() => [])
  rules.push(...textRuleList)
  const r = await launchGame(scanNow0, paths, settings.protonPath, settings.scriptGuard !== false, (ranMs, code) => {
    void (coop ? currentScan().then((s) => takeCoopLog(s.gamePath)).catch(() => {}) : Promise.resolve()).then(() => dbStopSince(startedAt)).then(async (stop) => stop && ruleStop((await currentScan()).gamePath, stop)).then(async (dbStop) => {
      const end = runEnd(process.platform === 'win32' ? code : null, startedAt, await crashDumps()) // under Proton the code is the wrapper's
      if (!e.sender.isDestroyed()) e.sender.send('game:exited', { startedAt, ranMs, code, dbStop, end, ...(coop ? { coop } : {}) })
    })
  }, rules, undefined, save, coop)
  const used = rules.filter((x) => !r.rulesFailed?.some((f) => f.id === x.id))
  if (r.ok && used.length && statsOn(settings)) void countRules(used.map((x) => x.id))
  if (r.ok && snapshot) await writeJson('last-launch.json', { ...snapshot, at: startedAt, ...(used.length ? { rules: used.map((x) => ({ id: x.id, what: x.what, by: x.by })) } : {}), repaired: repairedNames(snapshot, r.repaired ?? []), recipes: (r.recipes ?? []).filter((id) => recipeInfo(id)) })
  return r
})
/** "N players use it": once per install and rule, and only with the statistics on. */
async function countRules(ids: string[]): Promise<void> {
  const told = new Set(await readJson<string[]>('rules-used.json', []))
  const shared = new Set(((await currentCatalog().catch(() => null))?.rules ?? []).map((r) => r.id))
  const fresh = ids.filter((id) => shared.has(id) && !told.has(id))
  if (!fresh.length) return
  for (const id of fresh) void relay('/use', { setup: ruleVoteId(id), installId: await installId() })
  await writeJson('rules-used.json', [...told, ...fresh])
}
// Translation Hub (main/modtexts.ts): the relay's list, the player's drafts and choices; texts of installed packs only.
const textCtx: texts.TextCtx = { relayBase: async () => ((await getSettings()).relayUrl || DEFAULTS.relayUrl).replace(/\/$/, ''), installId }
/** The maintainer's token goes only to the project's own relay (or one on this PC, for tests): it checks it with GitHub. */
const tokenForRelay = async (): Promise<string | null> => {
  const base = ((await getSettings()).relayUrl || DEFAULTS.relayUrl).replace(/\/$/, '')
  const ok = base === DEFAULTS.relayUrl.replace(/\/$/, '') || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(base)
  return ok ? storedToken().catch(() => null) : null
}
const installedPaths = async (paths: string[]) => { const scan = lastScan ?? (await currentScan()); return paths.flatMap((x) => scan.packs.find((p) => p.path === x) ?? []) }
ipcMain.handle('text:index', (_e, fresh?: boolean) => texts.textIndex(textCtx, !!fresh).catch(() => []))
ipcMain.handle('text:source', async (_e, paths: string[]) => texts.sourceOf(await installedPaths(paths)))
ipcMain.handle('text:counts', async (_e, mods: { key: string; paths: string[] }[]) => texts.textCounts(await Promise.all(mods.map(async (m) => ({ key: m.key, packs: await installedPaths(m.paths) })))).catch(() => ({})))
ipcMain.handle('text:drafts', () => texts.drafts())
ipcMain.handle('text:draft', (_e, mod: string, lang: string, to?: string) => texts.draftOf(mod, lang, to))
ipcMain.handle('text:save', (_e, d: TextDraft) => texts.saveDraft(d))
ipcMain.handle('text:drop', (_e, mod: string, lang: string, to?: string) => texts.dropDraft(mod, lang, to))
ipcMain.handle('text:lines', (_e, id: string) => texts.linesOf(textCtx, id).catch(() => null))
ipcMain.handle('text:suggest', (_e, mod: string, lang: string, to: string, by: string, fill: Origin | null) => texts.sendSuggestion(textCtx, mod, lang, to, by, fill))
ipcMain.handle('text:suggestions', async (_e, id: string, asMaintainer?: boolean) => texts.suggestionsFor(textCtx, id, asMaintainer ? await tokenForRelay() : null))
ipcMain.handle('text:decide', async (_e, s: TextSuggestion, take: boolean, own: { mod: string; lang: string } | null, asMaintainer?: boolean) => texts.decideSuggestion(textCtx, s, take, own, asMaintainer ? await tokenForRelay() : null))
ipcMain.handle('text:mySuggestions', () => texts.mySuggestions(textCtx))
ipcMain.handle('text:share', (_e, mod: string, lang: string, by: string, fill: Origin | null, total: number) => texts.shareDraft(textCtx, mod, lang, by, fill, total))
ipcMain.handle('text:withdraw', async (_e, id: string, asMaintainer?: boolean) => texts.withdrawText(textCtx, id, asMaintainer ? await tokenForRelay() : null))
ipcMain.handle('text:vote', (_e, id: string, verdict: string) => texts.voteText(textCtx, id, verdict))
ipcMain.handle('text:choices', () => texts.textChoices())
ipcMain.handle('text:choose', (_e, mod: string, lang: string, id: string | null) => texts.chooseText(mod, lang, id))
ipcMain.handle('text:myVotes', () => texts.myTextVotes())
ipcMain.handle('text:export', async (e, paths: string[], mod: string, lang: string) => {
  const d = await texts.draftOf(mod, lang)
  if (!d) return { ok: false, message: 'There is nothing to save yet.' }
  const pick = await dialog.showSaveDialog(BrowserWindow.fromWebContents(e.sender)!, { defaultPath: `${d.modName}_${lang}.pack`.replace(/[<>:"/\\|?*]/g, '_'), filters: [{ name: 'Packs', extensions: ['pack'] }] })
  if (pick.canceled || !pick.filePath) return { ok: false, message: '' }
  return texts.exportPack(await installedPaths(paths), d, pick.filePath).catch((x) => ({ ok: false, message: (x as Error).message }))
})
// Modding → Recipes → Rules (ruleDesk.ts): packs of the last scan only.
const scanNow = async () => lastScan ?? (await currentScan())
ipcMain.handle('rule:files', async (_e, paths: string[], pack: string) => ruleFiles(await scanNow(), paths, pack).catch(failed))
ipcMain.handle('rule:table', async (_e, pack: string, file: string) => ((await scanNow()).packs.some((p) => p.path === pack) ? ruleTable(await scanNow(), pack, file).catch(failed) : { error: 'This pack is not installed any more.' }))
ipcMain.handle('rule:preview', async (_e, paths: string[], pack: string, file: string, use?: string) => rulePreview(await scanNow(), paths, pack, file, use).catch(failed))
ipcMain.handle('rule:check', async (_e, paths: string[], take: RuleTake[]) => { const scan = await scanNow(); return checkRule(paths.flatMap((x) => scan.packs.find((p) => p.path === x) ?? []), take, scan.dataPath).catch(failed) })
ipcMain.handle('rule:test', async (_e, paths: string[], take: RuleTake[], withIt: boolean) => testRule(paths, take, withIt, await currentScan(), (await getSettings()).protonPath, dbStopSince))
ipcMain.handle('rule:mine', () => myRules())
ipcMain.handle('rule:save', (_e, r: MyRule) => saveMyRule(r))
ipcMain.handle('rule:drop', (_e, id: string) => dropMyRule(id))
ipcMain.handle('rule:share', async (_e, id: string) => {
  const key = await storedAuthorKey()
  return shareRule(id, async (path, body) => (await relayJson(path, body)) as never, { app: app.getVersion(), installId: await installId(), ...(key ? { key } : {}) })
    .catch((e) => ({ ok: false, message: `Could not reach the relay: ${(e as Error).message}` }))
})
ipcMain.handle('rule:withdraw', async (_e, id: string) => {
  const key = await storedAuthorKey()
  const mine = (await myRules()).find((r) => r.id === id)
  if (!mine?.shared) return { ok: true, message: '' }
  const r = await relay('/mod-rule/withdraw', { id: mine.shared, installId: await installId(), ...(key ? { key } : {}) })
  if (r.ok) { const { shared: _s, url: _u, ...rest } = mine; await saveMyRule(rest) }
  return r
})
// Modding → Recipes (recipeDesk.ts): packs of the last scan or picked by the modder, nothing else of the PC.
const failed = (e: unknown) => ({ error: String((e as Error).message ?? e) })
const gonePack = async (paths: (string | undefined)[]) => { for (const p of paths) if (p !== undefined && !(await readable(p))) return { error: 'This pack is not installed any more.' }; return null }
ipcMain.handle('recipe:make', async (_e, originals: string[], fixed: string, picks: Picks) =>
  (await gonePack([...originals, fixed, picks.base])) ?? draftRecipe(originals, fixed, lastScan ?? (await currentScan()), picks).catch(failed))
// The modder's changed copy against the original (modified.ts): what the list says about it, and every change.
ipcMain.handle('modified:summary', async (_e, originals: string[], copy: string, updated?: number) =>
  (await gonePack([...originals, copy])) ?? modifiedSummary(originals, copy, updated, lastScan ?? (await currentScan())).catch(failed))
ipcMain.handle('modified:report', async (_e, originals: string[], copy: string, updated?: number, base?: string) =>
  (await gonePack([...originals, copy, base])) ?? modifiedReport(originals, copy, updated, base, lastScan ?? (await currentScan())).catch(failed))
ipcMain.handle('recipe:test', async (_e, paths: string[]) => testDraft(paths, lastScan ?? (await currentScan()), (await getSettings()).protonPath, dbStopSince))
ipcMain.handle('recipe:share', async (_e, w: RecipeWords, asAuthor?: boolean) => {
  const key = asAuthor ? await storedAuthorKey() : null
  return shareDraft(w, async (path, body) => (await relayJson(path, body)) as never, { app: app.getVersion(), installId: await installId(), ...(key ? { key } : {}) })
    .catch((e) => ({ ok: false, message: `Could not reach the relay: ${(e as Error).message}` }))
})
ipcMain.handle('recipe:withdraw', async (_e, id: string) => {
  const key = await storedAuthorKey()
  const r = await relay('/recipe/withdraw', { id, installId: await installId(), ...(key ? { key } : {}) })
  if (r.ok) await forgetMine(id)
  return r
})
ipcMain.handle('recipe:mine', () => myRecipes())
ipcMain.handle('recipe:inside', async (_e, id: string) => insideOf(id, lastScan ?? (await currentScan()), (await getSettings()).catalogUrl || DEFAULTS.catalogUrl, async (x) => {
  const base = ((await getSettings()).relayUrl || DEFAULTS.relayUrl).replace(/\/$/, '')
  const res = await net.fetch(`${base}/recipe?id=${encodeURIComponent(x)}`)
  return res.ok ? ((await res.json()) as { recipe?: unknown }).recipe : null
}).catch(failed))
ipcMain.handle('recipe:save', async (e, id: string, name: string) => {
  const pick = await dialog.showSaveDialog(BrowserWindow.fromWebContents(e.sender)!, { defaultPath: name.replace(/[<>:"/\\|?*]/g, '_'), filters: [{ name: 'Packs', extensions: ['pack'] }] })
  if (pick.canceled || !pick.filePath) return null
  const scan = lastScan ?? (await currentScan())
  if (scan.packs.some((p) => p.path === pick.filePath)) return { error: 'Choose another name: this is an installed mod.' }
  return { path: pick.filePath, ...(await saveRepaired(id, scan, pick.filePath).catch(failed)) }
})
// The game's report when it stopped while loading its database – only one written since the app started it.
// WH3LMM_CRASH_DIR points the tests at another folder.
async function crashDir(): Promise<string | null> {
  // On Linux the game writes it inside its Proton prefix.
  const appData = gameAppData(lastScan ?? (await currentScan()), app.getPath('appData'))
  return process.env.WH3LMM_CRASH_DIR || (appData && join(appData, 'The Creative Assembly', 'Warhammer3', 'crash_report')) || null
}
/** When the game wrote its memory dumps (ms): one written since a start means that start crashed. */
async function crashDumps(): Promise<number[]> {
  const dir = await crashDir()
  const files = dir ? (await readdir(dir).catch(() => [])).filter((f) => /\.mdmp$/i.test(f)) : []
  return Promise.all(files.map((f) => stat(join(dir!, f)).then((s) => s.mtimeMs, () => 0)))
}
async function dbStopSince(since: number): Promise<DbStop | undefined> {
  const dir = await crashDir()
  if (!dir) return undefined
  const file = join(dir, 'bad_mods_report.txt')
  try {
    const st = await stat(file)
    if (st.mtimeMs < since) return undefined
    return parseBadModsReport(await readFile(file, 'utf8'), st.mtimeMs) ?? undefined
  } catch {
    return undefined
  }
}
ipcMain.handle('game:proton', async () => {
  if (process.platform === 'win32') return null
  const p = await protonFor(await currentScan(), [], (await getSettings()).protonPath)
  return { proton: p.proton, error: p.error }
})
ipcMain.handle('game:lastLaunch',() => readJson<LaunchSnapshot | null>('last-launch.json', null))
ipcMain.handle('app:version', () => app.getVersion())
ipcMain.handle('app:build', () => __BUILD_INFO__)
ipcMain.handle('app:home', () => homedir())
ipcMain.handle('app:update', async () => checkAppUpdate((await getSettings()).contribRepo || DEFAULTS.contribRepo))
// Automatic updates unless the player turned them off (Settings.autoUpdate): true when the app updates itself, so the
// renderer shows no download card.
ipcMain.handle('update:auto', async (e) => {
  if ((await getSettings()).autoUpdate === false) return false
  const win = BrowserWindow.fromWebContents(e.sender)
  return win ? startAutoUpdate(win) : false
})
ipcMain.handle('update:install', () => installUpdateNow())

// The relay gets only what the player saw in the dialog, plus a random id made once on this PC so the
// weekly update can count players instead of reports.
async function relay(path: string, body: object): Promise<RelayResult> {
  const base = ((await getSettings()).relayUrl || DEFAULTS.relayUrl).replace(/\/$/, '')
  if (!base) return { ok: false, message: 'Sending is not set up yet.' }
  try {
    const res = await net.fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const r = (await res.json().catch(() => ({}))) as Partial<RelayResult>
    return { ok: res.ok && !!r.ok, message: r.message ?? `The relay answered ${res.status}.`, url: r.url, ...(typeof r.id === 'string' ? { id: r.id } : {}) }
  } catch (e) {
    return { ok: false, message: `Could not reach the relay: ${(e as Error).message}` }
  }
}
// The same, with everything the relay answered (the supporter look reads `active`, `elsewhere`, `since`).
async function relayJson(path: string, body: object): Promise<{ ok: boolean; message: string; [k: string]: unknown }> {
  const base = ((await getSettings()).relayUrl || DEFAULTS.relayUrl).replace(/\/$/, '')
  if (!base) return { ok: false, message: 'Sending is not set up yet.' }
  const res = await net.fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const r = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string }
  return { ...r, ok: res.ok && !!r.ok, message: r.message ?? `The relay answered ${res.status}.` }
}
async function installId(): Promise<string> {
  const saved = await readJson<{ id?: string }>('install-id.json', {})
  // Several may ask at the first start: all get the same one.
  return saved.id ?? (await changeJson<{ id?: string }>('install-id.json', {}, (now) => (now.id ? now : { id: crypto.randomUUID() }))).id!
}
ipcMain.handle('relay:report', async (_e, r: RelayReport) => relay('/report', { ...r, installId: await installId() }))
ipcMain.handle('relay:bug', (_e, b: RelayBug) => relay('/bug', b))
ipcMain.handle('relay:feedback', (_e, f: RelayFeedback) => relay('/feedback', { ...f, app: app.getVersion() }))
ipcMain.handle('bug:info', async () => ({
  app: app.getVersion(),
  kind: !app.isPackaged ? 'from source' : process.env.PORTABLE_EXECUTABLE_DIR ? 'portable' : process.env.APPIMAGE ? 'AppImage' : 'installed',
  os: osName(process.platform, osRelease()),
  crash: lastCrash(await readFile(join(app.getPath('userData'), 'queue.log'), 'utf8').catch(() => ''))
}))
ipcMain.handle('relay:contribution', (_e, c: RelayContribution) => relay('/contribution', c))
ipcMain.handle('relay:setup', async (_e, s: SharedSetup, opts?: { asAuthor?: boolean }) => {
  const key = opts?.asAuthor ? await storedAuthorKey() : null
  return relay('/setup', { ...s, app: app.getVersion(), installId: await installId(), ...(key ? { key } : {}) })
})
// Maintainer access (maintainer.ts): the catalog repository from the settings, as for contributions.
const repo = async () => (await getSettings()).contribRepo || DEFAULTS.contribRepo
ipcMain.handle('maint:status', async () => maintainerStatus(await repo()))
ipcMain.handle('maint:setToken', async (_e, t: string) => setToken(await repo(), t))
ipcMain.handle('maint:clear', () => clearToken())
ipcMain.handle('maint:list', async () => listReview(await repo()))
ipcMain.handle('maint:accept', async (_e, n: number) => accept(await repo(), n))
ipcMain.handle('maint:reject', async (_e, n: number, reason: string) => reject(await repo(), n, reason))
ipcMain.handle('maint:idea', async (_e, n: number, decision: IdeaDecision, words?: string) => answerIdea(await repo(), n, decision, words))
ipcMain.handle('maint:bug', async (_e, n: number, fixed: boolean, words?: string) => closeBug(await repo(), n, fixed, words))
ipcMain.handle('maint:flag', async (_e, n: number, decision: FlagDecision, answer?: string) => decideFlag(await repo(), n, decision, answer))
ipcMain.handle('maint:inviteAuthor', async (_e, names: string[]) => inviteAuthor(await repo(), names))
ipcMain.handle('maint:supporterCode', async () => makeSupporterCode(await repo()))
ipcMain.handle('maint:supporterCodes', async () => listSupporterCodes(await repo()))
// The supporter look (supporter.ts): one app at a time, checked now and then; offline it stays as it was.
ipcMain.handle('supporter:status', async () => supporterStatus(relayJson, await installId()))
ipcMain.handle('supporter:redeem', async (_e, code: string, takeOver?: boolean) => {
  try { return await redeemSupporter(relayJson, await installId(), code, takeOver) } catch (e) { return { ok: false, message: `Could not reach the relay: ${(e as Error).message}` } }
})
ipcMain.handle('maint:authorKeys', async () => listAuthorKeys(await repo()))
ipcMain.handle('maint:revokeAuthor', async (_e, n: number) => revokeAuthor(await repo(), n))
ipcMain.handle('maint:addAuthorNames', async (_e, n: number, names: string[]) => addAuthorNames(await repo(), n, names))
// Mod authors (author.ts): their key, a claim, and what they change.
ipcMain.handle('author:status', () => authorStatus())
ipcMain.handle('author:setKey', (_e, k: string) => setAuthorKey(k))
ipcMain.handle('author:clear', () => clearAuthorKey())
ipcMain.handle('author:claim', (_e, names: string[]) => authorClaim(names))
ipcMain.handle('author:claimCheck', () => authorClaimCheck())
ipcMain.handle('author:edit', (_e, mod: string, ops: AuthorOp[], note?: string) => authorEdit(mod, ops, note))
ipcMain.handle('author:profile', (_e, profile: AuthorProfileEdit) => authorProfile(profile))
ipcMain.handle('author:playset', (_e, preset: string, ops: object[], note?: string) => authorPlayset(preset, ops, note))
ipcMain.handle('author:waiting', () => authorWaiting())
ipcMain.handle('author:decide', (_e, issue: number, action: string, answer?: string) => authorDecide(issue, action, answer))
ipcMain.handle('relay:vote', async (_e, v: { setup: string; worked: boolean; reason?: string }) => relay('/vote', { ...v, installId: await installId() }))
// ♥ Recommend a mod (one per install and mod; on: false takes it back).
ipcMain.handle('relay:modVote', async (_e, v: { mod: string; on: boolean }) => relay('/mod/vote', { ...v, installId: await installId() }))
// The player's own shared setups (edit their words, count a profile made from one) and what became of their contributions.
// A mod author's key lets them change the words of a setup they shared as theirs from another PC too.
ipcMain.handle('relay:setupEdit', async (_e, s: { id: string; name: string; shownAs?: string; far?: string; notes?: string }) => {
  const key = await storedAuthorKey()
  return relay('/setup/edit', { ...s, installId: await installId(), ...(key ? { key } : {}) })
})
// Counting a setup's players is part of the statistics: not sent when the player turned them off.
// Play with friends: a playset shared by a code only (relay/friends.js); sent with the install id, nothing else of the player.
const FRIEND_ACTIONS = ['create', 'update', 'renew', 'stop', 'get', 'status', 'leave']
ipcMain.handle('friends:call', async (_e, action: string, body: object) => {
  if (!FRIEND_ACTIONS.includes(action)) return { ok: false, message: 'Unknown action.' }
  try {
    return await relayJson(`/friends/${action}`, { ...body, app: app.getVersion(), coop: true, installId: await installId() })
  } catch (e) {
    return { ok: false, message: `Could not reach the relay: ${(e as Error).message}` }
  }
})
// Co-op test (coop.ts): the pack for a list, what was written down, sending it, and both PCs' results for the one who made the code.
ipcMain.handle('coop:prepare', async (_e, paths: string[]) => {
  const scan = await scanNow()
  const m = await makeCoop(paths.flatMap((x) => scan.packs.find((p) => p.path === x) ?? [])).catch(failed)
  return m === null ? { error: 'This playset has none of the story mods the co-op test is for.' } : 'error' in m ? m : { sha: m.sha, scripts: m.scripts, places: m.places }
})
ipcMain.handle('coop:played', async (_e, code: string) => { await takeCoopLog((await scanNow()).gamePath).catch(() => {}); return coopPlayed(code) })
ipcMain.handle('coop:send', async (_e, code: string, answers: CoopAnswers) =>
  sendCoop(relayJson, code, answers, { app: app.getVersion(), game: (await scanNow()).gameVersion, installId: await installId() })
    .catch((e) => ({ ok: false, message: `Could not reach the relay: ${(e as Error).message}` })))
ipcMain.handle('coop:raw', (_e, code: string) => coopLog(code))
ipcMain.handle('coop:saveLog', async (_e, id: number, code: string, run: string) => {
  const text = await oneLog(relayJson, code, await installId(), id).catch(() => null)
  if (text === null) return
  const r = await dialog.showSaveDialog({ defaultPath: `coop-${run}-${id}.log` })
  if (r.filePath) await writeFile(r.filePath, text, 'latin1')
})
ipcMain.handle('coop:results', async (_e, code: string) => coopResults(relayJson, code, await installId()).catch((e) => ({ ok: false, message: `Could not reach the relay: ${(e as Error).message}`, pairs: [] })))
ipcMain.handle('relay:use', async (_e, setup: string) => (statsOn(await getSettings()) ? relay('/use', { setup, installId: await installId() }) : { ok: true, message: '' }))
ipcMain.handle('stats:note', (_e, n: StatsNote) => noteStats(n))
ipcMain.handle('stats:daily', async (_e, i: Pick<StatsPing, 'game' | 'lang' | 'gaps'>) => sendDailyStats(await installId(), i))
ipcMain.handle('stats:log', () => statsLog())
ipcMain.handle('stats:forget', async () => forgetStats(await installId()))
ipcMain.handle('stats:drop', () => dropPendingStats())
ipcMain.handle('stats:public', () => publicStats())
ipcMain.handle('shared:list', () => readJson<SharedRecord[]>('shared-setups.json', []))
ipcMain.handle('shared:save', (_e, list: SharedRecord[]) => writeJson('shared-setups.json', list))
ipcMain.handle('contrib:status', (_e, urls: string[]) => contributionStatus(urls))
ipcMain.handle('news:seen', () => readJson<NewsSeen>('news-seen.json', { setups: {}, contributions: {}, flags: {} }))
ipcMain.handle('news:save', (_e, seen: NewsSeen) => writeJson('news-seen.json', seen))
// The game's own settings (graphics) that mods of a profile need: read, and set only while the game is closed.
ipcMain.handle('game:settings', async () => readGameSettings(prefsFile(lastScan ?? (await currentScan()), app.getPath('appData'))))
ipcMain.handle('game:setSettings', async (_e, changes: Record<string, number>) =>
  writeGameSettings(prefsFile(lastScan ?? (await currentScan()), app.getPath('appData')), changes))
// Players' hints on a catalog mod (relay /hint): sending, "helpful" votes and reports, and editing or deleting one's own.
ipcMain.handle('relay:hint', async (_e, t: RelayHint) => relay('/hint', { ...t, app: app.getVersion(), installId: await installId() }))
ipcMain.handle('relay:hintVote', async (_e, v: { hint: string; vote: 'up' | 'down' | 'report' | 'none' }) => relay('/hint/vote', { ...v, installId: await installId() }))
ipcMain.handle('relay:hintEdit', async (_e, t: { id: string; text?: string; remove?: boolean }) => relay('/hint/edit', { ...t, installId: await installId() }))
ipcMain.handle('hints:list', () => readJson<OwnHint[]>('my-hints.json', []))
ipcMain.handle('hints:save', (_e, list: OwnHint[]) => writeJson('my-hints.json', list))
ipcMain.handle('relay:flag', async (_e, f: RelayFlag) => relay('/flag', { ...f, app: app.getVersion(), installId: await installId() }))
ipcMain.handle('dialog:saveText', async (e, name: string, text: string) => {
  const pick = await dialog.showSaveDialog(BrowserWindow.fromWebContents(e.sender)!, {
    defaultPath: name.replace(/[<>:"/\\|?*]/g, '_'), filters: [{ name: 'Markdown', extensions: ['md'] }, { name: 'Text', extensions: ['txt'] }]
  })
  if (pick.canceled || !pick.filePath) return null
  await writeFile(pick.filePath, text, 'utf8')
  return pick.filePath
})
// Only paths the last game scan found may be opened (the renderer never names arbitrary files).
ipcMain.handle('packs:conflicts', async (_e, paths: string[]) => {
  const known = new Set((await currentScan()).packs.map((p) => p.path))
  return packConflicts(paths.filter((p) => known.has(p)))
})
ipcMain.handle('packs:facts', async (_e, paths: string[]) => {
  const known = new Set((await currentScan()).packs.map((p) => p.path))
  return packFacts(paths.filter((p) => known.has(p)))
})
ipcMain.handle('steam:search', (_e, q: unknown) => searchWorkshop(q))
ipcMain.handle('steam:details', (_e, ids: string[]) => workshopDetails(ids.filter((x) => /^\d{6,12}$/.test(x))))
ipcMain.handle('game:scan', () => currentScan())
// Mod lists of other launchers on this PC; read only, never changed.
ipcMain.handle('import:sources', async () => {
  const out: ImportSource[] = []
  // The CA launcher is a Windows program (on Linux it ran inside the game's Proton prefix); the WH3 Mod Manager may be native.
  const scan = await currentScan()
  const caData = gameAppData(scan, app.getPath('appData'))
  const ca = caData ? join(caData, 'The Creative Assembly', 'Launcher', '20190104-moddata.dat') : ''
  try {
    const mods = parseCaModdata(await readFile(ca, 'utf8'))
    if (mods.length) out.push({ id: 'ca:current', label: 'CA launcher – current mod list', mods })
  } catch { /* no CA launcher data */ }
  try {
    const config = await readFile(join(app.getPath('appData'), 'wh3mm', 'config.json'), 'utf8')
    const [current, ...presets] = parseWh3mm(config)
    // The file of its last start stands next to the current list: the newer of the two it can write.
    const used = (await Promise.all((scan.gamePath ? ['used_mods.txt', 'my_mods.txt'] : []).map(async (f) => {
      const path = join(scan.gamePath!, f)
      try { return { at: (await stat(path)).mtimeMs, text: await readFile(path, 'utf8') } } catch { return null }
    }))).filter((x) => x !== null).sort((a, b) => b.at - a.at)[0]
    const last = used && parseUsedMods(used.text, wh3mmNames(config))
    out.push(...(current ? [current] : []), ...(last ? [last] : []), ...presets)
  } catch { /* no WH3 Mod Manager */ }
  return withWorkshopIds(out, scan.packs)
})
ipcMain.handle('import:twmods', async (e) => {
  const pick = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender)!, {
    title: 'Choose a mod profile exported by the CA launcher', properties: ['openFile'], filters: [{ name: 'Mod profile', extensions: ['twmods'] }]
  })
  if (pick.canceled) return null
  const file = pick.filePaths[0]
  return { id: `twmods:${file}`, label: basename(file), mods: parseTwmods(await readFile(file, 'utf8')) }
})
ipcMain.handle('game:scriptReport', async (): Promise<ScriptReport> => {
  const scan = await currentScan()
  const file = scan.gamePath ? join(scan.gamePath, 'lua_mod_log.txt') : ''
  if (!file || !existsSync(file)) return { written: null, loaded: 0, failed: [] }
  const log = parseLuaLog(await readFile(file, 'utf8'))
  // Which installed packs contain the failing scripts (vanilla scripts have none).
  const owners = new Map<string, string[]>()
  if (log.failed.some((f) => f.script)) {
    for (const p of scan.packs) {
      try {
        for (const f of (await cachedPackIndex(p.path)).files) if (f.path.endsWith('.lua')) owners.set(f.path, [...(owners.get(f.path) ?? []), p.path])
      } catch { /* unreadable pack */ }
    }
  }
  return {
    written: (await stat(file)).mtimeMs,
    loaded: log.loaded.length,
    failed: log.failed.map((f) => ({ ...f, packs: f.script ? owners.get(f.script) ?? [] : [] }))
  }
})
// The app's own title bar: minimize, maximize or restore, close (of the window that asks).
ipcMain.handle('win:minimize', (e) => BrowserWindow.fromWebContents(e.sender)?.minimize())
ipcMain.handle('win:toggleMax', (e) => {
  const w = BrowserWindow.fromWebContents(e.sender)
  if (w) (w.isMaximized() ? w.unmaximize() : w.maximize())
})
ipcMain.handle('win:close', (e) => BrowserWindow.fromWebContents(e.sender)?.close())
ipcMain.handle('win:isMax', (e) => !!BrowserWindow.fromWebContents(e.sender)?.isMaximized())
ipcMain.handle('shell:openExternal', (_e, url: string) => {
  if (/^https?:\/\//.test(url)) return shell.openExternal(url)
})
// Playsets are read with the names of today's catalog: a mod it has learned since stands for the player's own one (shared/learned.ts).
let learned: { of: Catalog; index: CatalogIndex } | null = null
const asKnown = async (profiles: Profile[]): Promise<Profile[]> => {
  const catalog = await currentCatalog().catch(() => null)
  if (!catalog) return profiles
  if (learned?.of !== catalog) learned = { of: catalog, index: buildIndex(catalog) }
  const known = profiles.map((p) => withLearned(learned!.index, asOwnList(catalog, p), lastScan?.packs))
  // What is not on the PC is only certain once the game's folders were read.
  const packs = lastScan?.gamePath && !lastScan.errors.length ? lastScan.packs : null
  return packs ? known.map((p) => withReplaced(catalog, learned!.index, p, packs)) : known
}
ipcMain.handle('profiles:list', async () => {
  const stored = await listProfiles()
  const read = await asKnown(stored)
  // A mod replaced in a playset is written down at once, so it stays that way whatever is read or installed later.
  const count = (l: Profile[]) => l.reduce((n, p) => n + (p.replaced?.length ?? 0), 0)
  if (count(read) === count(stored)) return read
  const now = new Map(read.map((p) => [p.id, p]))
  const was = new Map(stored.map((p) => [p.id, p.updatedAt]))
  return asKnown(await changeProfiles((p) => (now.has(p.id) && was.get(p.id) === p.updatedAt ? now.get(p.id)! : p)))
})
ipcMain.handle('profiles:save', async (_e, p: Profile) => asKnown(await saveProfile(p)))
ipcMain.handle('profiles:delete', async (_e, id: string) => asKnown(await deleteProfile(id)))
ipcMain.handle('settings:get', () => getSettings())
ipcMain.handle('settings:save', (_e, s: Settings) => saveSettings(s))
ipcMain.handle('i18n:list', async () => translationList((await getSettings()).catalogUrl))
ipcMain.handle('i18n:get', async (_e, language: string, fresh?: boolean) => translationFile(language, (await getSettings()).catalogUrl, fresh))
ipcMain.handle('i18n:draft', (_e, language: string) => translationDraft(language))
ipcMain.handle('i18n:saveDraft', (_e, language: string, strings: Record<string, string>) => saveTranslationDraft(language, strings))
ipcMain.handle('relay:getTranslation', async (_e, id: string) => {
  if (!/^[a-f0-9]{12}$/.test(id)) return null
  const base = ((await getSettings()).relayUrl || DEFAULTS.relayUrl).replace(/\/$/, '')
  try {
    const r = (await (await net.fetch(`${base}/translation?id=${id}`)).json()) as { ok?: boolean; translation?: { language: string; name: string; strings: Record<string, string> } }
    return r.ok && r.translation ? { language: r.translation.language, name: r.translation.name, strings: r.translation.strings } : null
  } catch {
    return null
  }
})
ipcMain.handle('relay:translation', async (_e, t: { language: string; name: string; strings: Record<string, string>; credit?: string; origin?: 1 | 2 | 3 }) =>
  relay('/translation', { ...t, app: app.getVersion(), installId: await installId() }))
ipcMain.handle('relay:translationCredit', async (_e, t: { language: string; credit: string }) =>
  relay('/translation/credit', { language: t.language, credit: t.credit, installId: await installId() }))
ipcMain.handle('dialog:pickFolder', async (_e, title?: string) => {
  const r = await dialog.showOpenDialog({ properties: ['openDirectory'], title: typeof title === 'string' ? title : 'Choose the Total War WARHAMMER III folder' })
  return r.canceled ? null : r.filePaths[0]
})
// The player points at the game: any folder of it or the library it is in will do; `found` is the folder with the game.
ipcMain.handle('dialog:pickGame', async (e) => {
  const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender)!, { properties: ['openDirectory'], title: 'Choose the Total War WARHAMMER III folder' })
  return r.canceled ? null : { picked: r.filePaths[0], found: gameFolderOf(r.filePaths[0]) ?? null }
})

// wh3lmm://workshop/<id> serves the preview image Steam puts next to a Workshop item's pack.
// corsEnabled: CSS masks (the Slaanesh look's mark) load their image with CORS.
protocol.registerSchemesAsPrivileged([{ scheme: 'wh3lmm', privileges: { standard: true, secure: true, corsEnabled: true } }])

async function workshopPreview(id: string): Promise<Response> {
  if (!/^\d{6,12}$/.test(id)) return new Response(null, { status: 404 })
  for (const dir of (lastScan ?? (await currentScan())).workshopPaths) {
    const item = join(dir, id)
    const png = existsSync(item) ? readdirSync(item).find((f) => f.toLowerCase().endsWith('.png')) : undefined
    if (png) return net.fetch(pathToFileURL(join(item, png)).toString())
  }
  return new Response(null, { status: 404 })
}

// wh3lmm://game/<look>-icon serves the game's own faction mark for a look (Slaanesh, Avelorn, Grand Cathay, …), read from the
// player's ui.pack (nothing of the game is shipped with the app); without the game a look keeps its drawn mark or none.
const GAME_ICONS: Record<string, string> = {
  'slaanesh-icon': 'ui/flags/wh3_main_sla_seducers_of_slaanesh/mon_icon.png',
  'avelorn-icon': 'ui/flags/wh2_main_hef_avelorn/mon_icon.png',
  'cathay-icon': 'ui/flags/wh3_main_cth_the_northern_provinces/mon_icon.png',
  'warpstone-icon': 'ui/flags/wh2_main_skv_clan_mors/mon_icon.png',
  'parchment-icon': 'ui/flags/wh_main_emp_empire/mon_icon.png'
}
const gameIcons = new Map<string, Promise<Buffer | null>>()
async function gameIcon(name: string): Promise<Response> {
  const file = GAME_ICONS[name]
  if (!file) return new Response(null, { status: 404 })
  let read = gameIcons.get(name)
  if (!read) {
    read = (async () => {
      const game = (lastScan ?? (await currentScan())).gamePath
      return game ? readPackFile(join(game, 'data', 'ui.pack'), file).catch(() => null) : null
    })()
    gameIcons.set(name, read)
  }
  const png = await read
  if (!png) gameIcons.delete(name) // try again once the game is found
  return png ? new Response(new Uint8Array(png), { headers: { 'content-type': 'image/png', 'access-control-allow-origin': '*' } }) : new Response(null, { status: 404 })
}

crashReporter.start({ uploadToServer: false })
const crashLog = (text: string) => {
  try {
    appendFileSync(join(app.getPath('userData'), 'queue.log'), `${new Date().toISOString()} ${text}\n`)
  } catch {
    // never let logging fail the app
  }
}
app.on('render-process-gone', (_e, _w, d) => crashLog(`renderer gone: ${d.reason} (${d.exitCode})`))
app.on('child-process-gone', (_e, d) => crashLog(`child process gone: ${d.type} ${d.reason} (${d.exitCode})`))
process.on('uncaughtException', (err) => crashLog(`uncaught: ${err.stack ?? err}`))
app.on('will-quit', () => crashLog('app quits'))

app.whenReady().then(() => {
  protocol.handle('wh3lmm', (req) => {
    const u = new URL(req.url)
    if (u.host === 'game') return gameIcon(u.pathname.slice(1))
    if (u.host === 'modding') return moddingImage(u)
    if (u.host === 'leader') return leaderImage(u)
    return u.host === 'workshop' ? workshopPreview(u.pathname.slice(1)) : new Response(null, { status: 404 })
  })
  // No menu bar (File · Edit · View · Window): copy and paste in text fields work without it.
  Menu.setApplicationMenu(null)
  createWindow()
  // Mods the last run unsubscribed to download them again and could not subscribe to any more (steam.ts); Steam is only asked when there are some.
  if (!process.env.WH3LMM_STEAM_FAKE) setTimeout(() => void subscribeLeftovers().catch(() => {}), 5000)
  app.on('activate', () => BrowserWindow.getAllWindows().length === 0 && createWindow())
})
app.on('window-all-closed', () => app.quit())
