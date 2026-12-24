/**
 * Co-op test (alpha): Alarielle's story for two players. The story mods ask the game for "the player's faction", which has no answer in a
 * co-op campaign, so their stories never start there. The app loads copies of their scripts that ask for the player whose story it is
 * (main/coop.ts, made from the player's own packs), and a script that writes down what the mods do. The logs of both PCs are compared here.
 */

/** The mods whose scripts are rewritten: the ones of Alarielle's list that ask for the player or trigger scenes. */
export const COOP_PACKS = /^(kerb_|!!li_progression_framework|li_(katarin|miaoying|morathi)_progression|@n_Slaanesh|corrupted_landmarks|MiaoYingCorrupted_Compendium|@@Compendium_Play_as_Azazel)/i

/** The game's own files that a mod brings along know co-op. */
const OWN_GAME = /worldroots\.lua$/i
/** A button only for the player in front of this PC. */
const LOCAL = new Set(['upgrade_datas_alarielle.lua'])

/** The script with its comments blanked, every other character at its place. */
export const withoutComments = (s: string): string =>
  s.replace(/--\[(=*)\[[\s\S]*?\]\1\]/g, (m) => m.replace(/[^\n]/g, ' ')).replace(/--[^\n]*/g, (m) => ' '.repeat(m.length))

/** A story mod's script for co-op, or null when nothing in it needs a change. `s` holds the file's bytes one to one (latin1). */
export function coopScript(path: string, s: string): { text: string; places: number } | null {
  const base = path.split('/').pop()!.toLowerCase()
  if (!path.startsWith('script/campaign/') || OWN_GAME.test(base)) return null
  const code = withoutComments(s)
  const at: [number, number, string][] = []
  for (const m of code.matchAll(/cm\s*:\s*get_local_faction(_name)?\s*\(\s*(true)?\s*\)/g)) {
    if (LOCAL.has(base)) { if (!m[2]) at.push([m.index, m[0].length, `cm:get_local_faction${m[1] ?? ''}(true)`]); continue }
    if (m[1] && m[2]) continue // asked for on purpose: a camera, a button
    at.push([m.index, m[0].length, m[1] ? 'wh3lmm_story_faction_name()' : 'wh3lmm_story_faction()'])
  }
  if (path.startsWith('script/campaign/mod/')) for (const m of code.matchAll(/cm\s*:\s*trigger_dilemma\s*\(/g)) at.push([m.index, m[0].length, 'wh3lmm_trigger_dilemma('])
  // The upgrade button: only the PC on which it was clicked gave the new unit.
  if (base === 'upgrade_button_alarielle.lua') {
    const i = code.indexOf('CampaignUI.TriggerCampaignScriptEvent(character:faction():command_queue_index(), upgrade_unit);')
    if (i >= 0) at.push([i, 0, 'if cm:is_multiplayer() then wh3lmm_send_upgrade(character, upgrade_unit, experience) return end '])
  }
  if (!at.length) return null
  let text = s
  for (const [i, n, x] of at.sort((a, b) => b[0] - a[0])) text = text.slice(0, i) + x + text.slice(i + n)
  return { text, places: at.length }
}

// ——— The log ———

export interface CoopLine { turn: number; kind: 'C' | 'D' | 'I' | 'N' | 'B' | 'S' | 'E'; at?: string; what: string }
/** One stretch of play on one PC: from starting or loading the campaign to leaving it. */
export interface CoopSession { run: string; start: 'new' | 'load'; turn: number; local: string; humans: string[]; story: string; lines: CoopLine[] }

export function parseCoopLog(text: string): CoopSession[] {
  const out: CoopSession[] = []
  for (const l of text.split(/\r?\n/)) {
    const [k, ...f] = l.split('\t')
    if (k === 'H' && f.length >= 6) { out.push({ run: f[0], start: f[1] === 'new' ? 'new' : 'load', turn: +f[2] || 0, local: f[3], humans: f[4].split(',').filter(Boolean), story: f[5], lines: [] }); continue }
    const s = out[out.length - 1]
    const turn = Number(f[0])
    if (!s || !Number.isInteger(turn)) continue
    if ((k === 'C' || k === 'E') && f.length >= 3) s.lines.push({ turn, kind: k, at: f[1], what: f.slice(2).join(' ') })
    else if ((k === 'D' || k === 'I' || k === 'N') && f.length >= 3) s.lines.push({ turn, kind: k, what: f.slice(1).join(' ') })
    else if ((k === 'B' || k === 'S') && f.length >= 2) s.lines.push({ turn, kind: k, what: f[1] })
  }
  return out
}

/** The campaign a log is about: the one played longest (a first try may have been left at once). */
export function mainRun(sessions: CoopSession[]): CoopSession[] {
  const n = new Map<string, number>()
  for (const s of sessions) n.set(s.run, (n.get(s.run) ?? 0) + s.lines.length + 1)
  const best = [...n].sort((a, b) => b[1] - a[1])[0]?.[0]
  return sessions.filter((s) => s.run === best)
}

export interface CoopSummary { run: string; turns: number; scenes: number; battles: number; loaded: boolean; story: boolean; errors: number }
export const COOP_TURNS = 10

/** What was played, for the list of things to do. */
export function coopSummary(sessions: CoopSession[]): CoopSummary | null {
  const mine = mainRun(sessions)
  if (!mine.length) return null
  const lines = mine.flatMap((s) => s.lines)
  const first = Math.min(...mine.map((s) => s.turn))
  const last = lines.reduce((m, l) => Math.max(m, l.turn), first)
  return {
    run: mine[0].run,
    turns: last - first, // finished ones
    // answered scenes of the player whose story it is, seen on both PCs
    scenes: lines.filter((l) => l.kind === 'D' && l.what.startsWith(`${mine[0].story} `)).length,
    battles: lines.filter((l) => l.kind === 'B' && l.what === 'fought').length,
    loaded: mine.some((s) => s.start === 'load'),
    story: mine.some((s) => s.local === s.story),
    errors: lines.filter((l) => l.kind === 'E').length
  }
}

export interface CoopDifference {
  turn: number
  /** The script of the mod and its line, when a mod's command is what differs. */
  at?: string
  /** On which PC only; 'both' when both have it with other values. */
  only: 'a' | 'b' | 'both'
  what: string
  other?: string
  /** The last thing that was the same on both. */
  before?: string
}
export interface CoopComparison { sameRun: boolean; same: number; turns: { turn: number; state: 'same' | 'differs' | 'after' }[]; first?: CoopDifference }

const words = (l: CoopLine) => (l.kind === 'C' ? `${l.at} ${l.what}` : l.kind === 'S' ? `state of the factions` : `${{ D: 'answered', I: 'scene', N: 'event', B: 'battle', E: 'script error' }[l.kind]} ${l.what}`)
// Errors and the moment a scene is shown belong to one PC alone; everything else is the campaign's and must be the same.
const counts = (l: CoopLine) => l.kind !== 'E' && l.kind !== 'I'
const keyOf = (l: CoopLine) => `${l.turn} ${l.kind} ${l.at ?? ''} ${l.what}`

function stateDifference(a: string, b: string): { what: string; other: string } {
  const m = new Map(b.split(';').map((x) => [x.slice(0, x.indexOf('=')), x]))
  const names = 'treasury/regions/armies/units'
  for (const x of a.split(';')) {
    const y = m.get(x.slice(0, x.indexOf('=')))
    if (y !== x) return { what: `${x} (${names})`, other: y ?? 'no such faction' }
  }
  const seen = new Set(a.split(';').map((x) => x.slice(0, x.indexOf('='))))
  return { what: 'no such faction', other: [...m].find(([k]) => !seen.has(k))?.[1] ?? '' }
}

/**
 * Two stretches of play, turn by turn: the first thing only one PC has or that has other values there, or null. The order within a turn does
 * not count: a scene answered a moment earlier puts what a script does a few seconds later behind it, on one PC as on the other (seen in the
 * game, 2026-12-24). In the last turn of a log, what comes after the last thing both have is only where that log ends.
 */
function firstDifference(a: CoopLine[], b: CoopLine[]): { same: number; diff: CoopDifference | null } {
  const turnsOf = (l: CoopLine[]) => l.reduce((m, x) => m.set(x.turn, [...(m.get(x.turn) ?? []), x]), new Map<number, CoopLine[]>())
  const ta = turnsOf(a), tb = turnsOf(b)
  const endA = a[a.length - 1]?.turn ?? 0, endB = b[b.length - 1]?.turn ?? 0
  let same = 0
  for (const turn of [...new Set([...ta.keys(), ...tb.keys()])].sort((x, y) => x - y)) {
    if (turn > Math.min(endA, endB)) break
    const la = ta.get(turn) ?? [], lb = tb.get(turn) ?? []
    // Which lines have a counterpart on the other PC.
    const left = new Map<string, number[]>()
    lb.forEach((l, i) => left.set(keyOf(l), [...(left.get(keyOf(l)) ?? []), i]))
    const okB = new Set<number>()
    const okA = new Set(la.flatMap((l, i) => { const j = left.get(keyOf(l))?.shift(); if (j === undefined) return []; okB.add(j); return [i] }))
    const lone = (l: CoopLine[], ok: Set<number>, otherEnds: boolean) => {
      const until = otherEnds ? Math.max(-1, ...ok) : l.length
      return l.flatMap((x, i) => (ok.has(i) || i > until ? [] : [{ x, i }]))
    }
    const onlyA = lone(la, okA, turn === endB), onlyB = lone(lb, okB, turn === endA)
    const first = [onlyA[0] && { ...onlyA[0], pc: 'a' as const }, onlyB[0] && { ...onlyB[0], pc: 'b' as const }].filter((x) => !!x).sort((x, y) => x.i - y.i)[0]
    if (!first) { same += okA.size; continue }
    const { x, i, pc } = first
    const mine = pc === 'a' ? la : lb, ok = pc === 'a' ? okA : okB
    const before = mine.slice(0, i).findLast((_, k) => ok.has(k))
    const base = { turn, ...(x.at ? { at: x.at } : {}), ...(before ? { before: words(before) } : {}) }
    same += [...ok].filter((k) => k < i).length
    // The same place in the script (or the state of the factions) with other values there.
    const twin = (pc === 'a' ? onlyB : onlyA).find((o) => o.x.kind === x.kind && o.x.at === x.at && (x.kind !== 'C' || o.x.what.split('(')[0] === x.what.split('(')[0]))?.x
    if (!twin) return { same, diff: { ...base, only: pc, what: x.what } }
    const [va, vb] = pc === 'a' ? [x.what, twin.what] : [twin.what, x.what]
    return { same, diff: { ...base, only: 'both', ...(x.kind === 'S' ? stateDifference(va, vb) : { what: va, other: vb }) } }
  }
  return { same, diff: null }
}

/** The logs of both PCs: up to which turn the campaign was the same, and what was the first thing that was not. */
export function compareCoop(a: CoopSession[], b: CoopSession[]): CoopComparison {
  const x = mainRun(a)
  const y = b.filter((s) => s.run === x[0]?.run)
  if (!x.length || !y.length) return { sameRun: false, same: 0, turns: [] }
  let same = 0
  let first: CoopDifference | undefined
  for (let i = 0; i < Math.min(x.length, y.length) && !first; i++) {
    // Loaded at another turn: one of them started the game once more alone. Compared no further.
    if (x[i].turn !== y[i].turn || x[i].start !== y[i].start) break
    const la = x[i].lines.filter(counts), lb = y[i].lines.filter(counts)
    const d = firstDifference(la, lb)
    same += d.same
    first = d.diff ?? undefined
  }
  const last = Math.max(...[...x, ...y].flatMap((s) => [s.turn, ...s.lines.map((l) => l.turn)]))
  const from = Math.min(x[0].turn, y[0].turn)
  const turns = Array.from({ length: last - from + 1 }, (_, i) => {
    const turn = from + i
    return { turn, state: !first || turn < first.turn ? ('same' as const) : turn === first.turn ? ('differs' as const) : ('after' as const) }
  })
  return { sameRun: true, same, turns, ...(first ? { first } : {}) }
}

/** The comparison as text, for whoever fixes it. */
export function coopText(c: CoopComparison): string {
  if (!c.sameRun) return 'The two results are not from the same campaign.'
  const d = c.first
  if (!d) return `The same on both PCs up to turn ${c.turns[c.turns.length - 1]?.turn}: ${c.same} commands and states.`
  return [
    `First difference in turn ${d.turn}, after ${c.same} that were the same.`,
    ...(d.at ? [d.at] : []),
    d.only === 'both' ? `Alarielle's PC: ${d.what}${d.other !== undefined ? `\nThe other PC: ${d.other}` : ''}` : `Only on ${d.only === 'a' ? "Alarielle's PC" : 'the other PC'}: ${d.what}`,
    ...(d.before ? [`Before it, the same on both: ${d.before}`] : [])
  ].join('\n')
}

/** What the players say after the game. */
export interface CoopAnswers { sync: 'never' | 'some' | 'often'; scenes: 'yes' | 'missing' | 'no'; crash: boolean; notes?: string }
/** One PC's result as the relay keeps it (relay/coop.js). */
export interface CoopResult { run: string; story: boolean; at: string; app?: string; game?: string; patch?: string; turns: number; scenes: number; battles: number; loaded: boolean; answers: CoopAnswers }
/** The biggest log that is sent (packed, before base64). */
export const COOP_LOG_MAX = 900_000
/** Both PCs of one campaign, for the one who made the test's code. */
export interface CoopPair { code: string; run: string; at: string; story?: CoopResult; other?: CoopResult; text?: string; comparison?: CoopComparison }
