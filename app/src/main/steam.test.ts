import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, expect, it, vi } from 'vitest'

const saved = vi.hoisted(() => new Map<string, unknown>())
vi.mock('./store', () => ({ readJson: async (n: string, f: unknown) => saved.get(n) ?? f, writeJson: async (n: string, v: unknown) => { saved.set(n, v) } }))
vi.mock('electron', () => ({ app: { getPath: () => '' }, utilityProcess: {} }))
import { STEAM_KEPT } from '@shared/workshop'
import { itemFolder, redownloadWorkshop, subscribeLeftovers } from './steam'

let dir = ''
beforeEach(async () => { saved.clear(); dir = await mkdtemp(join(tmpdir(), 'steam-')) })
const item = async (id: string) => { await mkdir(join(dir, id)); await writeFile(join(dir, id, 'x.pack'), 'changed'); await writeFile(join(dir, id, 'x.pack.bak'), '') }
const folder = (id: string) => join(dir, id)
type Msg = { ids: string[] } | { remove: string[] }
/** Steam as it is: the files go only a moment after the process that unsubscribed has ended. */
const steam = (o: { keeps?: string[]; hidden?: string[] } = {}) => {
  const calls: Msg[] = []
  const call = async (m: Msg) => {
    calls.push(m)
    if ('remove' in m) {
      const ok = m.remove.filter((id) => !o.hidden?.includes(id))
      setTimeout(() => void Promise.all(ok.filter((id) => !o.keeps?.includes(id)).map((id) => rm(join(dir, id, 'x.pack'), { force: true }))), 60)
      return { ok: true, results: m.remove.map((id) => (ok.includes(id) ? { id, status: 'removed' } : { id, status: 'failed', error: 'hidden' })) }
    }
    const there = await Promise.all(m.ids.map((id) => readdir(join(dir, id)).then((f) => f.includes('x.pack'))))
    return { ok: true, results: m.ids.map((id, i) => ({ id, status: 'installed', was: there[i] })) }
  }
  return { calls, call: call as never }
}
const sender = { send: () => {} } as never

it('subscribes again only when the old packs are gone', async () => {
  await item('111111')
  const s = steam()
  const r = await redownloadWorkshop(['111111'], folder, sender, s.call, 3000)
  expect(s.calls).toEqual([{ remove: ['111111'] }, { ids: ['111111'] }])
  expect(r.results).toEqual([{ id: '111111', status: 'installed', was: false }])
})
it('says so when Steam keeps them, and subscribes again all the same', async () => {
  await item('111111'); await item('222222')
  const s = steam({ keeps: ['222222'] })
  const r = await redownloadWorkshop(['111111', '222222'], folder, sender, s.call, 400)
  expect(s.calls[1]).toEqual({ ids: ['111111', '222222'] })
  expect(r.results).toEqual([{ id: '111111', status: 'installed', was: false }, { id: '222222', status: 'failed', error: STEAM_KEPT }])
})
it('leaves an item alone that could not be subscribed again', async () => {
  await item('333333')
  const s = steam({ hidden: ['333333'] })
  expect((await redownloadWorkshop(['333333'], folder, sender, s.call, 400)).results).toEqual([{ id: '333333', status: 'failed', error: 'hidden' }])
  expect(s.calls).toHaveLength(1)
})
it('remembers what it unsubscribed until it is subscribed again, also over a restart', async () => {
  await item('111111'); await item('222222')
  const s = steam({ hidden: ['222222'] })
  const dies = (async (m: Msg) => ('remove' in m ? (s.call as (m: Msg) => Promise<unknown>)(m) : { ok: false, message: 'Steam is not running', results: [] })) as never
  expect((await redownloadWorkshop(['111111', '222222'], folder, sender, dies, 400)).ok).toBe(false)
  expect(saved.get('steam-owed.json')).toEqual(['111111']) // the hidden one was never unsubscribed
  await subscribeLeftovers(dies)
  expect(saved.get('steam-owed.json')).toEqual(['111111'])
  await subscribeLeftovers(s.call)
  expect(s.calls.at(-1)).toEqual({ ids: ['111111'] })
  expect(saved.get('steam-owed.json')).toEqual([])
  await redownloadWorkshop(['111111'], folder, sender, s.call, 400)
  expect(saved.get('steam-owed.json')).toEqual([])
})
it('finds the folder of an item', () => {
  expect(itemFolder([{ path: join('a', '1', 'x.pack'), source: 'data', steamId: '1' }, { path: join('b', '1', 'x.pack'), source: 'workshop', steamId: '1' }])('1')).toBe(join('b', '1'))
})
