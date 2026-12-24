/**
 * Separate process (Electron utilityProcess) that talks to the running Steam client as Total War:
 * Warhammer III, subscribes to Workshop items and waits for their downloads, then exits. Keeping
 * this out of the app process means Steam shows the game as running only while subscribing.
 *
 * Messages: in  { ids: string[] }
 *           out { type: 'progress', id, status, current?, total? } … { type: 'done', results } | { type: 'error', message }
 *           in  { details: string[] } → out { type: 'details', items: { id, title, updated, preview? }[] }
 *           in  { remove: ids } → unsubscribes, so that Steam removes the files once this process has ended (steam.ts then subscribes
 *               again: what helps when files were changed on this PC or Steam keeps an old copy). Only items Steam still
 *               shows on the Workshop: a removed or hidden one could not be subscribed again and is left alone.
 *           in  { search: WorkshopQuery } → out { type: 'found', total, items, last } (the Mods tab's Workshop search; reads only)
 */
import * as steamworks from 'steamworks.js'
import { WORKSHOP_PAGE, type WorkshopItem, type WorkshopQuery } from '@shared/workshop'

const APP_ID = 1142710
const STATE_INSTALLED = 4
const STATE_NEEDS_UPDATE = 8
const STATE_DOWNLOADING = 16
const STATE_DOWNLOAD_PENDING = 32
const POLL_MS = 1000
const ITEM_TIMEOUT_MS = 10 * 60 * 1000

type Status = 'subscribed' | 'downloading' | 'installed' | 'failed' | 'removed'
interface Result { id: string; status: Status; folder?: string; error?: string }

const post = (msg: unknown) => process.parentPort.postMessage(msg)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Unsubscribes, so that Steam removes the files. It does so only "after the game quits" (Steam's documentation of UnsubscribeItem), and this
 * process counts as the game while it runs: waiting for it in here was 20 seconds for nothing. So this ends first (steam.ts).
 */
async function remove(ids: string[]): Promise<Result[]> {
  const client = steamworks.init(APP_ID)
  const results: Result[] = []
  for (const id of ids) {
    const item = BigInt(id)
    // Only an item Steam still shows can be subscribed again: a removed or hidden one would be lost for good, so it stays.
    const found = await client.workshop.getItems([item]).then((r) => r.items[0], () => undefined)
    // Public (0) or unlisted (3), not banned: anyone can subscribe to it again. Friends-only or private ones stay too.
    if (!found || !found.timeUpdated || found.banned || ![0, 3].includes(found.visibility)) {
      results.push({ id, status: 'failed', error: 'kept as it is: Steam does not show the item on the Workshop (removed, hidden, or Steam is offline)' })
      post({ type: 'progress', id, status: 'failed' })
      continue
    }
    try {
      await client.workshop.unsubscribe(item)
      results.push({ id, status: 'removed' })
      post({ type: 'progress', id, status: 'removing' })
    } catch (e) {
      results.push({ id, status: 'failed', error: (e as Error).message })
      post({ type: 'progress', id, status: 'failed' })
    }
  }
  return results
}

async function run(ids: string[]): Promise<Result[]> {
  const client = steamworks.init(APP_ID)
  const results: Result[] = []
  // All of them first, then the downloads one after the other: whatever ends this process in between, nothing stays unsubscribed.
  const refused = new Map<string, Error>()
  for (const id of ids) {
    try {
      await client.workshop.subscribe(BigInt(id))
      post({ type: 'progress', id, status: 'subscribed' })
    } catch (e) { refused.set(id, e as Error) }
  }
  post({ type: 'subscribed', ids: ids.filter((id) => !refused.has(id)) })
  for (const id of ids) {
    const item = BigInt(id)
    try {
      const no = refused.get(id)
      if (no) throw no
      client.workshop.download(item, true)
      const started = Date.now()
      for (;;) {
        const state = client.workshop.state(item)
        const installed = state & STATE_INSTALLED && !(state & (STATE_NEEDS_UPDATE | STATE_DOWNLOADING | STATE_DOWNLOAD_PENDING))
        if (installed) {
          results.push({ id, status: 'installed', folder: client.workshop.installInfo(item)?.folder })
          post({ type: 'progress', id, status: 'installed' })
          break
        }
        const info = client.workshop.downloadInfo(item)
        post({ type: 'progress', id, status: 'downloading', current: Number(info?.current ?? 0), total: Number(info?.total ?? 0) })
        if (Date.now() - started > ITEM_TIMEOUT_MS) {
          results.push({ id, status: 'downloading', error: 'Still downloading; Steam will finish it in the background.' })
          break
        }
        await sleep(POLL_MS)
      }
    } catch (e) {
      // Steam answers "file not found" for items that were deleted or hidden on the Workshop.
      const message = (e as Error).message
      results.push({ id, status: 'failed', error: /not found/i.test(message) ? 'not on the Workshop any more (removed or hidden by its author)' : message })
      post({ type: 'progress', id, status: 'failed' })
    }
  }
  return results
}

/** Title and last update of Workshop items, as the Steam client reports them (no download). */
async function details(ids: string[]) {
  const client = steamworks.init(APP_ID)
  const { items } = await client.workshop.getItems(ids.map((id) => BigInt(id)))
  return items
    .filter((i) => !!i)
    .map((i) => ({ id: String(i!.publishedFileId), title: i!.title, updated: i!.timeUpdated, preview: i!.previewUrl }))
}

/** One page of the Workshop as the player's own Steam client shows it: what their account hides stays hidden, unlisted items never come. */
async function search(q: WorkshopQuery): Promise<{ total: number; items: WorkshopItem[]; last: boolean }> {
  const client = steamworks.init(APP_ID)
  // ISteamUGC query types: 11 by text, 12 by subscribers, 19 by last update. "Best match" of no words would be nothing.
  const type = q.order === 'updated' ? 19 : q.order === 'subscribers' || !q.text ? 12 : 11
  const r = await client.workshop.getAllItems(q.page, type, 2, APP_ID, APP_ID, {
    includeLongDescription: true, ...(q.text ? { searchText: q.text } : {}), ...(q.kind ? { requiredTags: [q.kind] } : {})
  })
  const items = r.items.filter((i) => !!i && !!i.title && !i.banned).map((x) => {
    const i = x!
    return {
      id: String(i.publishedFileId), title: i.title, description: i.description, updated: new Date(i.timeUpdated * 1000).toISOString().slice(0, 10),
      subscribers: Number(i.statistics.numSubscriptions ?? 0), up: i.numUpvotes, down: i.numDownvotes, needs: i.numChildren, tags: i.tags.filter(Boolean),
      ...(i.previewUrl?.startsWith('https://') ? { picture: i.previewUrl } : {})
    }
  })
  return { total: r.totalResults, items, last: r.returnedResults === 0 || q.page * WORKSHOP_PAGE >= r.totalResults }
}

process.parentPort.once('message', async (e) => {
  const valid = (list: unknown) => ((list ?? []) as unknown[]).filter((x): x is string => typeof x === 'string' && /^\d{6,12}$/.test(x))
  try {
    if (e.data?.search) post({ type: 'found', ...(await search(e.data.search as WorkshopQuery)) })
    else if (e.data?.details) post({ type: 'details', items: await details(valid(e.data.details)) })
    else post({ type: 'done', results: e.data?.remove ? await remove(valid(e.data.remove)) : await run(valid(e.data?.ids)) })
  } catch (err) {
    // Typical causes: Steam not running, or the account does not own the game.
    post({ type: 'error', message: (err as Error).message })
  }
  process.exit(0)
})
