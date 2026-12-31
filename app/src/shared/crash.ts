/**
 * A crash that names no mod: the game closes or freezes without a database report and without a script error (Mia, 2026-12-23: in a battle,
 * as soon as one lord is selected). What helps then is what changed since the playset last ran without a crash, and a text to ask for help
 * with (mocks/cr1_card.png, cr2_report.png, cr3_later.png). The app keeps the last run and, per playset, the last good one.
 */
import type { LaunchSnapshot } from './report'

/** How a game that did not close by itself ended: it crashed, or it was closed from outside (a freeze ended in the Task Manager). */
export type RunEnd = 'crash' | 'ended'

/**
 * How a game ended: Windows gives one that quit normally the code 0, one that crashed an exception's code (0xC0000005 …) or leaves a memory
 * dump (crash_report/*.mdmp) written since the start; any other code comes from who closed it. No code (null) alone says nothing.
 */
export function runEnd(code: number | null | undefined, startedAt: number, dumps: number[]): RunEnd | undefined {
  if (dumps.some((at) => at >= startedAt)) return 'crash'
  if (typeof code !== 'number' || code === 0) return undefined
  return code >>> 0 >= 0x80000000 ? 'crash' : 'ended'
}

/** A mod as it was started: its newest file and the size of its files tell an update. */
export interface RunMod { key: string; name: string; source?: string; at?: number; size?: number }
export interface GoodRun { at: number; mods: RunMod[] }
export interface Fresh { key: string; name: string; source?: string; what: 'added' | 'updated'; at?: number }

/** The last game the app started, kept until the next one closes. */
export interface LastRun {
  at: number
  ranMs: number
  /** Missing when it closed normally. */
  end?: RunEnd
  profile: { id: string; name: string }
  game: { version?: string; build?: string }
  mods: RunMod[]
  rules?: string[]
  /** What the game itself named while loading its database (dbStopLine). */
  stop?: string
  /** Mods with errors in the script log of this run. */
  scriptErrors?: number
  /** Which mods those are: their packs and the first error line of each (#145, Jose 2026-12-31: a count alone said nothing). */
  scriptMods?: { packs: string[]; line: string }[]
  /** When this playset last ran without a crash (GOOD_RUN_MS or longer), and what is new since; missing when that is not known. */
  since?: number
  fresh?: Fresh[]
}

/** A run counts as good from ten minutes on: the main menu alone proves little. */
export const GOOD_RUN_MS = 10 * 60 * 1000

export function runMods(entries: LaunchSnapshot['entries'], packs: { path: string; size?: number; mtime?: number }[]): RunMod[] {
  const byPath = new Map(packs.map((p) => [p.path, p]))
  return entries.filter((e) => e.paths.length).map((e) => {
    const files = e.paths.flatMap((p) => byPath.get(p) ?? [])
    const at = Math.max(0, ...files.map((f) => f.mtime ?? 0))
    const size = files.reduce((n, f) => n + (f.size ?? 0), 0)
    return { key: e.key, name: e.name, ...(e.source ? { source: e.source } : {}), ...(at ? { at: Math.round(at) } : {}), ...(size ? { size } : {}) }
  })
}

/** What was added or updated since the good run: added ones first, each in the load order. */
export function freshSince(mods: RunMod[], good: GoodRun): Fresh[] {
  const before = new Map(good.mods.map((m) => [m.key, m]))
  const fresh = mods.flatMap((m): Fresh[] => {
    const old = before.get(m.key)
    const base = { key: m.key, name: m.name, ...(m.source ? { source: m.source } : {}) }
    if (!old) return [{ ...base, what: 'added' }]
    // The same files written again (Steam downloading them once more) have the same size; without both sizes nothing is claimed.
    return old.size && m.size && old.size !== m.size ? [{ ...base, what: 'updated', ...(m.at ? { at: m.at } : {}) }] : []
  })
  return [...fresh.filter((f) => f.what === 'added'), ...fresh.filter((f) => f.what === 'updated')]
}

export interface CrashReportOptions { app: string; catalog: string; where?: string; detail?: string; versions?: boolean; fresh?: boolean; order?: boolean }

const two = (n: number) => String(n).padStart(2, '0')
const day = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}` }
const time = (ms: number) => { const d = new Date(ms); return `${two(d.getHours())}:${two(d.getMinutes())}` }
export const ranMinutes = (r: Pick<LastRun, 'ranMs'>): number => Math.round(r.ranMs / 60000)

/** One error line, short and without folders (a full path names the player's user folder). */
const scriptLine = (l: string) => {
  const x = l.replace(/[A-Za-z]:[\\/][^\s:'"]*[\\/]([^\\/\s:'"]+)/g, '$1').replace(/\s+/g, ' ').trim()
  return x.length > 200 ? `${x.slice(0, 199)}…` : x
}

/** The report as text for Discord: always English, whoever reads it. Folders and user names are not in it. */
export function crashReport(r: LastRun, o: CrashReportOptions): string {
  const min = ranMinutes(r)
  const ended = r.at + r.ranMs
  const src = (m: { source?: string }) => (m.source ? ` (${m.source})` : '')
  const out = ['## Crash report']
  if (o.versions !== false) out.push(`Game: Total War: WARHAMMER III ${r.game.version ?? '(version unknown)'}${r.game.build ? ` (Steam build ${r.game.build})` : ''}`, `App: WH3 Lewd Mod Manager ${o.app} · catalog ${o.catalog}`)
  out.push(`${r.end === 'ended' ? 'Did not close normally' : 'Crashed'}: ${day(ended)} ${time(ended)}, after ${min < 1 ? 'less than a minute' : `${min} minute${min === 1 ? '' : 's'}`}`)
  if (r.stop) out.push(r.stop)
  if (r.scriptErrors) out.push(`Script log: errors in ${r.scriptErrors} mod${r.scriptErrors === 1 ? '' : 's'}`)
  for (const e of (r.scriptMods ?? []).slice(0, 6)) out.push(`  ${e.packs.length ? e.packs.join(', ') : '(no pack found)'}: ${scriptLine(e.line)}`)
  if (o.where) out.push(`Where: ${o.where}`)
  if (o.detail?.trim()) out.push(`What I did: ${o.detail.trim()}`)
  out.push(`Playset: ${r.profile.name} · ${r.mods.length} mod${r.mods.length === 1 ? '' : 's'}`)
  if (r.rules?.length) out.push(...r.rules.map((x) => `Rule: ${x}`))
  if (o.fresh !== false && r.since && r.fresh) {
    out.push('', `### New since it last ran without a crash (${day(r.since)})`)
    out.push(...(r.fresh.length ? r.fresh.map((f) => (f.what === 'added' ? `+ added    ${f.name}${src(f)}` : `~ updated  ${f.name}${src(f)}${f.at ? `, ${day(f.at)}` : ''}`)) : ['Nothing.']))
  }
  if (o.order !== false) out.push('', '### Load order (top = highest priority)', ...r.mods.map((m, i) => `${i + 1}. ${m.name}${src(m)}`))
  return out.join('\n')
}
