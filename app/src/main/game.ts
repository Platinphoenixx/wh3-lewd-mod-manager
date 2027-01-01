import { execFile } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import { open, readdir, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { GameScan, InstalledPack } from '@shared/api'
import { gameBuildFromManifest, gameUpdatedFromManifest } from '@shared/health'
import { peProductVersion } from '@shared/pe'
import { parseWorkshopState } from '@shared/friends'

export const WH3_APP_ID = '1142710'
const GAME_DIR = 'Total War WARHAMMER III'

/** Library folders listed in Steam's libraryfolders.vdf ("path" entries). */
export function parseLibraryFolders(vdf: string): string[] {
  return [...vdf.matchAll(/"path"\s+"([^"]+)"/g)].map((m) => m[1].replace(/\\\\/g, '\\'))
}

/**
 * Where Steam itself is installed. On Linux Steam lives in the home folder (the native package, the Flatpak, and the
 * ~/.steam links to either); links that point to the same folder count once.
 */
export function steamRoots(): string[] {
  const home = homedir()
  const candidates = process.platform === 'win32'
    ? [
      process.env.WH3_STEAM_PATH,
      process.env['ProgramFiles(x86)'] && join(process.env['ProgramFiles(x86)'], 'Steam'),
      process.env.ProgramFiles && join(process.env.ProgramFiles, 'Steam')
    ]
    : [
      process.env.WH3_STEAM_PATH,
      join(home, '.steam', 'steam'),
      join(home, '.local', 'share', 'Steam'),
      join(home, '.steam', 'root'),
      join(home, '.var', 'app', 'com.valvesoftware.Steam', '.local', 'share', 'Steam'),
      join(home, '.var', 'app', 'com.valvesoftware.Steam', 'data', 'Steam')
    ]
  const seen = new Set<string>()
  const out: string[] = []
  for (const p of candidates) {
    if (!p || !existsSync(join(p, 'steamapps'))) continue
    let real = p
    try { real = realpathSync(p) } catch { /* keep as given */ }
    if (seen.has(real)) continue
    seen.add(real)
    out.push(real)
  }
  return out
}

/** The folder a `reg query … /v <name>` answer names (`    SteamPath    REG_SZ    d:/games/steam`). */
export function parseRegPath(out: string): string | undefined {
  return /\sREG_(?:EXPAND_)?SZ\s+(.+?)\s*$/m.exec(out)?.[1].replace(/\//g, '\\')
}

/** Where Windows says Steam is installed: players put it on any drive, under any name. Asked once per start. */
let registry: Promise<string[]> | null = null
function steamFromRegistry(): Promise<string[]> {
  if (process.platform !== 'win32') return Promise.resolve([])
  const ask = (key: string, value: string) => new Promise<string | undefined>((resolve) => {
    execFile('reg', ['query', key, '/v', value], { windowsHide: true, timeout: 5000 }, (err, out) => resolve(err ? undefined : parseRegPath(out)))
  })
  return (registry ??= Promise.all([
    ask('HKCU\\Software\\Valve\\Steam', 'SteamPath'), ask('HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam', 'InstallPath')
  ]).then((found) => found.filter((p): p is string => !!p && existsSync(join(p, 'steamapps')))))
}

/** The usual places of a Steam library on every drive: the last look before asking the player. */
const USUAL = ['SteamLibrary', 'Steam', 'Games\\SteamLibrary', 'Games\\Steam', 'Program Files (x86)\\Steam', 'Program Files\\Steam']
// Looked for once per start: the app reads the game folder often, and a drive that is not there (a network drive) can take seconds.
let usual: string[] | null = null
const usualPlaces = () => (usual ??= process.platform === 'win32'
  ? [...'CDEFGHIJKLMNOPQRSTUVWXYZ'].filter((d) => existsSync(`${d}:\\`)).flatMap((d) => USUAL.map((u) => `${d}:\\${u}`)).filter((p) => existsSync(join(p, 'steamapps'))) : [])

/**
 * The game's folder for the one a player picked: the folder itself, one inside it (its data folder), or one above it
 * (the library, steamapps, common).
 */
export function gameFolderOf(dir: string, has: (path: string) => boolean = existsSync): string | undefined {
  const up = [dir, dirname(dir), dirname(dirname(dir))]
  const down = [[], ['common'], ['steamapps', 'common'], ['Steam', 'steamapps', 'common']].map((x) => join(dir, ...x, GAME_DIR))
  return [...up, ...down].find((d) => has(join(d, 'Warhammer3.exe')))
}

const gameIn = (lib: string) => existsSync(join(lib, 'steamapps', 'common', GAME_DIR, 'Warhammer3.exe'))

/** Every Steam library folder (the Steam folders and the libraries their libraryfolders.vdf lists). */
export async function libraries(): Promise<string[]> {
  // WH3LMM_STEAM_LIBRARY: use only this Steam library (tests as a player with a fresh game and no Workshop items).
  if (process.env.WH3LMM_STEAM_LIBRARY) return [process.env.WH3LMM_STEAM_LIBRARY]
  // Windows names one folder in several spellings (the registry's "d:/games/steam"): each counts once.
  const libs = new Map<string, string>()
  const add = (p: string) => {
    const k = process.platform === 'win32' ? p.toLowerCase().replace(/[\\/]+$/, '') : p
    if (!libs.has(k)) libs.set(k, p)
  }
  const withLibraries = async (root: string) => {
    add(root)
    const vdf = join(root, 'steamapps', 'libraryfolders.vdf')
    if (existsSync(vdf)) for (const p of parseLibraryFolders(await readFile(vdf, 'utf8'))) add(p)
  }
  for (const root of [...steamRoots(), ...(await steamFromRegistry())]) await withLibraries(root)
  if (![...libs.values()].some(gameIn)) for (const p of usualPlaces()) await withLibraries(p)
  return [...libs.values()]
}

/** Pack names that ship with the game, from data/manifest.txt ("path<TAB>size<TAB>flag"). */
export function parseManifest(text: string): Set<string> {
  const names = new Set<string>()
  for (const line of text.split(/\r?\n/)) {
    const file = line.split('\t')[0]
    if (file.toLowerCase().endsWith('.pack') && !file.includes('/')) names.add(file.toLowerCase())
  }
  return names
}

/** The packs of a folder. A pack that cannot be read (a link to a file that is gone, one another program holds) is
 * left out and named in `errors`: one such file never stops the scan. */
async function packsIn(dir: string, source: InstalledPack['source'], steamId?: string, errors?: string[]): Promise<InstalledPack[]> {
  const out: InstalledPack[] = []
  for (const file of await readdir(dir)) {
    if (!file.toLowerCase().endsWith('.pack')) continue
    const path = join(dir, file)
    const s = await stat(path).catch((e: NodeJS.ErrnoException) => {
      if (!errors) throw e
      errors.push(e.code === 'ENOENT'
        ? `${path} is a link to a file that is no longer there; it was left out. Delete it, or put the file back.`
        : `${path} could not be read (${e.code ?? e.message}); it was left out.`)
      return null
    })
    if (s) out.push({ file, source, steamId, path, size: s.size, mtime: s.mtimeMs })
  }
  return out
}

/** `gamePathOverride` comes from the user's settings and wins over auto-detection. */
export async function scanGame(gamePathOverride?: string, installed: { pack: string; modId?: string; fix?: string }[] = []): Promise<GameScan> {
  const scan: GameScan = { gamePath: null, dataPath: null, workshopPaths: [], packs: [], vanillaPackCount: 0, errors: [] }
  const libs = await libraries()
  if (gamePathOverride) {
    if (existsSync(join(gamePathOverride, 'Warhammer3.exe'))) {
      scan.gamePath = gamePathOverride
      // Workshop content lives in the same library as the game: <library>/steamapps/common/<game>.
      libs.unshift(join(gamePathOverride, '..', '..', '..'))
    } else scan.errors.push(`The configured game folder has no Warhammer3.exe: ${gamePathOverride}`)
  }
  if (!libs.length) scan.errors.push('Steam was not found. Choose the game folder in Settings.')

  for (const lib of [...new Set(libs)]) {
    const game = join(lib, 'steamapps', 'common', GAME_DIR)
    if (!scan.gamePath && existsSync(join(game, 'Warhammer3.exe'))) scan.gamePath = game
    const workshop = join(lib, 'steamapps', 'workshop', 'content', WH3_APP_ID)
    if (existsSync(workshop)) scan.workshopPaths.push(workshop)
    // Which version of each item Steam installed (Play with friends compares them between PCs).
    const state = join(lib, 'steamapps', 'workshop', `appworkshop_${WH3_APP_ID}.acf`)
    if (existsSync(state)) {
      try { scan.workshopVersions = { ...scan.workshopVersions, ...parseWorkshopState(await readFile(state, 'utf8')) } } catch { /* unreadable: nothing to compare */ }
    }
  }

  if (scan.gamePath) {
    scan.dataPath = join(scan.gamePath, 'data')
    // steamapps/appmanifest_1142710.acf knows when Steam last updated the game.
    const acf = join(scan.gamePath, '..', '..', `appmanifest_${WH3_APP_ID}.acf`)
    if (existsSync(acf)) {
      const text = await readFile(acf, 'utf8')
      scan.gameUpdated = gameUpdatedFromManifest(text)
      scan.gameBuild = gameBuildFromManifest(text)
    }
    scan.gameVersion = await exeVersion(join(scan.gamePath, 'Warhammer3.exe'))
    const manifestPath = join(scan.dataPath, 'manifest.txt')
    const vanilla = existsSync(manifestPath) ? parseManifest(await readFile(manifestPath, 'utf8')) : new Set<string>()
    if (!vanilla.size) scan.errors.push('data/manifest.txt is missing; vanilla packs cannot be told apart from mods.')
    const dataPacks = await packsIn(scan.dataPath, 'data', undefined, scan.errors)
    // `installed` = the app's own install records: they name the catalog mod a pack was downloaded for.
    const installedFor = new Map(installed.filter((r) => r.modId).map((r) => [r.pack.toLowerCase(), r.modId]))
    const fixes = new Map(installed.filter((r) => r.fix).map((r) => [r.pack.toLowerCase(), r.fix]))
    for (const p of dataPacks) {
      p.modId = installedFor.get(p.file.toLowerCase())
      if (fixes.has(p.file.toLowerCase())) p.fix = fixes.get(p.file.toLowerCase())
    }
    scan.vanillaPackCount = dataPacks.filter((p) => vanilla.has(p.file.toLowerCase())).length
    scan.packs.push(...dataPacks.filter((p) => !vanilla.has(p.file.toLowerCase())))
  } else if (libs.length) {
    scan.errors.push(`${GAME_DIR} was not found in any Steam library.`)
  }

  for (const workshop of scan.workshopPaths) {
    for (const id of await readdir(workshop)) {
      try {
        scan.packs.push(...(await packsIn(join(workshop, id), 'workshop', id, scan.errors)))
      } catch (e) {
        scan.errors.push(`Workshop item ${id}: ${(e as Error).message}`)
      }
    }
  }
  return scan
}

let versionCache: { path: string; mtime: number; version?: string } | null = null

/** Product version of the game's exe ("9.0.4"), read from the exe's own version block once per exe file version. */
async function exeVersion(exe: string): Promise<string | undefined> {
  const mtime = (await stat(exe).catch(() => null))?.mtimeMs
  if (!mtime) return undefined
  if (versionCache?.path === exe && versionCache.mtime === mtime) return versionCache.version
  let version: string | undefined
  const file = await open(exe, 'r').catch(() => null)
  if (file) {
    try {
      version = await peProductVersion(async (offset, length) => {
        const buf = Buffer.alloc(length)
        const { bytesRead } = await file.read(buf, 0, length, offset)
        return buf.subarray(0, bytesRead)
      })
    } catch { /* unreadable: no version */ } finally {
      await file.close()
    }
  }
  versionCache = { path: exe, mtime, version }
  return version
}
