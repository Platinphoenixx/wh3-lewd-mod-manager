import { app, net } from 'electron'
import type { CatalogStats } from '@catalog/schema'
import { DEFAULTS, type StatsLogEntry, type StatsNote, type StatsPing } from '@shared/api'
import { statsOn } from '@shared/stats'
import { getSettings, readJson, writeJson } from './store'

/**
 * Anonymous statistics (mocks/stats1–7, relay/stats.js): notes collect in userData/stats-pending.json and go out at
 * most once a day with the day's ping; what was sent is kept in userData/stats-sent.json for Settings → Statistics.
 * Turned off, nothing is collected or sent (and the pending notes are dropped).
 */
type Pending = { played: NonNullable<StatsPing['played']>; downloads: NonNullable<StatsPing['downloads']> }
const PENDING = 'stats-pending.json'
const SENT = 'stats-sent.json'
const LAST = 'stats-last.json'
const today = () => new Date().toISOString().slice(0, 10)

async function enabled(): Promise<boolean> {
  return statsOn(await getSettings())
}

// Reading, changing and clearing the pending notes one after another: a game that ends while the day's ping is on its
// way must not lose its note when the ping clears what it sent.
let pendingTurn: Promise<unknown> = Promise.resolve()
function inTurn<T>(fn: () => Promise<T>): Promise<T> {
  const run = pendingTurn.then(fn)
  pendingTurn = run.catch(() => {})
  return run
}

/** A clean session (an hour or more) or a failed download; kept until the next daily send. */
export const noteStats = (n: StatsNote): Promise<void> => inTurn(() => addNote(n))
async function addNote(n: StatsNote): Promise<void> {
  if (!(await enabled())) return
  const p = await readJson<Pending>(PENDING, { played: [], downloads: [] })
  if (n.played) {
    const same = p.played.find((x) => x.game === n.played!.game)
    if (same) {
      same.mods = [...new Set([...same.mods, ...n.played.mods])]
      same.tiers = [...new Set([...(same.tiers ?? []), ...(n.played.tiers ?? [])])]
      same.setups = [...new Set([...(same.setups ?? []), ...(n.played.setups ?? [])])]
    } else p.played.push(n.played)
  }
  if (n.download && !p.downloads.some((d) => d.mod === n.download!.mod && d.source === n.download!.source && d.kind === n.download!.kind)) {
    p.downloads.push(n.download)
  }
  await writeJson(PENDING, p)
}

/** A download that failed in a way that says the catalog's source is broken (not a cancelled window). */
export const noteDownload = (mod: string | undefined, source: string, kind: string) =>
  mod ? noteStats({ download: { mod, source, kind } }).catch(() => {}) : Promise.resolve()

async function post(path: string, body: object): Promise<{ ok: boolean; message?: string }> {
  const base = ((await getSettings()).relayUrl || DEFAULTS.relayUrl).replace(/\/$/, '')
  if (!base) return { ok: false }
  try {
    const res = await net.fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const r = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string }
    return { ok: res.ok && !!r.ok, message: r.message }
  } catch (e) {
    return { ok: false, message: (e as Error).message }
  }
}

/** The day's ping: at most once a day, with what collected since; nothing when the player turned statistics off. */
export const sendDailyStats = (installId: string, info: Pick<StatsPing, 'game' | 'lang' | 'gaps'>): Promise<boolean> =>
  inTurn(() => sendDaily(installId, info))
async function sendDaily(installId: string, info: Pick<StatsPing, 'game' | 'lang' | 'gaps'>): Promise<boolean> {
  if (!(await enabled())) return false
  const last = await readJson<{ day?: string }>(LAST, {})
  if (last.day === today()) return false
  const p = await readJson<Pending>(PENDING, { played: [], downloads: [] })
  const ping: StatsPing = {
    app: app.getVersion(), os: process.platform === 'win32' ? 'win' : process.platform === 'darwin' ? 'mac' : 'linux',
    lang: info.lang || 'en', game: info.game || '', played: p.played, downloads: p.downloads, gaps: info.gaps ?? []
  }
  const r = await post('/ping', { ...ping, installId })
  if (!r.ok) return false
  await writeJson(LAST, { day: today() })
  await writeJson(PENDING, { played: [], downloads: [] })
  const log = await readJson<StatsLogEntry[]>(SENT, [])
  await writeJson(SENT, [{ day: today(), ping }, ...log].slice(0, 30))
  return true
}

export const statsLog = () => readJson<StatsLogEntry[]>(SENT, [])

/**
 * The public numbers fresh from the relay (GET /stats/public, cached there for an hour), at most every two hours –
 * the catalog has them only once a day. Nothing is sent with the request; with statistics off they are not fetched.
 */
const PUBLIC = 'stats-public.json'
const PUBLIC_EVERY_MS = 2 * 60 * 60 * 1000
export async function publicStats(): Promise<CatalogStats | null> {
  if (!(await enabled())) return null
  const kept = await readJson<{ at?: number; stats?: CatalogStats | null }>(PUBLIC, {})
  if (kept.at && Date.now() - kept.at < PUBLIC_EVERY_MS) return kept.stats ?? null
  const base = ((await getSettings()).relayUrl || DEFAULTS.relayUrl).replace(/\/$/, '')
  try {
    const res = await net.fetch(`${base}/stats/public`)
    const r = (await res.json()) as { ok?: boolean; stats?: CatalogStats | null }
    if (!res.ok || !r.ok) return kept.stats ?? null
    await writeJson(PUBLIC, { at: Date.now(), stats: r.stats ?? null })
    return r.stats ?? null
  } catch {
    return kept.stats ?? null
  }
}

/** Turned off: what was collected and not yet sent goes. */
export const dropPendingStats = (): Promise<void> => inTurn(() => writeJson(PENDING, { played: [], downloads: [] }))

/** Everything the relay keeps for this install, and the local notes and log. */
export async function forgetStats(installId: string): Promise<{ ok: boolean; message: string }> {
  const r = await post('/stats/delete', { installId })
  if (r.ok) {
    await inTurn(async () => {
      await writeJson(PENDING, { played: [], downloads: [] })
      await writeJson(SENT, [])
      await writeJson(LAST, {})
    })
  }
  return { ok: r.ok, message: r.message ?? (r.ok ? 'Deleted.' : 'Could not reach the relay; please try again later.') }
}
