import { readdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { utilityProcess, type WebContents } from 'electron'
import { readJson, writeJson } from './store'
import { STEAM_KEPT, STEAM_SILENT, steamProblem, steamStopped, validQuery, type WorkshopItem, type WorkshopResult } from '@shared/workshop'

export interface SubscribeResult {
  ok: boolean
  message?: string
  results: { id: string; status: string; error?: string }[]
}

/**
 * Subscribes to Workshop items through the Steam worker process. Progress messages are forwarded
 * to the window as 'steam:progress' events.
 */
export function subscribeWorkshop(ids: string[], sender: WebContents): Promise<SubscribeResult> {
  return ask({ ids }, sender)
}

/** One question to the worker, which ends after its answer: Steam takes it for the game as long as it runs. */
function ask(message: { ids: string[] } | { remove: string[] }, sender?: WebContents): Promise<SubscribeResult> {
  // WH3LMM_STEAM_FAKE=1 (tests): Steam is not asked; every item counts as downloaded, nothing changes in any account.
  if (process.env.WH3LMM_STEAM_FAKE) {
    const [ids, status] = 'remove' in message ? [message.remove, 'removed'] : [message.ids, 'installed']
    for (const id of ids) sender?.send('steam:progress', { id, status: status === 'removed' ? 'removing' : status })
    return new Promise((r) => setTimeout(() => r({ ok: true, results: ids.map((id) => ({ id, status })) }), 700))
  }
  return new Promise((resolve) => {
    const worker = utilityProcess.fork(join(__dirname, 'steamWorker.js'), [], { serviceName: 'WH3 Steam worker' })
    let answer: SubscribeResult | undefined
    const finish = (r: SubscribeResult) => { answer ??= r }
    worker.on('message', (msg) => {
      if (msg?.type === 'progress') { if (sender && !sender.isDestroyed()) sender.send('steam:progress', msg) }
      else if (msg?.type === 'subscribed') void settled(msg.ids)
      else if (msg?.type === 'done') finish({ ok: true, results: msg.results })
      else if (msg?.type === 'error')
        finish({ ok: false, message: steamProblem(msg.message), results: [] })
    })
    // Only once it has ended: until then Steam removes nothing.
    worker.on('exit', (code) => resolve(answer ?? { ok: false, message: steamStopped(code), results: [] }))
    worker.postMessage(message)
  })
}

/** Items that were unsubscribed to be downloaded again and are not known to be subscribed yet. */
const OWED = 'steam-owed.json'
async function settled(ids: string[]): Promise<void> {
  const owed = await readJson<string[]>(OWED, [])
  const left = owed.filter((id) => !ids.includes(id))
  if (left.length !== owed.length) await writeJson(OWED, left)
}
/** When the app starts: what the last run unsubscribed and did not subscribe again. */
export async function subscribeLeftovers(call = ask): Promise<void> {
  const owed = (await readJson<string[]>(OWED, [])).filter((id) => /^\d{6,12}$/.test(id))
  if (owed.length && (await call({ ids: owed })).ok) await settled(owed)
}

/** What Steam is given to remove an item's files once nothing counts as the game any more. */
const REMOVE_MS = 60_000

/**
 * Downloads items afresh, for files that were changed on this PC or that Steam keeps in an old version: unsubscribes, waits until Steam has
 * removed the packs (`folderOf`: the item's folder), subscribes again. What is unsubscribed is written down until it is subscribed again, so
 * a closed app or a Steam that stops answering in between costs the player no mod (`subscribeLeftovers`).
 */
export async function redownloadWorkshop(ids: string[], folderOf: (id: string) => string | undefined, sender: WebContents, call = ask, wait = REMOVE_MS): Promise<SubscribeResult> {
  await writeJson(OWED, [...new Set([...(await readJson<string[]>(OWED, [])), ...ids])])
  const gone = await call({ remove: ids }, sender)
  // Those Steam did not let go are still subscribed. Without an answer nobody knows, so they stay written down: subscribing twice changes nothing.
  if (gone.ok) await settled(gone.results.filter((r) => r.status !== 'removed').map((r) => r.id))
  if (!gone.ok) return gone
  const removed = gone.results.filter((r) => r.status === 'removed').map((r) => r.id)
  const kept = new Set(removed)
  const until = Date.now() + (process.env.WH3LMM_STEAM_FAKE ? 0 : wait)
  for (;;) {
    for (const id of [...kept]) {
      const dir = folderOf(id)
      const files = dir ? await readdir(dir).catch(() => []) : []
      if (!files.some((f) => /\.pack$/i.test(f))) kept.delete(id)
    }
    if (!kept.size || Date.now() >= until) break
    await new Promise((r) => setTimeout(r, Math.min(500, wait)))
  }
  if (process.env.WH3LMM_STEAM_FAKE) kept.clear()
  const back = removed.length ? await call({ ids: removed }, sender) : { ok: true, results: [] }
  if (back.ok) await settled(back.results.filter((r) => r.status !== 'failed').map((r) => r.id))
  return {
    ...back,
    results: [...gone.results.filter((r) => r.status !== 'removed'), ...back.results.map((r) => (r.status === 'installed' && kept.has(r.id) ? { id: r.id, status: 'failed', error: STEAM_KEPT } : r))]
  }
}

/** The folder of an installed Workshop item, from the last scan's packs. */
export const itemFolder = (packs: { path: string; source: string; steamId?: string }[]) => (id: string): string | undefined => {
  const p = packs.find((x) => x.source === 'workshop' && x.steamId === id)
  return p && dirname(p.path)
}

export type WorkshopDetails = Record<string, { title: string; updated: number; preview?: string }>

const CACHE = 'workshop-details.json'
const asked = new Set<string>()
// What the last searches found, by item: subscribing to one of them needs no second question for its name.
const found = new Map<string, WorkshopItem>()
const SEARCH_TIMEOUT_MS = 20_000

/** Searches the Workshop through the player's Steam client (Mods tab, only when switched on). Subscribes to nothing. */
export async function searchWorkshop(query: unknown): Promise<WorkshopResult> {
  const none = { total: 0, items: [], last: true }
  const q = validQuery(query)
  if (!q) return { ok: false, message: 'This search is not possible.', ...none }
  // Tests: WH3LMM_STEAM_FAKE=<file>.json answers with the items in that file, WH3LMM_STEAM_FAKE=1 with nothing.
  const fake = process.env.WH3LMM_STEAM_FAKE
  if (fake) {
    const items = fake.endsWith('.json') ? (JSON.parse(await readFile(fake, 'utf8')) as WorkshopItem[]) : []
    for (const i of items) found.set(i.id, i)
    return { ok: true, total: items.length, items, last: true }
  }
  const r = await new Promise<WorkshopResult>((resolve) => {
    const worker = utilityProcess.fork(join(__dirname, 'steamWorker.js'), [], { serviceName: 'WH3 Steam worker' })
    const timer = setTimeout(() => { resolve({ ok: false, message: STEAM_SILENT, ...none }); worker.kill() }, SEARCH_TIMEOUT_MS)
    worker.on('message', (msg) => {
      clearTimeout(timer)
      resolve(msg?.type === 'found' ? { ok: true, total: msg.total, items: msg.items, last: msg.last }
        : { ok: false, message: steamProblem(msg?.message), ...none })
    })
    worker.on('exit', (code) => { clearTimeout(timer); resolve({ ok: false, message: steamStopped(code), ...none }) })
    worker.postMessage({ search: q })
  })
  if (found.size > 2000) found.clear()
  for (const i of r.items) found.set(i.id, i)
  return r
}

/**
 * Titles of Workshop items the catalog does not know, from the player's own Steam client. Each item
 * is asked for once and kept in workshop-details.json; when Steam is not running, the cached ones
 * are returned and the rest stay unnamed until the next app start.
 */
export async function workshopDetails(ids: string[]): Promise<WorkshopDetails> {
  const cache = await readJson<WorkshopDetails>(CACHE, {})
  const seen = ids.filter((id) => !cache[id] && found.has(id)).map((id) => found.get(id)!)
  for (const i of seen) cache[i.id] = { title: i.title, updated: Date.parse(i.updated) / 1000, preview: i.picture }
  if (seen.length) await writeJson(CACHE, cache)
  const todo = ids.filter((id) => !cache[id] && !asked.has(id))
  if (!todo.length) return cache
  todo.forEach((id) => asked.add(id))
  const items = await new Promise<{ id: string; title: string; updated: number; preview?: string }[]>((resolve) => {
    const worker = utilityProcess.fork(join(__dirname, 'steamWorker.js'), [], { serviceName: 'WH3 Steam worker' })
    worker.on('message', (msg) => resolve(msg?.type === 'details' ? msg.items : []))
    worker.on('exit', () => resolve([]))
    worker.postMessage({ details: todo })
  })
  for (const i of items) cache[i.id] = { title: i.title, updated: i.updated, preview: i.preview }
  if (items.length) await writeJson(CACHE, cache)
  return cache
}
