-- WH3 Lewd Mod Manager, co-op test: writes down what the mods do to the campaign (wh3lmm_coop.log in the game folder), so that the logs of
-- both PCs can be compared. Only in a co-op campaign. It changes nothing in the campaign but one number that names it.
local LOG, RUN = "wh3lmm_coop.log", "wh3lmm_coop_run"
local NAMES = [[
add_agent_experience add_ancillary_to_faction add_armory_item_to_character add_building_to_force add_building_to_settlement add_character_model_override add_development_points_to_horde
add_development_points_to_region add_event_restricted_building_record add_event_restricted_unit_record_for_faction add_experience_to_unit add_experience_to_units_commanded_by_character
add_foreign_slot_set_to_region_for_faction add_garrison_residence_vfx add_growth_points_to_horde add_growth_points_to_region add_hex_area_trigger add_interactable_campaign_marker
add_or_remove_faction_features add_round_turn_countdown_event add_scripted_composite_scene_to_logical_position add_scripted_composite_scene_to_settlement add_skill add_turn_countdown_event
add_unit_model_overrides add_unit_to_faction_mercenary_pool add_unit_to_province_mercenary_pool add_units_to_faction_mercenary_pool add_war_contract_payload
apply_custom_effect_bundle_to_character apply_custom_effect_bundle_to_characters_force apply_custom_effect_bundle_to_faction apply_custom_effect_bundle_to_force
apply_custom_effect_bundle_to_region apply_dilemma_diplomatic_bonus apply_effect_bundle apply_effect_bundle_to_character apply_effect_bundle_to_characters_force apply_effect_bundle_to_force
apply_effect_bundle_to_region apply_payload apply_ritual_cooldown cancel_custom_mission cancel_progress_on_battle_completed change_character_custom_name change_character_localised_name
change_custom_faction_name change_custom_settlement_name change_home_region_of_faction complete_scripted_mission_objective create_agent create_dilemma_builder create_force
create_force_with_existing_general create_force_with_general create_incident_builder create_new_custom_effect_bundle create_payload create_storm_for_region create_war_contract
disable_movement_for_character faction_add_pooled_resource faction_set_food_factor_value faction_set_potential_modifier faction_set_total_potential_override_value force_add_ancillary
force_add_trait force_alliance force_attack_of_opportunity force_awake_from_death_and_confederate force_break_alliance force_break_military_access force_break_non_aggression_pact
force_break_trade_agreement force_break_vassalage force_change_cai_faction_personality force_character_force_into_stance force_confederation force_declare_war force_diplomacy
force_grant_military_access force_make_peace force_make_trade_agreement force_make_vassal force_non_aggression_pact force_rebellion_in_region force_remove_ancillary
force_remove_ancillary_from_faction force_remove_trait force_reset_skills force_terrain_patch_visible force_winds_of_magic_change grant_faction_additional_vision grant_research_points
grant_unit_to_character heal_garrison heal_military_force instantly_research_all_technologies instantly_research_technology instantly_set_settlement_primary_slot_level
instantly_upgrade_building_in_region kill_character kill_character_and_commanded_unit lock_ritual lock_technology make_diplomacy_available make_region_seen_in_shroud
make_region_visible_in_shroud make_sea_region_seen_in_shroud modify_advice modify_character_personal_loyalty_factor modify_faction_slaves_in_a_faction move_to_queued perform_ritual
pooled_resource_factor_transaction pooled_resource_mod randomise_character_name region_slot_instantly_dismantle_building region_slot_instantly_repair_building
region_slot_instantly_upgrade_building remove_all_available_war_contracts remove_all_background_skills remove_effect_bundle remove_effect_bundle_from_character
remove_effect_bundle_from_characters_force remove_effect_bundle_from_force remove_effect_bundle_from_region remove_event_restricted_building_record
remove_event_restricted_unit_record_for_faction remove_faction_additional_vision remove_faction_foreign_slots_from_region remove_garrison_residence_vfx remove_hex_area_trigger
remove_interactable_campaign_marker remove_scripted_composite_scene remove_skill_point replenish_action_points reset_forced_terrain_patch_visibility reset_settlement_type
set_character_excluded_from_trespassing set_character_immortality set_character_unique set_force_has_retreated_this_turn set_music_paused set_public_order_of_province_for_region
set_region_abandoned set_saved_value set_scripted_mission_entity_completion_states set_scripted_mission_text set_settlement_devastated_state set_settlement_wall_health
set_unit_hp_to_unary_of_maximum spawn_agent_at_military_force spawn_agent_at_position spawn_agent_at_settlement spawn_character_to_pool spawn_rogue_army spawn_unique_agent
spawn_unique_agent_at_character stop_character_convalescing teleport_military_force_to teleport_to teleportation_network_close_all_nodes teleportation_network_close_node
teleportation_network_open_node teleportation_network_set_effect_level_modifier transfer_region_to_faction treasury_mod trigger_custom_incident trigger_dilemma trigger_dilemma_with_targets
trigger_incident trigger_incident_with_targets trigger_mission trigger_transient_intervention unlock_cooking_ingredient unlock_ritual unlock_rituals_in_category
unlock_starting_character_recruitment unlock_technology wound_character zero_action_points
]]
local buf = {}
local function put(...) buf[#buf + 1] = table.concat({...}, "\t") end
local function flush()
	if #buf > 0 then local f = io.open(LOG, "a") if f then f:write(table.concat(buf, "\n") .. "\n") f:close() buf = {} end end
	cm:real_callback(flush, 1000)
end
local function show(v, depth)
	local t = type(v)
	depth = depth or 1
	if t == "string" then return (string.gsub(v, "[%c]", " ")) end
	if t == "number" or t == "boolean" or t == "nil" then return tostring(v) end
	if t == "function" then return "fn" end
	if t == "table" then
		if depth > 3 then return "{..}" end
		local o, n = {}, #v
		for i = 1, n do o[i] = show(v[i], depth + 1) end
		local named = {}
		for k, x in pairs(v) do if not (type(k) == "number" and k >= 1 and k <= n) then named[#named + 1] = tostring(k) .. "=" .. show(x, depth + 1) end end
		table.sort(named) -- pairs has no order of its own
		for i = 1, #named do o[#o + 1] = named[i] end
		return "{" .. table.concat(o, ",") .. "}"
	end
	local o = {}
	for _, k in ipairs({"name", "character_subtype_key", "unit_key", "command_queue_index"}) do
		local ok, r = pcall(function() return v[k](v) end)
		if ok and (type(r) == "string" or type(r) == "number") then o[#o + 1] = tostring(r) end
	end
	return "<" .. table.concat(o, " ") .. ">"
end
-- the script of a mod that gave the command; nil when the game itself did
local function from()
	for i = 3, 12 do
		local d = debug.getinfo(i, "Sl")
		if not d then return nil end
		local s = tostring(d.short_src)
		if s ~= "[C]" and not string.match(s, "wh3lmm_coop") and not string.match(s, "lib_campaign_manager") and s ~= "(tail call)" then
			local f = string.match(s, "script.campaign.mod.(.+)%\"%]$")
			return f and (f .. ":" .. tostring(d.currentline))
		end
	end
end
local function note(name, src, ...)
	local o = {}
	for i = 1, select("#", ...) do o[i] = show((select(i, ...))) end
	put("C", cm:turn_number(), src, name .. "(" .. table.concat(o, ", ") .. ")")
end
local function snapshot()
	local o, l = {}, cm:model():world():faction_list()
	for i = 0, l:num_items() - 1 do
		local f = l:item_at(i)
		if not f:is_dead() then
			local a, units = f:military_force_list(), 0
			for k = 0, a:num_items() - 1 do units = units + a:item_at(k):unit_list():num_items() end
			o[#o + 1] = f:name() .. "=" .. f:treasury() .. "/" .. f:region_list():num_items() .. "/" .. a:num_items() .. "/" .. units
		end
	end
	put("S", cm:turn_number(), table.concat(o, ";"))
end
local function listen(event, fn) core:add_listener("wh3lmm_coop_" .. event, event, true, function(c) pcall(fn, c) end, true) end
cm:add_pre_first_tick_callback(function()
	if not cm:is_multiplayer() then return end
	local new = cm:is_new_game()
	local run = cm:get_saved_value(RUN)
	if not run then run = cm:random_number(999999999, 1) cm:set_saved_value(RUN, run) end -- the same on both PCs: the game's own dice
	put("H", run, new and "new" or cm:is_processing_battle() and "battle" or "load", cm:turn_number(), tostring(cm:get_local_faction_name(true)), table.concat(cm:get_human_factions(), ","), tostring(wh3lmm_story_faction_name()))
	pcall(snapshot)
	for name in string.gmatch(NAMES, "%S+") do
		local ok, orig = pcall(function() return cm[name] end)
		if ok and type(orig) == "function" then
			rawset(cm, name, function(self, ...)
				local ok2, src = pcall(from)
				if ok2 and src then pcall(note, name, src, ...) end -- whatever goes wrong in here never keeps a mod's command from being given
				return orig(self, ...)
			end)
		end
	end
	local old_error = script_error
	script_error = function(m, ...)
		local ok2, src = pcall(from)
		if ok2 and src then put("E", cm:turn_number(), src, string.sub(show(tostring(m)), 1, 200)) end
		return old_error(m, ...)
	end
	flush()
end)
listen("WorldStartRound", function() if cm:is_multiplayer() then snapshot() end end)
listen("DilemmaIssuedEvent", function(c) if cm:is_multiplayer() and c:faction():is_human() then put("I", cm:turn_number(), c:faction():name(), c:dilemma()) end end)
listen("DilemmaChoiceMadeEvent", function(c) if cm:is_multiplayer() and c:faction():is_human() then put("D", cm:turn_number(), c:faction():name(), c:dilemma(), c:choice()) end end)
listen("IncidentOccuredEvent", function(c) if cm:is_multiplayer() and c:faction():is_human() then put("N", cm:turn_number(), c:faction():name(), c:dilemma()) end end)
listen("BattleCompleted", function()
	if not cm:is_multiplayer() then return end
	local b = cm:model():pending_battle()
	if b:has_been_fought() and cm:pending_battle_cache_human_is_involved() then put("B", cm:turn_number(), b:is_auto_resolved() and "auto" or "fought") end
end)
