import { anonymize } from './report'

/**
 * "Report a bug" (menu bar, mocks/bg1–bg3): what the app adds to the player's words, so a bug can be found again – its
 * version, the system, where the player was and the last errors. English, since it goes to the maintainers; the player sees
 * exactly this text before it is sent. It names no playset, no folder and no user.
 */
export interface BugContext {
  app: string
  /** How it runs: the installed app, the portable exe, the AppImage or a build from source. */
  kind: string
  os: string
  game?: string | null
  catalog: string
  language: string
  look: string
  window: { width: number; height: number; scale: number }
  /** Where the player was, outermost first ("Playsets", "Load order"). */
  place: string[]
  playset?: { builtOn: string; mods: number; added: number; off: number; moved: number; imported?: boolean; friend?: boolean }
  errors: { at: number; text: string }[]
  /** What the app wrote down when a part of it crashed (main process, a window). */
  crash?: string
  /** The last game the app started: how it ended and the mods with script errors in its log (harmless ones left out). */
  lastStart?: { at: number; minutes: number; end?: 'crash' | 'ended'; stop?: string; scriptErrors: { packs: string[]; line: string }[] }
}

/** "Windows 11 (build 26300)": Windows 11 still calls itself 10.0 in its version number. */
export function osName(platform: string, release: string): string {
  if (platform === 'win32') {
    const build = Number(release.split('.')[2] ?? 0)
    return `Windows ${build >= 22000 ? '11' : release.split('.')[0]} (build ${build})`
  }
  return platform === 'linux' ? `Linux ${release}` : `${platform} ${release}`
}

const oneLine = (s: string, max: number) => { const x = s.replace(/\s+/g, ' ').trim(); return x.length > max ? `${x.slice(0, max - 1)}…` : x }
const clock = (at: number) => new Date(at).toISOString().slice(11, 19)

export function bugDetails(c: BugContext, hide: { home?: string; gamePath?: string | null; workshopPaths?: string[]; playsets?: string[] } = {}): string {
  const p = c.playset
  const lines = [
    [`App ${c.app} (${c.kind})`, c.os, `game ${c.game ?? 'not found'}`, `catalog ${c.catalog}`].join(' · '),
    [c.language, c.look, `window ${c.window.width} × ${c.window.height}${Math.round(c.window.scale * 100) !== 100 ? ` at ${Math.round(c.window.scale * 100)} %` : ''}`].join(' · '),
    `Open: ${c.place.join(' → ')}`,
    ...(p ? [`Playset: ${[`built on ${p.builtOn}`, `${p.mods} mod${p.mods === 1 ? '' : 's'}`, p.added ? `${p.added} added` : '', p.off ? `${p.off} switched off` : '', p.moved ? `${p.moved} moved` : '',
      p.imported ? 'imported' : '', p.friend ? 'from a friend' : ''].filter(Boolean).join(', ')}`] : []),
    ...(c.errors.length ? ['Last errors in the app:', ...c.errors.map((e) => `  ${clock(e.at)} UTC  ${oneLine(e.text, 400)}`)] : ['Last errors in the app: none']),
    ...(c.crash ? [`Last crash: ${oneLine(c.crash, 600)}`] : []),
    ...(c.lastStart ? lastStartLines(c.lastStart) : [])
  ]
  let out = lines.join('\n')
  // A playset's name can say anything; error messages quote it. (Very short names would take normal words with them.)
  for (const n of [...(hide.playsets ?? [])].sort((a, b) => b.length - a.length)) if (n.trim().length >= 4) out = out.split(n).join('<playset>')
  return anonymize(out.replace(/file:\/\/\/\S*\/([^/\s]+)/g, '$1'), hide)
}

/** #145: "2 mods had script errors" told nothing; the report names them (pack names, the first line of each). */
function lastStartLines(l: NonNullable<BugContext['lastStart']>): string[] {
  const how = l.end === 'crash' ? 'crashed' : l.end === 'ended' ? 'was ended from outside' : 'closed normally'
  const head = `Last game start: ${new Date(l.at).toISOString().slice(0, 16).replace('T', ' ')} UTC, ${l.minutes} min, ${how}`
  const shown = l.scriptErrors.slice(0, 8)
  return [
    head,
    ...(l.stop ? [`  Database stop: ${oneLine(l.stop, 300)}`] : []),
    ...(l.scriptErrors.length ? [`  Script errors in ${l.scriptErrors.length} mod${l.scriptErrors.length === 1 ? '' : 's'}:`] : ['  Script errors: none']),
    ...shown.map((e) => `    ${e.packs.length ? e.packs.join(', ') : '(no pack found)'}: ${oneLine(e.line, 240)}`),
    ...(l.scriptErrors.length > shown.length ? [`    … and ${l.scriptErrors.length - shown.length} more`] : [])
  ]
}

/** The last line of the app's log that tells of a crash, if it is from the last three days. */
export function lastCrash(log: string, now = Date.now()): string | undefined {
  const line = log.split('\n').filter((l) => /^\S+ (renderer gone|child process gone|uncaught): /.test(l)).pop()
  const at = line ? Date.parse(line.slice(0, line.indexOf(' '))) : NaN
  return line && now - at < 3 * 86400_000 ? line : undefined
}
