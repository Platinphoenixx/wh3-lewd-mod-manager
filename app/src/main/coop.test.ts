import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { InstalledPack } from '@shared/api'

const user = mkdtempSync(join(tmpdir(), 'wh3coop-'))
vi.mock('electron', () => ({ app: { getPath: () => user } }))
import { COOP_FILE, coopLog, coopPlayed, coopResults, makeCoop, sendCoop, startCoop, takeCoopLog, withCoop } from './coop'
import { COOP_ACTS } from '@shared/coop'
import { RULE_COPY_PREFIX } from '@shared/repair'
import { readPackFiles } from './pack'
import { buildPack } from './repair'

const M = 'script/campaign/mod/'
const put = (dir: string, file: string, files: Record<string, string>): InstalledPack => {
  const path = join(dir, file)
  writeFileSync(path, buildPack(Object.entries(files).map(([p, d]) => ({ path: p, data: Buffer.from(d) }))))
  return { file, path, source: 'workshop', size: statSync(path).size, mtime: 1 } as InstalledPack
}
const game = join(user, 'game')
let atb: InstalledPack, over: InstalledPack, other: InstalledPack
beforeAll(async () => {
  await mkdir(game, { recursive: true })
  atb = put(user, 'kerb_Alarielle_Temptations_Bloom_steam.pack', { [`${M}a.lua`]: 'local n = cm:get_local_faction_name()', [`${M}b.lua`]: 'cm:trigger_dilemma(n, "x")', [`${M}c.lua`]: 'local x = 1', 'db/x_tables/a': '1' })
  over = put(user, 'overwrites.pack', { [`${M}b.lua`]: 'cm:trigger_dilemma(n, "mine")' })
  other = put(user, 'some_other.pack', { [`${M}z.lua`]: 'cm:get_local_faction_name()' })
})
const texts = async (p: string) => Object.fromEntries((await readPackFiles(p, () => true)).map((f) => [f.path.split('/').pop(), f.data!.toString()]))

describe('the co-op pack', () => {
  it('holds only the story mods\' changed scripts and the app\'s own two, the same bytes every time', async () => {
    const m = (await makeCoop([atb, other]))!
    expect(m).toMatchObject({ scripts: 2, places: 2 })
    expect((await makeCoop([other, atb]))!.pack.equals(m.pack)).toBe(true)
    const list = await withCoop([atb, other], game)
    expect(list.map((p) => p.file)).toEqual([COOP_FILE, atb.file, other.file])
    const t = await texts(list[0].path)
    expect(Object.keys(t).sort()).toEqual(['!!!!!!wh3lmm_coop_story.lua', '!!!!!!wh3lmm_coop_zrecorder.lua', 'a.lua', 'b.lua'])
    expect(t['a.lua']).toBe('local n = wh3lmm_story_faction_name()')
  })
  it('rewrites the copy the game would load, also from a rule or another mod', async () => {
    const list = await withCoop([over, atb], game)
    expect((await texts(list[0].path))['b.lua']).toBe('wh3lmm_trigger_dilemma(n, "mine")')
    const copy = put(user, RULE_COPY_PREFIX + 'kerb_Alarielle_Temptations_Bloom_steam.pack', { [`${M}a.lua`]: 'cm:get_local_faction_name()' })
    expect((await makeCoop([copy, other]))).toMatchObject({ scripts: 1, places: 1 })
  })
  it('protects the other player in a story mod\'s script, whoever brings it', async () => {
    const start = put(user, "kerb_Azazel's_Realm_steam.pack", { [`${M}s.lua`]: 'cm:treasury_mod("x", 1)' })
    const by = put(user, 'their_copy.pack', { [`${M}s.lua`]: 'cm:treasury_mod("x", 2)' })
    const lazy = put(user, 'li_katarin_progression_workshop.pack', { [`${M}l.lua`]: 'cm:treasury_mod("x", 1) cm:trigger_dilemma(n, "y")' })
    const t = await texts((await withCoop([by, start, lazy], game))[0].path)
    expect([t['s.lua'], t['l.lua']]).toEqual(['wh3lmm_cm:treasury_mod("x", 2)', 'cm:treasury_mod("x", 1) wh3lmm_trigger_dilemma(n, "y")'])
  })
  it('has a rule in the script for every command it replaces', () => {
    const lua = readFileSync('src/main/coop/story.lua', 'utf8')
    const known = new Set([...lua.matchAll(/acts\((?:\[\[([\s\S]*?)\]\]|"(\w+)")/g)].flatMap((m) => (m[1] ?? m[2]).split(/\s+/)))
    expect([...known].sort()).toEqual([...COOP_ACTS].sort())
  })
  it('says so when the list has none of the story mods', async () => {
    expect(await makeCoop([other])).toBeNull()
    await expect(withCoop([other], game)).rejects.toThrow(/none of the story mods/)
  })
})

describe('the log', () => {
  const log = join(game, 'wh3lmm_coop.log')
  const H = (run: string, start = 'new', turn = 1) => `H\t${run}\t${start}\t${turn}\tavelorn\tavelorn,miao\tavelorn`
  const read = <T,>(f: string): T => JSON.parse(readFileSync(join(user, f), 'utf8')) as T
  it('is taken over for the test it was started for, session by session', async () => {
    writeFileSync(log, 'H\t1\tnew\t1\tx\tx,y\tx\n') // from something else: not of this test
    await startCoop(game, 'K7PQ-M2XD')
    expect(read<{ code: string }>('coop.json').code).toBe('K7PQ-M2XD')
    expect(await coopPlayed('K7PQ-M2XD')).toBeNull()
    writeFileSync(log, `${H('5')}\nS\t1\ta=1/1/1/1\n${H('77')}\nD\t1\tavelorn\ts\t0\nS\t2\ta=1/1/1/1\nS\t3\ta=1/1/1/1\n`)
    await takeCoopLog(game)
    writeFileSync(log, `${H('77', 'load', 3)}\nB\t4\tfought\n`)
    await startCoop(game, 'AAAA-BBBB') // the app was closed when the game ended: taken over with the next start
    expect(await coopPlayed('k7pqm2xd')).toEqual({ run: '77', turns: 3, scenes: 1, battles: 1, loaded: true, story: true, errors: 0 })
    expect(await coopPlayed('AAAA-BBBB')).toBeNull()
    expect((await coopLog('K7PQ-M2XD')).split('\n')).toHaveLength(6) // the first try is not sent
  })
  it('is taken once, also when an earlier try stopped halfway', async () => {
    await startCoop(game, 'CCCC-DDDD')
    writeFileSync(`${log}.taken`, `${H('9')}\nS\t1\ta=1/1/1/1\n`) // renamed, then the app was closed
    writeFileSync(log, 'S\t2\ta=1/1/1/1\n')
    await takeCoopLog(game); await takeCoopLog(game); await takeCoopLog(game)
    expect((await coopLog('CCCC-DDDD')).split('\n').map((l) => l.slice(0, 3))).toEqual(['H\t9', 'S\t1', 'S\t2'])
  })
  it('goes to the relay packed, and comes back as a comparison', async () => {
    const calls: [string, Record<string, unknown>][] = []
    const answers = { sync: 'never', scenes: 'yes', crash: false } as const
    const call = async (path: string, body: object) => { calls.push([path, body as Record<string, unknown>]); return { ok: true, message: '' } }
    expect((await sendCoop(call, 'K7PQ-M2XD', answers, { app: '1', installId: 'i' })).ok).toBe(true)
    expect((await sendCoop(call, 'AAAA-BBBB', answers, { app: '1', installId: 'i' })).ok).toBe(false)
    const sent = calls[0][1] as { log: string; story: boolean }
    expect(gunzipSync(Buffer.from(sent.log, 'base64')).toString()).toBe(await coopLog('K7PQ-M2XD'))
    const meta = { run: '77', at: '2026-12-24', turns: 3, scenes: 1, battles: 1, loaded: true, answers }
    const relay = async (path: string) => path === '/coop/results'
      ? { ok: true, message: '', results: [{ ...meta, id: 1, story: false }, { ...meta, id: 2, story: true }, { ...meta, id: 3, run: '9', at: '2026-12-23', story: true }] }
      : { ok: true, message: '', log: sent.log }
    const r = await coopResults(relay, 'K7PQ-M2XD', 'host')
    expect(r.pairs.map((p) => [p.run, !!p.story, !!p.other, p.comparison?.first])).toEqual([['77', true, true, undefined], ['9', true, false, undefined]])
    expect(r.pairs[0].text).toMatch(/^The same on both PCs up to turn 4/)
    const broken = async (path: string) => (path === '/coop/log' ? { ok: true, message: '', log: 'H4sIbroken' } : relay(path))
    const b = await coopResults(broken, 'K7PQ-M2XD', 'host')
    expect([b.ok, b.pairs.length, b.pairs[0].comparison]).toEqual([true, 2, undefined])
  })
})
