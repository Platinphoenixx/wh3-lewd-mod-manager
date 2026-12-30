-- WH3 Lewd Mod Manager, co-op (alpha): the story mods ask for "the player's faction". In a co-op campaign the game answers false,
-- since every PC has another one. Here every PC gets the same answer: the player whose story it is.
-- In single player nothing changes: the game's own functions answer.
local ORDER = {
	"wh2_main_hef_avelorn", "wh3_dlc20_chs_azazel", "wh2_main_def_cult_of_pleasure", "wh3_main_sla_seducers_of_slaanesh",
	"wh3_dlc27_sla_the_tormentors", "wh3_dlc27_sla_masque_of_slaanesh", "wh_main_chs_chaos", "wh3_main_chs_shadow_legion",
	"wh3_main_dae_daemon_prince", "wh3_dlc20_chs_sigvald", "wh3_main_cth_the_northern_provinces"
}
function wh3lmm_story_faction_name()
	if not cm.game_is_running then return false end
	if not cm:is_multiplayer() then return cm:get_local_faction_name() end
	local humans = cm:get_human_factions()
	if not humans or #humans == 0 then return false end
	local is_human = {}
	for i = 1, #humans do is_human[humans[i]] = true end
	for i = 1, #ORDER do if is_human[ORDER[i]] then return ORDER[i] end end
	table.sort(humans)
	return humans[1]
end
function wh3lmm_story_faction()
	if not cm:is_multiplayer() then return cm:get_local_faction(true) end
	local name = wh3lmm_story_faction_name()
	return name and cm:get_faction(name)
end
-- Several dilemmas at once: in single player the game lines them up, in co-op it shows the last one first and a story runs backwards.
-- Here they wait for each other, in the order they were triggered, the same on every PC. The line is kept in the save.
local LINE = "wh3lmm_dilemma_line"
local function line() return cm:get_saved_value(LINE) or {} end
local function issue()
	local l = line()
	while l[1] do
		l[1][3] = cm:turn_number() cm:set_saved_value(LINE, l)
		if cm:trigger_dilemma(l[1][1], l[1][2]) ~= false then return end
		out("wh3lmm: dilemma " .. l[1][2] .. " did not come, the next one follows") -- its conditions do not hold
		l = line() table.remove(l, 1) cm:set_saved_value(LINE, l)
	end
end
function wh3lmm_trigger_dilemma(faction, key, ...)
	if not cm:is_multiplayer() or select("#", ...) > 0 or type(faction) ~= "string" or type(key) ~= "string" then return cm:trigger_dilemma(faction, key, ...) end
	local l = line() l[#l + 1] = {faction, key} cm:set_saved_value(LINE, l)
	if #l == 1 then issue() end
	return true
end
core:add_listener("wh3lmm_line_next", "DilemmaChoiceMadeEvent",
	function(c) local l = line() return l[1] ~= nil and l[1][2] == c:dilemma() and l[1][1] == c:faction():name() end,
	function() local l = line() table.remove(l, 1) cm:set_saved_value(LINE, l) issue() end, true)
-- a turn cannot end while a dilemma waits for an answer: one from an earlier turn is gone, so it no longer holds up the others
core:add_listener("wh3lmm_line_turn", "FactionTurnStart",
	function(c) local l = line() return l[1] ~= nil and l[1][1] == c:faction():name() and (l[1][3] or 0) < cm:turn_number() end,
	function() local l = line() table.remove(l, 1) cm:set_saved_value(LINE, l) issue() end, true)
-- Upgrading a unit with the corruption button: only the PC on which it was clicked gave the new unit, so the campaigns drifted apart.
-- The click now goes to every PC as an event of the campaign, and every PC does the same.
function wh3lmm_send_upgrade(character, unit_key, experience)
	CampaignUI.TriggerCampaignScriptEvent(character:faction():command_queue_index(), "wh3lmm_upgrade:" .. character:command_queue_index() .. ":" .. tostring(experience or 0) .. ":" .. unit_key)
end
core:add_listener("wh3lmm_upgrade", "UITrigger",
	function(context) return string.sub(context:trigger(), 1, 15) == "wh3lmm_upgrade:" end,
	function(context)
		local cqi, xp, unit_key = string.match(context:trigger(), "^wh3lmm_upgrade:(%d+):(%d+):(.+)$")
		if not cqi then return end
		core:add_listener("wh3lmm_upgrade_xp", "UnitCreated",
			function(c) return c:unit():unit_key() == unit_key end,
			function(c) if tonumber(xp) > 0 then cm:add_experience_to_unit(c:unit(), tonumber(xp)) end end, false)
		cm:grant_unit_to_character(cm:char_lookup_str(tonumber(cqi)), unit_key)
	end, true)
-- Lua's math.random is this PC's own and falls differently on each PC; in co-op the game's dice, which fall the same on every PC. The same range as
-- math.random: none 0..1, one 1..m, two m..n, numbers cut to whole ones.
local function whole(x) return x >= 0 and math.floor(x) or math.ceil(x) end
function wh3lmm_random(...)
	if not cm:is_multiplayer() then return math.random(...) end
	local n, a, b = select("#", ...), ...
	if n == 0 then return cm:model():random_int(0, 999999) / 1000000 end
	if n == 1 then a, b = 1, a end
	a, b = whole(a), whole(b)
	if a >= b then return a end
	return cm:model():random_int(a, b)
end
-- "Whose turn is it?" for a single faction is refused in co-op (the game answers false): the first faction whose turn it is, the same on every PC.
function wh3lmm_whose_turn()
	if not cm:is_multiplayer() then return cm:whose_turn_is_it_single() end
	local list = cm:whose_turn_is_it()
	return list and list:num_items() > 0 and list:item_at(0)
end
-- The other player's faction is theirs: what the story does to the factions around it (mergers, armies and gold taken or given, wars, blocked
-- treaties) is meant for the computer's. `wh3lmm_cm` is the game's cm for the story mods, but leaves out every command that acts on the
-- faction, a settlement or a character of another player. The same on every PC, since it only asks who plays and who owns.
local function others(name) -- a player's faction, but not the one whose story it is
	if type(name) ~= "string" then return false end
	name = string.match(name, "^faction:([%w_]+)") or name
	if name == wh3lmm_story_faction_name() then return false end
	local humans = cm:get_human_factions()
	for i = 1, #humans do if humans[i] == name then return true end end
	return false
end
function wh3lmm_others(name) return cm:is_multiplayer() and others(name) end
-- A lady another player has: what a story's start does only to keep her alive for the computer is left out (COOP_FOR_THE_AI in coop.ts).
function wh3lmm_partner(name) return wh3lmm_others(name) end
-- Azazel's Realm forbids Katarin's faction every confederation in its table, for a Katarin of the computer (Boris or she would break its
-- quests). A Katarin another player has may confederate Kislev as in the game's own campaign. Set at every start, the same on every PC.
local KISLEV = {"wh3_main_ksl_the_great_orthodoxy", "wh3_main_ksl_ursun_revivalists", "wh3_dlc24_ksl_daughters_of_the_forest"}
cm:add_first_tick_callback(function()
	if not wh3lmm_partner("wh3_main_ksl_the_ice_court") then return end
	cm:force_diplomacy("faction:wh3_main_ksl_the_ice_court", "all", "form confederation", true, true, false)
	for i = 1, #KISLEV do cm:force_diplomacy("faction:wh3_main_ksl_the_ice_court", "faction:" .. KISLEV[i], "form confederation", true, true, true) end
	out("wh3lmm: Katarin is another player's, she may confederate")
end)
local function owner(x) -- of a region's key, a settlement or a building slot
	if type(x) == "string" then x = cm:get_region(x) else x = x and x:region() end
	return x and not x:is_null_interface() and not x:is_abandoned() and x:owning_faction():name()
end
local function lord(x) -- the faction of a character, by any of the ways the game looks one up
	if type(x) == "number" then x = "character_cqi:" .. x end
	if type(x) ~= "string" then return nil end
	local faction = string.match(x, "^faction:([%w_]+)")
	if faction then return faction end
	local cqi = tonumber((string.match(x, "^character_cqi:(%d+)")))
	local c = cqi and cm:model():has_character_command_queue_index(cqi) and cm:model():character_for_command_queue_index(cqi)
	return c and not c:is_null_interface() and c:faction():name()
end
local function number(x) local f = type(x) == "number" and cm:model():faction_for_command_queue_index(x) return f and not f:is_null_interface() and f:name() end
local function same(x) -- a faction by its key, its number or itself
	if type(x) == "number" then return number(x) end
	if type(x) == "string" or x == nil or type(x) == "boolean" then return x end
	return x:name()
end
local function none() end
-- what each command acts on, by its place among the arguments
local ACTS = {}
local function acts(names, ...) for name in string.gmatch(names, "%S+") do ACTS[name] = {...} end end
acts([[force_confederation force_make_vassal force_declare_war force_make_peace force_alliance force_make_trade_agreement force_grant_military_access
	apply_dilemma_diplomatic_bonus force_diplomacy make_diplomacy_available]], same, same)
acts([[treasury_mod faction_add_pooled_resource create_force create_force_with_general force_change_cai_faction_personality restrict_buildings_for_faction
	add_unit_to_faction_mercenary_pool add_units_to_faction_mercenary_pool force_remove_ancillary_from_faction]], same)
acts("transfer_region_to_faction", owner, same)
acts([[set_region_abandoned force_rebellion_in_region add_building_to_settlement instantly_upgrade_building_in_region region_slot_instantly_dismantle_building
	instantly_set_settlement_primary_slot_level]], owner)
acts([[kill_character kill_character_and_commanded_unit wound_character add_agent_experience teleport_to force_add_trait force_remove_trait stop_character_convalescing
	force_reset_skills]], lord)
acts("attack_region", none, owner)
acts("spawn_unique_agent", number)
wh3lmm_cm = setmetatable({}, {__index = function(_, name)
	local act = ACTS[name]
	return function(_, ...)
		if act and cm:is_multiplayer() then
			for i = 1, #act do
				local ok, faction = pcall(act[i], (select(i, ...)))
				if ok and others(faction) then out("wh3lmm: " .. name .. " left out, " .. faction .. " is another player's") return end
			end
		end
		return cm[name](cm, ...)
	end
end})
-- For the story's own choices a faction another player has counts as the computer's: no second start, no second set of quests.
function wh3lmm_story_human(faction) return faction:is_human() and not wh3lmm_others(faction:name()) end
-- The last enemies: another player's faction is none of them, the story takes its substitute.
function wh3lmm_gone(name) return wh3lmm_others(name) or cm:get_faction(name):is_dead() end
-- A lord who joins the story is wiped from the map first and comes back in one settlement. When another player owns that one it cannot be taken
-- from them, so the faction is left standing and joins as it is.
local BACK = {
	wh2_dlc16_wef_drycha = "wh3_main_combi_region_gryphon_wood", wh3_dlc20_chs_azazel = "wh3_main_combi_region_the_tower_of_khrakk",
	wh3_main_sla_seducers_of_slaanesh = "wh3_main_combi_region_shrine_of_kurnous"
}
function wh3lmm_wipe(name)
	if wh3lmm_others(name) then return end
	if cm:is_multiplayer() and BACK[name] and others(owner(BACK[name])) and not cm:get_faction(name):is_dead() then return end
	K_wipe_faction_from_map(name)
end
-- "Is it the player's turn?" has another answer on every PC. Here: is it the turn of any player?
function wh3lmm_players_turn()
	if not cm:is_multiplayer() then return cm:model():is_player_turn() end
	local humans = cm:get_human_factions()
	for i = 1, #humans do local f = cm:get_faction(humans[i]) if f and f:is_factions_turn() then return true end end
	return false
end
-- The lords whose defeats the story counts, without those of other players.
function wh3lmm_lords(list)
	if not cm:is_multiplayer() then return pairs(list) end
	local left = {}
	for k, v in pairs(list) do if not wh3lmm_others(v.faction) then left[k] = v end end
	return pairs(left)
end
-- Katarin's own story, which Azazel's Realm switches off and moves by itself, and Miao Ying's corruption per turn (one listener for the
-- computer's Miao Ying and a player's): only while the computer plays her.
local KATARIN, MIAO = "wh3_main_ksl_the_ice_court", "wh3_main_cth_the_northern_provinces"
function wh3lmm_switch_off(name)
	if string.match(name, "Kat") or name == "BattleCompleted_offer_amulet" then if wh3lmm_others(KATARIN) then return end end
	if name == "FactionTurnStartMiaoCorruptionPulse" and wh3lmm_others(MIAO) then return end
	core:remove_listener(name)
end
-- Neither does it push the stages of a lord another player has.
function wh3lmm_stage(li, step, ...)
	local lord = cm:is_multiplayer() and li:get_char()
	if lord and others(lord:faction():name()) then return end
	return li[step](li, ...)
end
-- Alarielle's forests: of two High Elves only the one whose story it is.
function wh3lmm_forests(faction, culture) return faction:culture() == culture and not wh3lmm_others(faction:name()) end
