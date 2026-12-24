/**
 * Co-op test (alpha): the results of players who test a story mod together. A maintainer shares a playset under "Play with friends" as a
 * test (friends.js, `test`); everyone who joined with its code can send what their app wrote down and three answers. Kept in D1
 * (`coop_results`) under the code only, readable by the app that made the code; gone with the code.
 *
 *   POST /coop/send      a player's app: the log of the campaign (gzip, base64) and the answers; sent again it replaces the earlier one
 *   POST /coop/results   the test's host: who sent what, without the logs
 *   POST /coop/log       the test's host: one log
 */

import { FriendsError, load, normCode, unpacked, UnknownCode } from './friends.js'

const MAX_LOG = 850_000 // base64 of the app's own limit; a D1 value may have 2 MB
const MAX_RESULTS = 40 // per code
const MAX_RUNS = 4 // campaigns per tester and code; the oldest makes room for a new one
const MAX_ALL = 150_000_000 // all logs together: the database has 500 MB for everything the relay keeps
const int = (v, max) => (Number.isInteger(v) && v >= 0 && v <= max ? v : 0)
const one = (v, of) => (of.includes(v) ? v : of[0])
const text = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').trim().slice(0, max) : '')

async function test(env, b) {
  const code = normCode(b.code)
  const s = code && (await load(env, code))
  if (!s) throw new UnknownCode()
  if (!unpacked(s.list).test) throw new FriendsError('This code is not for a co-op test.')
  return { code, s }
}

export async function send(request, env, { hash, str }) {
  const b = await request.json()
  const { code, s } = await test(env, b)
  const who = await hash(env, str(b.installId, 64, 'installId'))
  if (s.owner !== who && !(await env.STATS.prepare('SELECT 1 FROM friend_members WHERE code = ? AND who = ?').bind(code, who).first())) throw new FriendsError('Join the test with its code first.')
  const run = String(b.run ?? '')
  if (!/^\d{1,12}$/.test(run)) throw new FriendsError('The result names no campaign.')
  if (typeof b.log !== 'string' || !/^H4sI[A-Za-z0-9+/]+=*$/.test(b.log)) throw new FriendsError('The log is missing.')
  if (b.log.length > MAX_LOG) throw new FriendsError('The log is too long.')
  const a = b.answers ?? {}
  const meta = {
    app: text(b.app, 20), game: text(b.game, 20), patch: /^[0-9a-f]{16}$/.test(b.patch) ? b.patch : undefined,
    turns: int(b.turns, 1000), scenes: int(b.scenes, 10000), battles: int(b.battles, 10000), loaded: b.loaded === true,
    answers: { sync: one(a.sync, ['never', 'some', 'often']), scenes: one(a.scenes, ['yes', 'missing', 'no']), crash: a.crash === true, notes: text(a.notes, 1500) || undefined }
  }
  const again = await env.STATS.prepare('SELECT id FROM coop_results WHERE code = ? AND run = ? AND who = ?').bind(code, run, who).first()
  if (!again && ((await env.STATS.prepare('SELECT COUNT(*) AS n FROM coop_results WHERE code = ? AND who <> ?').bind(code, who).first())?.n ?? 0) >= MAX_RESULTS) throw new FriendsError('This test has enough results.')
  if (((await env.STATS.prepare('SELECT SUM(LENGTH(log)) AS n FROM coop_results').first())?.n ?? 0) + b.log.length > MAX_ALL) throw new FriendsError('There is no room for more results right now. Try again in a few days.')
  if (!again) {
    const { results: own } = await env.STATS.prepare('SELECT id FROM coop_results WHERE code = ? AND who = ? ORDER BY id DESC').bind(code, who).all()
    for (const r of own.slice(MAX_RUNS - 1)) await env.STATS.prepare('DELETE FROM coop_results WHERE id = ?').bind(r.id).run()
  }
  const at = new Date().toISOString()
  await env.STATS.batch([
    again
      ? env.STATS.prepare('UPDATE coop_results SET story = ?, at = ?, meta = ?, log = ? WHERE id = ?').bind(b.story === true ? 1 : 0, at, JSON.stringify(meta), b.log, again.id)
      : env.STATS.prepare('INSERT INTO coop_results (code, run, who, story, at, meta, log) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(code, run, who, b.story === true ? 1 : 0, at, JSON.stringify(meta), b.log),
    env.STATS.prepare('UPDATE friends SET seen = ? WHERE code = ?').bind(Date.now(), code)
  ])
  return { ok: true, message: 'Sent.' }
}

async function hosted(env, b, { hash, str }) {
  const { code, s } = await test(env, b)
  if (s.owner !== (await hash(env, str(b.installId, 64, 'installId')))) throw new FriendsError('Only the app that made this code can read its results.')
  return code
}

export async function results(request, env, tools) {
  const code = await hosted(env, await request.json(), tools)
  const { results: rows } = await env.STATS.prepare('SELECT id, run, story, at, meta FROM coop_results WHERE code = ? ORDER BY id').bind(code).all()
  return { ok: true, results: rows.map((r) => ({ id: r.id, run: r.run, story: !!r.story, at: r.at, ...JSON.parse(r.meta) })) }
}

export async function log(request, env, tools) {
  const b = await request.json()
  const code = await hosted(env, b, tools)
  const r = await env.STATS.prepare('SELECT log FROM coop_results WHERE code = ? AND id = ?').bind(code, int(b.id, 1e12)).first()
  if (!r) throw new FriendsError('This result is not there any more.')
  return { ok: true, log: r.log }
}
