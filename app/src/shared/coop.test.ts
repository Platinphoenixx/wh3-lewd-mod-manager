import { describe, expect, it } from 'vitest'
import { compareCoop, coopScript, coopSummary, coopText, foldCoopLog, parseCoopLog } from './coop'

const F = 'script/campaign/mod/alarielle_progression_c1.lua'
describe('the story mods for two players', () => {
  it('asks for the player whose story it is, and lines the scenes up', () => {
    const s = 'local n = cm:get_local_faction_name()\nlocal f = cm:get_local_faction(true)\ncm:trigger_dilemma(n, "a");'
    expect(coopScript(F, s)).toEqual({ places: 3, text: 'local n = wh3lmm_story_faction_name()\nlocal f = wh3lmm_story_faction()\nwh3lmm_trigger_dilemma(n, "a");' })
  })
  it('leaves comments, what is only shown on this PC, and the game\'s own files alone', () => {
    expect(coopScript(F, '-- cm:get_local_faction_name()\n--[[ cm:trigger_dilemma(a) ]]\nif cm:get_local_faction_name(true) == x then end')).toBeNull()
    expect(coopScript('script/campaign/wh2_dlc16_wef_worldroots.lua', 'cm:get_local_faction_name()')).toBeNull()
    expect(coopScript('script/battle/x.lua', 'cm:get_local_faction_name()')).toBeNull()
    expect(coopScript('script/campaign/mod/upgrade_datas_alarielle.lua', 'if cm:get_local_faction_name() == "x" then end')?.text).toBe('if cm:get_local_faction_name(true) == "x" then end')
  })
  it('keeps every other byte, also of a Chinese script', () => {
    const s = String.fromCharCode(...new TextEncoder().encode('--部队升级\nlocal 名 = 1 cm:trigger_dilemma(f, "x")'))
    expect(new TextDecoder().decode(Uint8Array.from(coopScript(F, s)!.text, (c) => c.charCodeAt(0)))).toBe('--部队升级\nlocal 名 = 1 wh3lmm_trigger_dilemma(f, "x")')
  })
  it('leaves the other player\'s faction alone', () => {
    const start = 'cm:force_confederation("a", "b") cm:treasury_mod("a", -10000) cm:trigger_mission("a", "m") if miao_faction:is_human() then end K_wipe_faction_from_map("a")'
    expect(coopScript('script/campaign/mod/@@alarielle_campaign_start.lua', start, true)?.text)
      .toBe('wh3lmm_cm:force_confederation("a", "b") wh3lmm_cm:treasury_mod("a", -10000) cm:trigger_mission("a", "m") if wh3lmm_story_human(miao_faction) then end wh3lmm_wipe("a")')
    expect(coopScript(F, 'if x_faction:is_human() then end', true)).toBeNull() // only where a story begins
    expect(coopScript(F, start)).toBeNull() // Lazy's own stories know several players
    expect(coopScript('script/campaign/mod/corrupted_drycha_x.lua', start, true)).toBeNull()
  })
  it('leaves out what a start does only to keep a lady alive for the computer, when another player has her', () => {
    const start = [
      'local function Kerb_west_side_minus_azazel_start()',
      '    cm:set_region_abandoned("wh3_main_combi_region_xing_po")',
      '    cm:treasury_mod( "wh2_main_skv_clan_eshin",-10000 );',
      '    cm:set_region_abandoned("wh3_main_combi_region_the_tower_of_torment")',
      '    cm:set_region_abandoned("wh3_main_combi_region_skavenblight")',
      'end',
      'local function Kerb_alarielle_start()',
      '    cm:set_region_abandoned("wh3_main_combi_region_xing_po")', // another start: stays
      'end'
    ].join('\n')
    const out = coopScript('script/campaign/mod/@@alarielle_campaign_start.lua', start, true)!.text.split('\n')
    expect(out[1]).toBe('    if not wh3lmm_partner("wh3_main_cth_the_northern_provinces") then wh3lmm_cm:set_region_abandoned("wh3_main_combi_region_xing_po") end')
    expect(out[2]).toBe('    if not wh3lmm_partner("wh3_main_cth_the_northern_provinces") then wh3lmm_cm:treasury_mod( "wh2_main_skv_clan_eshin",-10000 ); end')
    expect(out[3]).toBe('    if not wh3lmm_partner("wh3_main_ksl_the_ice_court") then wh3lmm_cm:set_region_abandoned("wh3_main_combi_region_the_tower_of_torment") end')
    expect(out[4]).toBe('    wh3lmm_cm:set_region_abandoned("wh3_main_combi_region_skavenblight")') // the story's own: stays
    expect(out[7]).toBe('    wh3lmm_cm:set_region_abandoned("wh3_main_combi_region_xing_po")')
    expect(coopScript('script/campaign/mod/@@alarielle_campaign_start.lua', start)).toBeNull() // only in the acting mods
  })
  it('keeps Katarin\'s own story while a player has her', () => {
    const s = 'core:remove_listener("FactionTurnStartKatarinStage1Events") core:remove_listener("FactionTurnStartMiaoCorruptionPulse") li_kat:advance_stage("t", 1)'
    expect(coopScript(F, s, true)?.text).toBe('wh3lmm_switch_off("FactionTurnStartKatarinStage1Events") wh3lmm_switch_off("FactionTurnStartMiaoCorruptionPulse") wh3lmm_stage(li_kat, "advance_stage", "t", 1)')
  })
  it('counts the lords that fell for the story\'s player only, the same on every PC', () => {
    const s = 'local t = cm:model():is_player_turn() local a = pb:attacker():faction():is_human() for k, v in pairs(faction_keys) do end if not x:faction():is_human() then end'
    expect(coopScript('script/campaign/mod/!n_slaaneshvictories_script.lua', s, true)?.text)
      .toBe('local t = wh3lmm_players_turn() local a = wh3lmm_story_human(pb:attacker():faction()) for k, v in wh3lmm_lords(faction_keys) do end if not x:faction():is_human() then end')
    expect(coopScript('script/campaign/mod/3a_aaazzy_confederation_support.lua', 'context:confederation():is_human() and', true)?.text).toBe('wh3lmm_story_human(context:confederation()) and')
  })
  it('counts only the story\'s High Elves for the forests', () => {
    const w = (x: string) => coopScript('script/campaign/wh2_dlc16_wef_worldroots.lua', x)?.text
    expect(w('if cm:get_faction(human_factions[i]):culture() == "wh2_main_hef_high_elves" then')).toBe('if wh3lmm_forests(cm:get_faction(human_factions[i]), "wh2_main_hef_high_elves") then')
    expect(w('return faction:is_human() and faction:culture() == "wh2_main_hef_high_elves"')).toBe('return faction:is_human() and wh3lmm_forests(faction, "wh2_main_hef_high_elves")')
  })
  it('does not wait for this PC\'s intro flight or advisor in co-op', () => {
    const s = 'local ok, v = pcall(function() return cm:is_any_cutscene_running(); end); ok, v = pcall(function() return common.is_advice_audio_playing(); end);'
    expect(coopScript('script/campaign/mod/li_miaoying_prologue.lua', s)?.text).toBe('local ok, v = pcall(function() return (not cm:is_multiplayer() and cm:is_any_cutscene_running()); end); '
      + 'ok, v = pcall(function() return (not cm:is_multiplayer() and common.is_advice_audio_playing()); end);')
  })
  it('rolls the game\'s dice, sets technologies on both PCs alike and follows Miao Ying\'s stage on every player\'s turn (Soil, TDW)', () => {
    expect(coopScript('script/campaign/mod/tdw_corrupted_buildings_slave_mech.lua', 'local f = 1 + (math.random(-10 + s/2, 10 + s*2) / 100)')?.text)
      .toBe('local f = 1 + (wh3lmm_random(-10 + s/2, 10 + s*2) / 100)')
    expect(coopScript('script/campaign/mod/tdw_corrupted_buildings_slave_mech.lua', 'if cm:whose_turn_is_it_single():name() == "x" then')?.text)
      .toBe('if wh3lmm_whose_turn():name() == "x" then')
    expect(coopScript('script/campaign/mod/zzzz_dust_sisters_katarin_research.lua', 'function(context) return context.string == "technology_panel" end')?.text)
      .toBe('function(context) return (not cm:is_multiplayer() and context.string == "technology_panel") end')
    const turn = 'function(context) return context:faction():name() == cm:get_local_faction_name() end'
    expect(coopScript('script/campaign/mod/corrupted_barracks.lua', turn)?.text).toBe('function(context) return context:faction():is_human() end')
    expect(coopScript(F, turn)?.text).toBe('function(context) return context:faction():name() == wh3lmm_story_faction_name() end') // the stories stay the story's player's
  })
  it('sends the upgrade of a unit to every PC', () => {
    const line = 'CampaignUI.TriggerCampaignScriptEvent(character:faction():command_queue_index(), upgrade_unit);'
    expect(coopScript('script/campaign/mod/upgrade_button_alarielle.lua', line)?.text).toBe(`if cm:is_multiplayer() then wh3lmm_send_upgrade(character, upgrade_unit, experience) return end ${line}`)
  })
})

const head = (local: string, run = '77', start = 'new', turn = 1) => `H\t${run}\t${start}\t${turn}\t${local}\tavelorn,miao\tavelorn`
const C = (turn: number, what: string, at = 'a.lua:1') => `C\t${turn}\t${at}\t${what}`
const S = (turn: number, x = '5000/1/2/14') => `S\t${turn}\tavelorn=${x};miao=9000/2/1/10`
const log = (...l: string[]) => parseCoopLog(l.join('\r\n'))
const same = [S(1), C(1, 'lock(1)'), 'D\t1\tavelorn\tscene_1\t0', S(2), C(2, 'give(2)'), 'B\t2\tfought', S(3), C(3, 'x(3)')]

describe('the logs of both PCs', () => {
  const a = log(head('avelorn'), 'I\t1\tavelorn\tscene_1', ...same)
  it('says what was played', () => {
    expect(coopSummary(a)).toEqual({ run: '77', turns: 2, scenes: 1, battles: 1, loaded: false, story: true, errors: 0 })
    expect(coopSummary(log(head('miao'), ...same, head('miao', '77', 'load', 3), S(3)))).toMatchObject({ loaded: true, story: false })
    expect(coopSummary([])).toBeNull()
  })
  it('a scene shown on one PC only and a log that ends earlier are no difference', () => {
    const c = compareCoop(a, log(head('miao'), ...same.slice(0, 5)))
    expect(c).toMatchObject({ sameRun: true, same: 5 })
    expect(c.first).toBeUndefined()
    expect(c.turns.map((t) => t.state)).toEqual(['same', 'same', 'none'])
    expect(coopText(c)).toMatch(/up to turn 2: 5 .*\nNot compared, since only one PC has them: turn 3\./)
  })
  it('finds the first command only one PC gave, with the script and what came before', () => {
    const b = [...same]; b.splice(4, 1)
    const c = compareCoop(a, log(head('miao'), ...b))
    expect(c.first).toEqual({ turn: 2, at: 'a.lua:1', only: 'a', what: 'give(2)', before: 'state of the factions' })
    expect(c.turns.map((t) => t.state)).toEqual(['same', 'differs', 'after'])
    expect(coopText(c)).toContain("Only on Alarielle's PC: give(2)")
    expect(compareCoop(log(head('avelorn'), ...b), log(head('miao'), ...same)).first?.only).toBe('b')
  })
  it('what one PC keeps for its own screen is no difference (Just Good UI\'s portrait order)', () => {
    const b = [...same]; b.splice(4, 0, C(2, 'set_saved_value(jg77_portrait_order_30_army31, f1,f2)', 'jg77_portrait_order.lua:257'))
    expect(compareCoop(a, log(head('miao'), ...b)).first).toBeUndefined()
    b[4] = C(2, 'set_saved_value(x, 1)', 'other_ui.lua:3')
    expect(compareCoop(a, log(head('miao'), ...b)).first?.what).toBe('set_saved_value(x, 1)')
  })
  it('tells a command with other values from a missing one', () => {
    const v = [...same]; v[4] = C(2, 'give(9)')
    expect(compareCoop(a, log(head('miao'), ...v)).first).toMatchObject({ only: 'both', what: 'give(2)', other: 'give(9)', at: 'a.lua:1' })
    expect(compareCoop(log(head('avelorn'), ...v), log(head('miao'), ...same)).first).toMatchObject({ what: 'give(9)', other: 'give(2)' })
  })
  it('another order within a turn is no difference, another turn is', () => {
    const o = [...same]; [o[1], o[2]] = [o[2], o[1]]
    expect(compareCoop(a, log(head('miao'), ...o)).same).toBe(8)
    expect(compareCoop(a, log(head('miao'), ...o)).first).toBeUndefined()
    const late = [S(1), 'D\t1\tavelorn\tscene_1\t0', S(2), C(2, 'lock(1)'), C(2, 'give(2)'), 'B\t2\tfought', S(3), C(3, 'x(3)')]
    expect(compareCoop(a, log(head('miao'), ...late)).first).toMatchObject({ turn: 1, only: 'a', what: 'lock(1)' })
  })
  it('counts how often a command was given', () => {
    expect(compareCoop(a, log(head('miao'), ...same.slice(0, 5), C(2, 'give(2)'), ...same.slice(5))).first).toMatchObject({ turn: 2, only: 'b', what: 'give(2)' })
  })
  it('names the faction whose state differs', () => {
    const b = [...same]; b[6] = S(3, '4000/1/2/14')
    expect(compareCoop(a, log(head('miao'), ...b)).first).toMatchObject({ turn: 3, only: 'both', what: 'avelorn=5000/1/2/14 (treasury/regions/armies/units)', other: 'avelorn=4000/1/2/14' })
  })
  it('is about the campaign played last, not a first try and not one just opened', () => {
    expect(compareCoop(a, log(head('miao', '78'), ...same)).sameRun).toBe(false)
    expect(compareCoop(log(head('avelorn', '5'), S(1), head('avelorn'), ...same), log(head('miao'), ...same))).toMatchObject({ sameRun: true, same: 8 })
    const longer = [...same, S(4), S(5)]
    expect(coopSummary(log(head('avelorn', '5'), ...longer, head('avelorn'), ...same))?.run).toBe('77') // started again after a fix
    expect(coopSummary(log(head('avelorn', '5'), ...longer, head('avelorn'), S(1)))?.run).toBe('5')
    expect(coopSummary(log(head('avelorn', '5'), ...longer, head('avelorn'), S(1), C(1, 'lock(1)')))?.run).toBe('77') // left in its first turn by a crash
  })
  it('a reload on one PC only is left out, what follows is still compared', () => {
    const more = (x: string) => [head('avelorn', '77', 'load', 4), S(4), C(4, x)]
    const c = compareCoop(log(head('avelorn'), ...same, head('avelorn', '77', 'load', 3), S(3), ...more('y(1)')), log(head('miao'), ...same, ...more('y(2)')))
    expect(c).toMatchObject({ skipped: 1, first: { turn: 4, what: 'y(1)', other: 'y(2)' } })
    expect(compareCoop(log(head('avelorn'), ...same, ...more('y(1)')), log(head('miao'), ...same)).skipped).toBeUndefined()
    expect(compareCoop(log(head('avelorn'), ...same, ...more('y(1)')), log(head('miao'), ...same)).turns.map((t) => t.state)).toEqual(['same', 'same', 'same', 'none'])
  })
  it('a battle that was fought is no loaded save', () => {
    expect(coopSummary(log(head('avelorn'), ...same, head('avelorn', '77', 'battle', 3), S(3)))).toMatchObject({ loaded: false, battles: 1 })
  })
  it('takes a very long log', () => {
    const l = log(head('avelorn'), ...Array.from({ length: 90_000 }, (_, i) => C(1 + (i >> 11), `x(${i})`)))
    expect(compareCoop(l, l).same).toBe(90_000)
  })
})

describe('the log as it is sent', () => {
  const H = (start: string, turn: number) => `H\t7\t${start}\t${turn}\tf\tf,g\tf`
  const lock = (turn: number, region: string, verb = 'add') => `C\t${turn}\tcorrupted_barracks.lua:12\t${verb}_event_restricted_building_record(${region})`
  it('folds the building locks of a turn into one line, keeps the last turn of a stretch, and still compares', () => {
    const a = [H('new', 1), lock(1, 'a'), lock(1, 'b'), 'C\t1\tx.lua:1\tset_saved_value(k, 1)', lock(1, 'c', 'remove'), 'E\t1\ty.lua\toops', 'E\t1\ty.lua\toops', lock(2, 'a'), lock(2, 'b')].join('\n')
    const f = foldCoopLog(a).split('\n')
    expect(f.filter((l) => l.includes('event_restricted_building_records(3, '))).toHaveLength(1)
    expect(f.filter((l) => l.startsWith('C\t2\t'))).toHaveLength(2) // the last turn as it is
    expect(f.filter((l) => l.startsWith('E'))).toEqual(['E\t1\ty.lua\toops (2 times)'])
    // The same locks in another order give the same line; another lock does not.
    const b = [H('new', 1), lock(1, 'c', 'remove'), lock(1, 'b'), 'C\t1\tx.lua:1\tset_saved_value(k, 1)', lock(1, 'a'), lock(2, 'a')].join('\n')
    expect(compareCoop(parseCoopLog(foldCoopLog(a)), parseCoopLog(foldCoopLog(b))).first).toBeUndefined()
    const c = [H('new', 1), lock(1, 'c', 'remove'), lock(1, 'x'), 'C\t1\tx.lua:1\tset_saved_value(k, 1)', lock(1, 'a'), lock(2, 'a')].join('\n')
    expect(compareCoop(parseCoopLog(foldCoopLog(a)), parseCoopLog(foldCoopLog(c))).first?.turn).toBe(1)
  })
})

