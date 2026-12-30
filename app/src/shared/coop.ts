/**
 * Co-op test (alpha): Alarielle's story for two players. The story mods ask the game for "the player's faction", which has no answer in a
 * co-op campaign, so their stories never start there. The app loads copies of their scripts that ask for the player whose story it is
 * (main/coop.ts, made from the player's own packs), and a script that writes down what the mods do. The logs of both PCs are compared here.
 */

/** The mods whose scripts are rewritten: the ones of Alarielle's list that ask for the player or trigger scenes. */
export const COOP_PACKS = /^(kerb_|!!li_progression_framework|li_(katarin|miaoying|morathi)_progression|@n_Slaanesh|corrupted_landmarks|MiaoYingCorrupted_Compendium|@@Compendium_Play_as_Azazel|@Soil_Corrupted_Units_Merged|tdw_corrupted_buildings_merged)/i

/** The mods that act on the factions around their story: Alarielle, Temptation's Bloom and Azazel's Realm with what comes with them. */
export const COOP_ACTING = /^(kerb_|@n_Slaanesh)/i
/** What of the game's own commands acts on a faction, a settlement or a character (coop/story.lua has the same list with what each acts on). */
export const COOP_ACTS = [
  'force_confederation', 'force_make_vassal', 'force_declare_war', 'force_make_peace', 'force_alliance', 'force_make_trade_agreement', 'force_grant_military_access',
  'apply_dilemma_diplomatic_bonus', 'force_diplomacy', 'make_diplomacy_available', 'treasury_mod', 'faction_add_pooled_resource', 'create_force', 'create_force_with_general',
  'force_change_cai_faction_personality', 'restrict_buildings_for_faction', 'add_unit_to_faction_mercenary_pool', 'add_units_to_faction_mercenary_pool', 'transfer_region_to_faction',
  'set_region_abandoned', 'force_rebellion_in_region', 'add_building_to_settlement', 'instantly_upgrade_building_in_region', 'region_slot_instantly_dismantle_building',
  'instantly_set_settlement_primary_slot_level', 'kill_character', 'kill_character_and_commanded_unit', 'wound_character', 'add_agent_experience', 'teleport_to', 'force_add_trait',
  'force_remove_trait', 'stop_character_convalescing', 'force_reset_skills', 'spawn_unique_agent', 'force_remove_ancillary_from_faction', 'attack_region'
]
const ACT = new RegExp(`\\bcm\\s*:\\s*(?=(?:${COOP_ACTS.join('|')})\\s*\\()`, 'g')
const STORYS_HUMAN = /(campaign_start|faction_turn_start|confederation_support|slaaneshvictories_script|unsc96_hef_corrupted_buildings)\.lua$/
/** The game's own Wood Elf script, which the mod brings along for Alarielle: it knows co-op, but counts every High Elf. */
const FORESTS = /worldroots\.lua$/i
/** A button only for the player in front of this PC. */
const LOCAL = new Set(['upgrade_datas_alarielle.lua'])

const MIAO = 'wh3_main_cth_the_northern_provinces', KATARIN = 'wh3_main_ksl_the_ice_court'
const BORIS = ['cm:set_region_abandoned("wh3_main_combi_region_the_tower_of_torment")', 'cm:treasury_mod("wh3_main_ksl_ursun_revivalists", -10000)',
  'cm:treasury_mod("wh3_main_dae_daemon_prince", 199000)', 'cm:force_declare_war("wh3_main_dae_daemon_prince", "wh3_main_ksl_ursun_revivalists", false, false)']
/**
 * Lines of the stories' new-campaign starts that only keep a lady alive whom the computer plays (Kerberos' own words above them): enemies
 * weakened, merged or sent away. When another player has her they would tilt the map for that player, so they are left out then
 * (`wh3lmm_partner` in story.lua). What the story needs (Valkia, Azazel, the quests' factions) and what acts on her own faction (`wh3lmm_cm`)
 * are not here. Read from ATB and Azazel's Realm, 2026-12-30.
 */
export const COOP_FOR_THE_AI: { file: string; fn: string; lady: string; lines: string[] }[] = [
  // "Miao (gets bonuses from Azazel Realm)": Eshin poorer, Xing Po empty
  { file: '@@alarielle_campaign_start.lua', fn: 'Kerb_west_side_minus_azazel_start', lady: MIAO, lines: ['cm:treasury_mod("wh2_main_skv_clan_eshin", -10000)', 'cm:set_region_abandoned("wh3_main_combi_region_xing_po")'] },
  // "try to slow down Boris's start, him confederating Kat breaks the mod"
  { file: '@@alarielle_campaign_start.lua', fn: 'Kerb_west_side_minus_azazel_start', lady: KATARIN, lines: BORIS },
  { file: '!!!aaazzy_campaign_start.lua', fn: 'Miao_Azazel_Archaeon_Belakor_DaemonPrince_Sigvald_start', lady: KATARIN, lines: BORIS },
  // "Slow down Sael" / "send Sael over to Wulfric in Norsca so he does not kill AI Miao"
  { file: '@@alarielle_campaign_start.lua', fn: 'Kerb_west_side_and_azazel_start', lady: MIAO, lines: ['cm:set_region_abandoned("wh3_main_combi_region_dark_tower")'] },
  { file: '!!!aaazzy_campaign_start.lua', fn: 'All_Slaanesh_and_Alarielle_start', lady: MIAO, lines: [
    'cm:set_region_abandoned("wh3_main_combi_region_dark_tower")', 'cm:force_confederation("wh_dlc08_nor_norsca", "wh3_dlc27_nor_sayl")',
    // "Confederate and then delete Vilitch and Zhatan ... And so Miao doesn't die."
    'cm:force_confederation("wh3_main_tze_oracles_of_tzeentch", "wh3_dlc20_chs_vilitch")', 'cm:force_confederation("wh3_dlc23_chd_astragoth", "wh3_dlc23_chd_zhatan")',
    'cm:kill_character("faction:wh3_main_tze_oracles_of_tzeentch,x:892,y:511,r:10", true)', 'cm:kill_character("faction:wh3_dlc23_chd_astragoth,x:764,y:547,r:10", true)',
    'cm:kill_character("faction:wh_dlc08_nor_norsca,x:841,y:569,r:10", true)'] }
]
/** A line as it may be written: any space around its parts, and a ";" after it. */
const linePattern = (line: string) =>
  new RegExp(line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*').replace(/(\\\(|,|:)/g, '\\s*$1\\s*').replace(/\\\)/g, '\\s*\\)') + '(?:\\s*;)?', 'g')
/** Where `local function name(` of a script begins and ends (at the next function or the first tick), in the script without its comments. */
function fnRange(code: string, name: string): [number, number] | null {
  const m = new RegExp(`\\blocal\\s+function\\s+${name}\\s*\\(`).exec(code)
  if (!m) return null
  const next = /\n\s*(?:local\s+function\b|cm\s*:\s*add_first_tick_callback)/g
  next.lastIndex = m.index + m[0].length
  const e = next.exec(code)
  return [m.index, e ? e.index : code.length]
}

/** The script with its comments blanked, every other character at its place. */
export const withoutComments = (s: string): string =>
  s.replace(/--\[(=*)\[[\s\S]*?\]\1\]/g, (m) => m.replace(/[^\n]/g, ' ')).replace(/--[^\n]*/g, (m) => ' '.repeat(m.length))

/** A story mod's script for co-op, or null when nothing in it needs a change. `s` holds the file's bytes one to one (latin1); `acting`: a script of COOP_ACTING. */
export function coopScript(path: string, s: string, acting = false): { text: string; places: number } | null {
  const base = path.split('/').pop()!.toLowerCase()
  if (!path.startsWith('script/campaign/')) return null
  const code = withoutComments(s)
  const at: [number, number, string][] = []
  const swap = (re: RegExp, by: (m: RegExpMatchArray) => string) => { for (const m of code.matchAll(re)) at.push([m.index!, m[0].length, by(m)]) }
  if (FORESTS.test(base)) {
    swap(/(cm:get_faction\(human_factions\[i\]\)|\b\w+)\s*:\s*culture\(\)\s*==\s*("wh2_main_hef_high_elves")/g, (m) => `wh3lmm_forests(${m[1]}, ${m[2]})`)
    swap(/\bfaction_to_check\s*:\s*subculture\(\)\s*==\s*"wh2_main_sc_hef_high_elves"/g, () => 'wh3lmm_forests(faction_to_check, "wh2_main_hef_high_elves")')
    return written(s, at)
  }
  // Soil's units: Miao Ying's buildings and technologies follow her stage at the start of the player's turn – of every player in co-op, as both PCs see it.
  if (base === 'corrupted_barracks.lua') swap(/\bcontext\s*:\s*faction\(\)\s*:\s*name\(\)\s*==\s*cm\s*:\s*get_local_faction_name\(\s*\)/g, () => 'context:faction():is_human()')
  for (const m of code.matchAll(/cm\s*:\s*get_local_faction(_name)?\s*\(\s*(true)?\s*\)/g)) {
    if (at.some(([i, n]) => m.index >= i && m.index < i + n)) continue
    if (LOCAL.has(base)) { if (!m[2]) at.push([m.index, m[0].length, `cm:get_local_faction${m[1] ?? ''}(true)`]); continue }
    if (m[1] && m[2]) continue // asked for on purpose: a camera, a button
    at.push([m.index, m[0].length, m[1] ? 'wh3lmm_story_faction_name()' : 'wh3lmm_story_faction()'])
  }
  if (path.startsWith('script/campaign/mod/')) for (const m of code.matchAll(/cm\s*:\s*trigger_dilemma\s*\(/g)) at.push([m.index, m[0].length, 'wh3lmm_trigger_dilemma('])
  // Waiting until the intro flight or the advisor's voice is over (Miao Ying's prologue): each PC has its own, so a scene came at another time on each
  // and the scenes of both players stood in another order. In co-op it waits its fixed time alone, the same on every PC.
  swap(/\b(cm\s*:\s*is_any_cutscene_running|common\s*\.\s*is_advice_audio_playing)\s*\(\s*\)/g, (m) => `(not cm:is_multiplayer() and ${m[0]})`)
  // Lua's own dice fall differently on each PC (TDW's slaves); the game's own fall the same on both (story.lua).
  swap(/\bmath\s*\.\s*random\s*\(/g, () => 'wh3lmm_random(')
  // "Whose turn is it?" for one faction is refused in co-op: the game answers false and the script stops there (TDW's slave mechanic, whose log
  // line asks it first). In co-op the first faction whose turn it is, the same on every PC (story.lua).
  swap(/\bcm\s*:\s*whose_turn_is_it_single\s*\(\s*\)/g, () => 'wh3lmm_whose_turn()')
  // Opening the technology panel is this PC alone: in co-op it does not set technologies, the turn and the stage events do that on both PCs (TDW).
  swap(/\bcontext\.string\s*==\s*"technology_panel"/g, (m) => `(not cm:is_multiplayer() and ${m[0]})`)
  // The upgrade button: only the PC on which it was clicked gave the new unit.
  if (base === 'upgrade_button_alarielle.lua') {
    const i = code.indexOf('CampaignUI.TriggerCampaignScriptEvent(character:faction():command_queue_index(), upgrade_unit);')
    if (i >= 0) at.push([i, 0, 'if cm:is_multiplayer() then wh3lmm_send_upgrade(character, upgrade_unit, experience) return end '])
  }
  // The other player's faction is left alone (story.lua).
  if (acting && path.startsWith('script/campaign/mod/') && !base.startsWith('corrupted_drycha')) { // Drycha's own mechanics, which only act on her
    swap(ACT, () => 'wh3lmm_cm:')
    swap(/\bK_wipe_faction_from_map\s*(?=\()/g, () => 'wh3lmm_wipe')
    swap(/\bpairs\s*\(\s*faction_keys\s*\)/g, () => 'wh3lmm_lords(faction_keys)')
    swap(/\bcore\s*:\s*remove_listener\s*\((?=\s*"(?:BattleCompleted_offer_amulet|FactionTurnStartKatarin|BattleCompletedKat|FactionTurnStartMiaoCorruptionPulse"))/g, () => 'wh3lmm_switch_off(')
    swap(/\b(li_kat|li_miao)\s*:\s*(advance_stage|modify_progress_percent)\s*\(/g, (m) => `wh3lmm_stage(${m[1]}, "${m[2]}", `)
    swap(/\bcm\s*:\s*model\(\)\s*:\s*is_player_turn\(\)/g, () => 'wh3lmm_players_turn()')
    // "Human" means the one whose story it is – where a story begins, whose lords have fallen, and who took Azazel or Miao Ying over.
    if (STORYS_HUMAN.test(base)) swap(/(\bcontext:(?:faction|confederation)\(\)|\bpb:(?:attacker|defender)\(\):faction\(\)|\b\w+_faction)\s*:\s*is_human\s*\(\s*\)/g, (m) => `wh3lmm_story_human(${m[1]})`)
    if (base === '@@alarielle_global_functions.lua') swap(/\bcm:get_faction\(("wh\w+")\):is_dead\(\)/g, (m) => `wh3lmm_gone(${m[1]})`)
    // Kept for a lady the computer plays: left out when another player has her. Pushed last, so at the same place it comes before what was written above.
    for (const r of COOP_FOR_THE_AI.filter((x) => x.file === base)) {
      const range = fnRange(code, r.fn)
      if (!range) continue
      for (const line of r.lines) for (const m of code.matchAll(linePattern(line))) {
        if (m.index < range[0] || m.index >= range[1]) continue
        at.push([m.index, 0, `if not wh3lmm_partner("${r.lady}") then `], [m.index + m[0].length, 0, ' end'])
      }
    }
  }
  return written(s, at)
}

/** The script with these places written anew (index, length, text), from the last to the first. */
function written(s: string, at: [number, number, string][]): { text: string; places: number } | null {
  if (!at.length) return null
  let text = s
  for (const [i, n, x] of at.sort((a, b) => b[0] - a[0])) text = text.slice(0, i) + x + text.slice(i + n)
  return { text, places: at.length }
}

// ——— The log ———

export interface CoopLine { turn: number; kind: 'C' | 'D' | 'I' | 'N' | 'B' | 'S' | 'E'; at?: string; what: string }
/** One stretch of play on one PC: from starting or loading the campaign to leaving it. */
export interface CoopSession { run: string; /** battle: the game starts the campaign's scripts anew after a battle that was fought. */ start: 'new' | 'load' | 'battle'; turn: number; local: string; humans: string[]; story: string; lines: CoopLine[] }

export function parseCoopLog(text: string): CoopSession[] {
  const out: CoopSession[] = []
  for (const l of text.split(/\r?\n/)) {
    const [k, ...f] = l.split('\t')
    if (k === 'H' && f.length >= 6) { out.push({ run: f[0], start: f[1] === 'new' || f[1] === 'battle' ? f[1] : 'load', turn: +f[2] || 0, local: f[3], humans: f[4].split(',').filter(Boolean), story: f[5], lines: [] }); continue }
    const s = out[out.length - 1]
    const turn = Number(f[0])
    if (!s || !Number.isInteger(turn)) continue
    if ((k === 'C' || k === 'E') && f.length >= 3) s.lines.push({ turn, kind: k, at: f[1], what: f.slice(2).join(' ') })
    else if ((k === 'D' || k === 'I' || k === 'N') && f.length >= 3) s.lines.push({ turn, kind: k, what: f.slice(1).join(' ') })
    else if ((k === 'B' || k === 'S') && f.length >= 2) s.lines.push({ turn, kind: k, what: f[1] })
  }
  return out
}

/** Commands a script gives over and over: Soil's barracks lock and unlock every corrupted building for every faction each turn (some 25,000 lines a turn). */
const FOLD = /^(add|remove)_event_restricted_building_record\(/
const fnv = (t: string): string => { let h = 0x811c9dc5; for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 0x01000193) >>> 0; return h.toString(16).padStart(8, '0') }
/** The log as it is sent: per stretch of play (from one H line to the next) and turn, those commands as one line with their number and a fingerprint of
 * all of them (in any order), so two PCs still compare. A stretch's last turn stays as it is: one log may end in the middle of it (compareCoop). A script error repeated in a turn is kept once with its number. */
export function foldCoopLog(text: string): string {
  const lines = text.split(/\r?\n/), last: string[] = []
  let part = -1
  for (const l of lines) { const f = l.split('\t'); if (f[0] === 'H') part++; else if (part >= 0 && /^\d+$/.test(f[1] ?? '')) last[part] = f[1] }
  const out: string[] = [], groups = new Map<string, { at: number; turn: string; lines: string[] }>(), errors = new Map<string, { i: number; n: number }>()
  part = -1
  for (const l of lines) {
    const f = l.split('\t')
    if (f[0] === 'H') part++
    if (f[0] === 'C' && f.length >= 4 && f[1] !== last[part] && FOLD.test(f.slice(3).join('\t'))) {
      const key = `${part}|${f[1]}`
      let g = groups.get(key)
      if (!g) { g = { at: out.length, turn: f[1], lines: [] }; groups.set(key, g); out.push('') }
      g.lines.push(f.slice(2).join('\t'))
      continue
    }
    // A script error that comes again in the same turn: once, with how often (errors do not count in the comparison).
    if (f[0] === 'E') {
      const key = `${part}|${l}`, at = errors.get(key)
      if (at) { at.n++; continue }
      errors.set(key, { i: out.length, n: 1 })
    }
    if (l) out.push(l)
  }
  for (const e of errors.values()) if (e.n > 1) out[e.i] += ` (${e.n} times)`
  for (const g of groups.values()) out[g.at] = `C\t${g.turn}\twh3lmm\tevent_restricted_building_records(${g.lines.length}, ${fnv(g.lines.sort().join('\n'))})`
  return out.join('\n')
}

const lastTurn = (l: { turn: number }[], or = 0) => l.reduce((m, x) => Math.max(m, x.turn), or)
/** The campaign a log is about: the one played last, unless it was only opened. */
export function mainRun(sessions: CoopSession[]): CoopSession[] {
  const runs = [...new Set(sessions.map((s) => s.run))].map((run) => sessions.filter((s) => s.run === run))
  // In the order they were last played.
  runs.sort((a, b) => sessions.lastIndexOf(a[a.length - 1]) - sessions.lastIndexOf(b[b.length - 1]))
  // A campaign that only got as far as its start counts too (a crash in the first turn is what the test is for); one in which the mods did nothing was only opened.
  const played = runs.filter((r) => r.some((s) => s.lines.some((l) => l.kind !== 'S')))
  return (played.length ? played : runs).pop() ?? []
}

export interface CoopSummary { run: string; turns: number; scenes: number; battles: number; loaded: boolean; story: boolean; errors: number }
export const COOP_TURNS = 10

/** What was played, for the list of things to do. */
export function coopSummary(sessions: CoopSession[]): CoopSummary | null {
  const mine = mainRun(sessions)
  if (!mine.length) return null
  const lines = mine.flatMap((s) => s.lines)
  const first = Math.min(...mine.map((s) => s.turn))
  const last = lastTurn(lines, first)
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
/** `turns`: none – not compared, since one of the logs does not have it. `skipped`: stretches of play only one PC has. */
export interface CoopComparison { sameRun: boolean; same: number; turns: { turn: number; state: 'same' | 'differs' | 'after' | 'none' }[]; first?: CoopDifference; skipped?: number }

const words = (l: CoopLine) => (l.kind === 'C' ? `${l.at} ${l.what}` : l.kind === 'S' ? `state of the factions` : `${{ D: 'answered', I: 'scene', N: 'event', B: 'battle', E: 'script error' }[l.kind]} ${l.what}`)
/** Scripts that keep a choice of the player in front of this PC in the campaign's saved values: Just Good UI's order of an army's portraits. */
const THIS_PC = /^jg77_portrait_order\.lua:/
// Errors, the moment a scene is shown and what one PC keeps for its own screen belong to one PC alone; everything else is the campaign's and must be the same.
const counts = (l: CoopLine) => l.kind !== 'E' && l.kind !== 'I' && !(l.kind === 'C' && THIS_PC.test(l.at ?? ''))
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

/** The same line of a script with the same command, or both the state of the factions. */
const samePlace = (p: CoopLine, q: CoopLine) => p.kind === q.kind && p.at === q.at && (p.kind !== 'C' || p.what.split('(')[0] === q.what.split('(')[0])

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
    const lone = (l: CoopLine[], ok: Set<number>) => l.flatMap((x, i) => (ok.has(i) ? [] : [{ x, i }]))
    const allA = lone(la, okA), allB = lone(lb, okB)
    // Behind the last common line of the last turn: one log may just end there. Only the same place with other values counts.
    const real = (l: { x: CoopLine; i: number }[], ok: Set<number>, otherEnds: boolean, others: { x: CoopLine }[]) => {
      const until = otherEnds ? [...ok].reduce((m, i) => Math.max(m, i), -1) : Infinity
      return l.filter(({ x, i }) => i < until || others.some((o) => samePlace(o.x, x)))
    }
    const onlyA = real(allA, okA, turn === endB, allB), onlyB = real(allB, okB, turn === endA, allA)
    const first = [onlyA[0] && { ...onlyA[0], pc: 'a' as const }, onlyB[0] && { ...onlyB[0], pc: 'b' as const }].filter((x) => !!x).sort((x, y) => x.i - y.i)[0]
    if (!first) { same += okA.size; continue }
    const { x, i, pc } = first
    const mine = pc === 'a' ? la : lb, ok = pc === 'a' ? okA : okB
    const before = mine.slice(0, i).findLast((_, k) => ok.has(k))
    const base = { turn, ...(x.at ? { at: x.at } : {}), ...(before ? { before: words(before) } : {}) }
    same += [...ok].filter((k) => k < i).length
    // The same place in the script (or the state of the factions) with other values there.
    const twin = (pc === 'a' ? onlyB : onlyA).find((o) => samePlace(o.x, x))?.x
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
  let skipped = 0
  let first: CoopDifference | undefined
  const seen = new Set<number>()
  const fits = (p: CoopSession, q: CoopSession) => p.turn === q.turn && p.start === q.start
  for (let i = 0, j = 0; i < x.length && j < y.length && !first; i++, j++) {
    if (!fits(x[i], y[j])) {
      // One of them started the game once more alone: on with the next stretch both have.
      const next = x.slice(i).flatMap((p, m) => y.slice(j).flatMap((q, n) => (fits(p, q) ? [[m, n]] : []))).sort((p, q) => p[0] + p[1] - q[0] - q[1])[0]
      if (!next) { skipped += x.length - i + y.length - j; break }
      skipped += next[0] + next[1]
      i += next[0]
      j += next[1]
    }
    const la = x[i].lines.filter(counts), lb = y[j].lines.filter(counts)
    const d = firstDifference(la, lb)
    same += d.same
    first = d.diff ?? undefined
    for (let t = x[i].turn; t <= Math.min(lastTurn(la, x[i].turn), lastTurn(lb, y[j].turn)); t++) seen.add(t)
  }
  const last = lastTurn([...x, ...y].flatMap((s) => [s, ...s.lines]))
  const from = Math.min(x[0].turn, y[0].turn)
  const turns = Array.from({ length: last - from + 1 }, (_, i) => {
    const turn = from + i
    return { turn, state: first && turn === first.turn ? ('differs' as const) : first && turn > first.turn ? ('after' as const) : seen.has(turn) ? ('same' as const) : ('none' as const) }
  })
  return { sameRun: true, same, turns, ...(first ? { first } : {}), ...(skipped ? { skipped } : {}) }
}
/** Up to which turn both logs were the same. */
export const sameUntil = (c: CoopComparison): number => c.turns.reduce((m, t) => (t.state === 'same' ? Math.max(m, t.turn) : m), 0)

/** The comparison as text, for whoever fixes it. */
export function coopText(c: CoopComparison): string {
  if (!c.sameRun) return 'The two results are not from the same campaign.'
  const d = c.first
  const open = c.turns.filter((t) => t.state === 'none').map((t) => t.turn)
  const notes = [
    ...(open.length ? [`Not compared, since only one PC has them: turn ${open.length > 1 ? `${open[0]} to ${open[open.length - 1]}` : open[0]}.`] : []),
    ...(c.skipped ? [`${c.skipped} times one PC started or loaded the campaign alone; those parts are not compared.`] : [])
  ]
  if (!d) return [`The same on both PCs up to turn ${sameUntil(c)}: ${c.same} commands and states.`, ...notes].join('\n')
  return [
    `First difference in turn ${d.turn}, after ${c.same} that were the same.`,
    ...(d.at ? [d.at] : []),
    d.only === 'both' ? `Alarielle's PC: ${d.what}${d.other !== undefined ? `\nThe other PC: ${d.other}` : ''}` : `Only on ${d.only === 'a' ? "Alarielle's PC" : 'the other PC'}: ${d.what}`,
    ...(d.before ? [`Before it, the same on both: ${d.before}`] : []),
    ...notes
  ].join('\n')
}

/** What the players say after the game. */
export interface CoopAnswers { sync: 'never' | 'some' | 'often'; scenes: 'yes' | 'missing' | 'no'; crash: boolean; notes?: string }
/** One PC's result as the relay keeps it (relay/coop.js). */
export interface CoopResult { run: string; story: boolean; at: string; app?: string; game?: string; patch?: string; turns: number; scenes: number; battles: number; loaded: boolean; answers: CoopAnswers }
/** The biggest log that is sent (packed, before base64). */
export const COOP_LOG_MAX = 1_380_000
/** Both PCs of one campaign, for the one who made the test's code. */
export interface CoopPair { code: string; run: string; at: string; story?: CoopResult; other?: CoopResult; text?: string; comparison?: CoopComparison }
