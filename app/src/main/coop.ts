import { appendFile, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { app } from 'electron'
import type { InstalledPack } from '@shared/api'
import { compareCoop, COOP_ACTING, foldCoopLog, COOP_LOG_MAX, COOP_PACKS, coopScript, coopSummary, coopText, mainRun, parseCoopLog, type CoopAnswers, type CoopPair, type CoopResult, type CoopSummary } from '@shared/coop'
import { RULE_COPY_PREFIX } from '@shared/repair'
import { cachedPackIndex, readPackFiles } from './pack'
import { buildPack } from './repair'
import { readJson, writeJson } from './store'
import recorder from './coop/recorder.lua?raw'
import storyLua from './coop/story.lua?raw'

/**
 * The co-op test (alpha, shared/coop.ts): before a start the scripts of the story mods are written once more for two players, from the
 * player's own packs, into one pack on top, together with the script that writes down what the mods do. No mod's file is changed. The same
 * packs give the same bytes, so both players have the same file in the game's lobby.
 */

export const COOP_FOLDER = 'wh3lmm_coop'
export const COOP_FILE = '!!!wh3lmm_coop.pack'
const LOG = 'wh3lmm_coop.log'
const lua = (s: string) => Buffer.from(s.replace(/\r\n/g, '\n'), 'latin1')

const fingerprint = (b: Buffer) => createHash('sha256').update(b).digest('hex').slice(0, 16)
export interface CoopPack { pack: Buffer; scripts: number; places: number; sha: string }

/**
 * The pack for a list (highest priority first). Which scripts are the story mods' is told by their packs' names; what is rewritten is the copy the
 * game would load, also when a rule, a repair or another mod brings it.
 */
export async function makeCoop(packs: InstalledPack[]): Promise<CoopPack | null> {
  const winner = new Map<string, InstalledPack>()
  const story = new Set<string>()
  const acting = new Set<string>()
  for (const p of packs) {
    const name = p.file.startsWith(RULE_COPY_PREFIX) ? p.file.slice(RULE_COPY_PREFIX.length) : p.file // a rule's copy of the pack counts as the pack
    const theirs = COOP_PACKS.test(name)
    for (const { path } of (await cachedPackIndex(p.path)).files) {
      if (!path.startsWith('script/campaign/') || !path.endsWith('.lua')) continue
      if (!winner.has(path)) winner.set(path, p)
      if (theirs) story.add(path)
      if (COOP_ACTING.test(name)) acting.add(path)
    }
  }
  const files: { path: string; data: Buffer }[] = []
  let places = 0
  for (const p of packs) {
    const want = new Set([...story].filter((path) => winner.get(path) === p))
    if (want.size) for (const f of await readPackFiles(p.path, (x) => want.has(x))) {
      if (!f.data) throw new Error(`A script of ${p.file} could not be read.`)
      const r = coopScript(f.path, f.data.toString('latin1'), acting.has(f.path))
      if (!r) continue
      files.push({ path: f.path, data: Buffer.from(r.text, 'latin1') })
      places += r.places
    }
  }
  if (!files.length) return null
  files.push({ path: 'script/campaign/mod/!!!!!!wh3lmm_coop_story.lua', data: lua(storyLua) }, { path: 'script/campaign/mod/!!!!!!wh3lmm_coop_zrecorder.lua', data: lua(recorder) })
  files.sort((a, b) => (a.path < b.path ? -1 : 1))
  const pack = buildPack(files)
  return { pack, scripts: files.length - 2, places, sha: fingerprint(pack) }
}

/** Before a start: the co-op pack on top of the list. */
export async function withCoop(packs: InstalledPack[], gamePath: string): Promise<InstalledPack[]> {
  const made = await makeCoop(packs)
  if (!made) throw new Error('This playset has none of the story mods the co-op test is for.')
  const dir = join(gamePath, COOP_FOLDER)
  await mkdir(dir, { recursive: true })
  const path = join(dir, COOP_FILE)
  await writeFile(path, made.pack)
  return [{ file: COOP_FILE, source: 'workshop', path, size: made.pack.length, mtime: (await stat(path)).mtimeMs }, ...packs]
}

// ——— What was written down ———

const codeKey = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '')
const kept = (code: string) => join(app.getPath('userData'), 'coop', `${codeKey(code)}.log`)

/** Takes the game's log over into the app's own folder, for the test it was started with. */
export async function takeCoopLog(gamePath: string | null): Promise<void> {
  const { code } = await readJson<{ code?: string }>('coop.json', {})
  if (!gamePath || !code) return
  // Renamed first: what the game writes from now on goes into a new file, so nothing is lost or taken twice. While it writes, it is left for next time.
  const taken = join(gamePath, `${LOG}.taken`)
  if (!(await stat(taken).catch(() => null)) && !(await rename(join(gamePath, LOG), taken).then(() => true, () => false))) return
  const text = await readFile(taken)
  await mkdir(join(app.getPath('userData'), 'coop'), { recursive: true })
  await appendFile(kept(code), text)
  await rm(taken, { force: true })
}

/** A start for a test: what an earlier one left in the game folder belongs to the test before. The pack's fingerprint goes along with the result. */
export async function startCoop(gamePath: string, code: string): Promise<void> {
  await takeCoopLog(gamePath)
  await rm(join(gamePath, LOG), { force: true })
  await rm(join(gamePath, `${LOG}.taken`), { force: true })
  const pack = await readFile(join(gamePath, COOP_FOLDER, COOP_FILE)).catch(() => null)
  await writeJson('coop.json', { code, ...(pack ? { patch: fingerprint(pack) } : {}) })
}

const sessionsOf = async (code: string) => parseCoopLog(await readFile(kept(code), 'latin1').catch(() => ''))
export const coopPlayed = async (code: string): Promise<CoopSummary | null> => coopSummary(await sessionsOf(code))

/** The log as it is sent: the campaign that was played, nothing else of the file. */
export async function coopLog(code: string): Promise<string> {
  const text = await readFile(kept(code), 'latin1').catch(() => '')
  const run = mainRun(parseCoopLog(text))[0]?.run
  const out: string[] = []
  let on = false
  for (const l of text.split(/\r?\n/)) {
    if (l.startsWith('H\t')) on = l.split('\t')[1] === run
    if (on && l) out.push(l)
  }
  return foldCoopLog(out.join('\n'))
}

type Call = (path: string, body: object) => Promise<{ ok: boolean; message: string; [k: string]: unknown }>

export async function sendCoop(call: Call, code: string, answers: CoopAnswers, more: { app: string; game?: string; installId: string }): Promise<{ ok: boolean; message: string }> {
  const s = await coopPlayed(code)
  if (!s) return { ok: false, message: 'Nothing was written down yet. The log starts with a co-op campaign.' }
  const log = gzipSync(Buffer.from(await coopLog(code), 'latin1'))
  if (log.length > COOP_LOG_MAX) return { ok: false, message: 'The log is too long to send.' }
  const last = await readJson<{ code?: string; patch?: string }>('coop.json', {})
  return call('/coop/send', { code, ...(last.code === code ? { patch: last.patch } : {}), run: s.run, story: s.story, turns: s.turns, scenes: s.scenes, battles: s.battles, loaded: s.loaded, answers, log: log.toString('base64'), ...more })
}

/** One PC's log from the relay. */
export async function oneLog(call: Call, code: string, installId: string, id: number): Promise<string | null> {
  const l = await call('/coop/log', { code, installId, id })
  return l.ok ? gunzipSync(Buffer.from(String(l.log), 'base64'), { maxOutputLength: 200_000_000 }).toString('latin1') : null
}

/** The results of a test for the one who made its code: both PCs of a campaign next to each other. */
export async function coopResults(call: Call, code: string, installId: string): Promise<{ ok: boolean; message: string; pairs: CoopPair[] }> {
  const r = await call('/coop/results', { code, installId })
  if (!r.ok) return { ok: false, message: r.message, pairs: [] }
  const all = (r.results ?? []) as (CoopResult & { id: number })[]
  const pairs: CoopPair[] = []
  for (const run of [...new Set(all.map((x) => x.run))]) {
    const here = all.filter((x) => x.run === run)
    const mine = here.find((x) => x.story), other = here.find((x) => x !== mine)
    const pair: CoopPair = { code, run, at: here.map((x) => x.at).sort().pop()!, ...(mine ? { story: mine } : {}), ...(other ? { other } : {}) }
    if (mine && other) {
      // A log that cannot be read spoils only its own pair.
      const logs = await Promise.all([mine, other].map(async (x) => { const l = await oneLog(call, code, installId, (x as { id: number }).id).catch(() => null); return l === null ? null : parseCoopLog(l) }))
      if (logs[0] && logs[1]) { pair.comparison = compareCoop(logs[0], logs[1]); pair.text = coopText(pair.comparison) }
    }
    pairs.push(pair)
  }
  return { ok: true, message: '', pairs: pairs.sort((a, b) => (a.at < b.at ? 1 : -1)) }
}
