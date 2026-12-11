import { readJson, writeJson } from './store'

/**
 * The supporter look (Astrolabe): a code from the app's maker for someone who supported it on Ko-fi. The relay
 * (relay/supporter.js) binds it to one install at a time. Kept in userData/supporter.json; checked again at most every six
 * hours, and while the relay cannot be reached the look stays as it was.
 */
export interface SupporterState { code?: string; since?: string; checked?: number; active: boolean; movedAway?: boolean }
type Relay = (path: string, body: object) => Promise<{ ok: boolean; message: string; [k: string]: unknown }>
const FILE = 'supporter.json'
const AGAIN = 6 * 3600 * 1000

const load = () => readJson<SupporterState>(FILE, { active: false })

/** What the app shows: active or not (and whether another PC took it over since the last look). */
export async function supporterStatus(relay: Relay, installId: string): Promise<SupporterState> {
  const s = await load()
  if (!s.code || !s.active || (s.checked && Date.now() - s.checked < AGAIN)) return { active: s.active, since: s.since, movedAway: s.movedAway }
  const r = await relay('/supporter/check', { code: s.code, installId }).catch(() => null)
  if (!r || (!r.ok && !('active' in r))) return { active: s.active, since: s.since } // offline: as it was
  const next: SupporterState = { ...s, checked: Date.now(), active: r.active === true, movedAway: r.active !== true && r.elsewhere === true }
  await writeJson(FILE, next)
  return { active: next.active, since: next.since, movedAway: next.movedAway }
}

/** Redeems a code here; with takeOver it moves from the other PC that has it. */
export async function redeemSupporter(relay: Relay, installId: string, code: string, takeOver = false): Promise<{ ok: boolean; message: string; elsewhere?: boolean; since?: string }> {
  const c = code.trim()
  const r = await relay('/supporter/redeem', { code: c, installId, takeOver })
  if (r.ok) await writeJson(FILE, { code: c, since: new Date().toISOString().slice(0, 10), checked: Date.now(), active: true })
  return { ok: r.ok, message: r.message, ...(r.elsewhere ? { elsewhere: true, since: typeof r.since === 'string' ? r.since : undefined } : {}) }
}
