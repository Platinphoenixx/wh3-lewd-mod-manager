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
