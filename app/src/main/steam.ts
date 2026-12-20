import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { utilityProcess, type WebContents } from 'electron'
import { readJson, writeJson } from './store'
import { validQuery, type WorkshopItem, type WorkshopResult } from '@shared/workshop'

export interface SubscribeResult {
  ok: boolean
  message?: string
  results: { id: string; status: string; error?: string }[]
}

/**
 * Subscribes to Workshop items through the Steam worker process. Progress messages are forwarded
 * to the window as 'steam:progress' events.
 */
export function subscribeWorkshop(ids: string[], sender: WebContents, again = false): Promise<SubscribeResult> {
  // WH3LMM_STEAM_FAKE=1 (tests): Steam is not asked; every item counts as downloaded, nothing changes in any account.
  if (process.env.WH3LMM_STEAM_FAKE) {
    for (const id of ids) {
      if (again) sender.send('steam:progress', { id, status: 'removing' })
      sender.send('steam:progress', { id, status: 'installed' })
    }
    return new Promise((r) => setTimeout(() => r({ ok: true, results: ids.map((id) => ({ id, status: 'installed' })) }), 1500))
  }
  return new Promise((resolve) => {
    const worker = utilityProcess.fork(join(__dirname, 'steamWorker.js'), [], { serviceName: 'WH3 Steam worker' })
    let settled = false
    const finish = (r: SubscribeResult) => {
      if (settled) return
      settled = true
      resolve(r)
    }
    worker.on('message', (msg) => {
      if (msg?.type === 'progress') sender.send('steam:progress', msg)
      else if (msg?.type === 'done') finish({ ok: true, results: msg.results })
      else if (msg?.type === 'error')
        finish({ ok: false, message: `Steam: ${msg.message}. Is Steam running and does this account own the game?`, results: [] })
    })
    worker.on('exit', (code) => finish({ ok: false, message: `The Steam helper stopped unexpectedly (code ${code}).`, results: [] }))
    worker.postMessage({ ids, again })
  })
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
    const timer = setTimeout(() => { resolve({ ok: false, message: 'Steam did not answer. Try again in a moment.', ...none }); worker.kill() }, SEARCH_TIMEOUT_MS)
    worker.on('message', (msg) => {
      clearTimeout(timer)
      resolve(msg?.type === 'found' ? { ok: true, total: msg.total, items: msg.items, last: msg.last }
        : { ok: false, message: `Steam: ${msg?.message ?? 'no answer'}. Is Steam running and does this account own the game?`, ...none })
    })
    worker.on('exit', (code) => { clearTimeout(timer); resolve({ ok: false, message: `The Steam helper stopped unexpectedly (code ${code}).`, ...none }) })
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
