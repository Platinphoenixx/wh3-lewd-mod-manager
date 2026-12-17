import { expect, test } from 'vitest'
import { buildEvents, gameText, luaLines, numbered, pictureFacts, plain, readScripts, startCommand, type EventInput, type EventTables } from './events'

const dilemma = (key: string, ui_image = key, generate = false) => ({ key, ui_image, generate })
const texts = (t: Record<string, string>) => {
  const m = new Map(Object.entries(t).map(([k, v]) => [k.toLowerCase(), v]))
  return (k: string) => m.get(k)
}
const title = (key: string, text: string) => ({ [`dilemmas_localised_title_${key}`]: text, [`dilemmas_localised_description_${key}`]: 'What happens.' })
const label = (key: string, choice: string, text: string) => ({ [`cdir_events_dilemma_choice_details_localised_choice_label_${key}${choice}`]: text })
const choices = (key: string, ...c: string[]) => c.map((choice_key) => ({ dilemma_key: key, choice_key }))
const build = (tables: EventTables, text: Record<string, string> = {}, lua = '', more: Partial<EventInput> = {}) =>
  buildEvents({ tables, text: texts(text), scripts: lua ? [{ file: 'a.lua', text: lua }] : [], picture: (i) => ({ path: `ui/eventpics/${i}.png` }), ...more })

test('an event with its texts, choices and what the tables say follows', () => {
  const { events } = build({
    dilemmas_tables: [dilemma('gift'), dilemma('wine')],
    incidents_tables: [{ key: 'asleep', ui_image: 'asleep' }],
    cdir_events_dilemma_choice_details_tables: choices('gift', 'SECOND', 'FIRST'),
    cdir_events_dilemma_followup_dilemmas_tables: [{ dilemma_key: 'gift', choice_key: 'FIRST', followup_dilemma_key: 'wine' }],
    cdir_events_dilemma_incidents_tables: [{ dilemma_key: 'wine', choice_key: 'FIRST', incident_key: 'asleep' }],
    cdir_events_dilemma_payloads_tables: [{ dilemma_key: 'gift', choice_key: 'SECOND', payload_key: 'MONEY', value: '500' }],
    cdir_events_mission_followup_dilemmas_tables: [{ mission_key: 'trade', followup_dilemma_key: 'gift' }]
  }, { ...title('gift', 'A Gift (1/2)'), ...title('wine', 'The Wine (2/2)'), ...label('gift', 'FIRST', 'Open it'), ...label('gift', 'SECOND', 'Leave it'), missions_localised_title_trade: 'Trade' })
  const [gift, wine, asleep] = events
  expect(gift.choices.map((c) => [c.key, c.label, c.next.map((n) => n.key), c.payloads])).toEqual([['FIRST', 'Open it', ['wine'], []], ['SECOND', 'Leave it', [], ['MONEY 500']]])
  expect(gift.startedBy).toEqual([{ by: 'event', kind: 'mission', key: 'trade', title: 'Trade' }])
  expect(gift.problems).toEqual([])
  expect(wine.startedBy).toEqual([{ by: 'event', kind: 'dilemma', key: 'gift', title: 'A Gift (1/2)', choice: 'Open it' }])
  expect(asleep.startedBy).toMatchObject([{ by: 'event', key: 'wine' }])
  expect(asleep.problems).toEqual(['title', 'text'])
})

test('a dilemma and an incident may share a key', () => {
  const { events } = build({ dilemmas_tables: [dilemma('start')], incidents_tables: [{ key: 'start', ui_image: 'x' }] }, {}, 'cm:trigger_incident(f, "start", true)')
  expect(events.map((e) => [e.id, e.kind, e.startedBy.length])).toEqual([['start', 'dilemma', 0], ['incident:start', 'incident', 1]])
})

const LUA = `
local dilemma_key = "gift"
core:add_listener("trade", "PositiveDiplomaticEvent",
  function(context) return true end,
  function(context)
    cm:trigger_dilemma(faction, dilemma_key)
  end, true)
-- cm:trigger_dilemma(faction, "unused")
--[[ cm:trigger_dilemma(faction, "unused") ]]
core:add_listener(
  "gift_answer",
  "DilemmaChoiceMadeEvent",
  function(context)
    return context:dilemma() == "gift"
  end,
  function(context)
    local choice = context:choice()
    if choice == 0 then
      cm:trigger_dilemma(faction, "wine")
    end
    if choice == 1 then
      return
    end
    cm:trigger_incident(faction, "asleep", true)
  end, false)
core:add_listener("other", "FactionTurnStart", true, function() cm:trigger_dilemma(faction, "wnie") end, true)
`
test('reads from the scripts what starts an event, what follows which choice, and what is not called any more', () => {
  const { events, unknown } = build({
    dilemmas_tables: [dilemma('gift'), dilemma('wine'), dilemma('unused')], incidents_tables: [{ key: 'asleep', ui_image: 'x' }],
    cdir_events_dilemma_choice_details_tables: choices('gift', 'FIRST', 'SECOND')
  }, label('gift', 'FIRST', 'Open it'), LUA)
  const of = (k: string) => events.find((e) => e.key === k)!
  expect(of('gift').startedBy).toMatchObject([{ by: 'script', ref: { file: 'a.lua', line: 6 } }])
  expect(of('gift').choices[0].next).toMatchObject([{ key: 'wine', ref: { line: 19 } }])
  expect(of('gift').choices[1].next).toEqual([])
  expect(of('gift').next).toMatchObject([{ kind: 'incident', key: 'asleep' }]) // after both choices
  expect(of('gift').handledBy).toMatchObject([{ line: 14 }])
  expect(of('wine').startedBy).toMatchObject([{ by: 'event', key: 'gift', choice: 'Open it', ref: { line: 19 } }])
  expect(of('unused').problems).toContain('start')
  expect(unknown.map((u) => [u.key, u.ref.line])).toEqual([['wnie', 26]]) // misspelled
  expect(of('wine').startedBy[0]).toHaveProperty('ref.code.4', '      cm:trigger_dilemma(faction, "wine")')
})

test('a name in a list or put together by a script says where it may come from', () => {
  const { events } = build({ dilemmas_tables: [dilemma('night_1'), dilemma('tutor_start_2'), dilemma('rite')] }, {},
    'local list = { "night_1", "night_9" }\ncm:trigger_dilemma(f, "tutor_start_" .. n)', { otherTables: (k) => (k === 'rite' ? ['rituals_tables'] : []) })
  expect(events.map((e) => e.startedBy[0])).toMatchObject([{ by: 'named', ref: { line: 1 } }, { by: 'built', ref: { line: 2 } }, { by: 'table', table: 'rituals_tables' }])
})

test('an event of the game that a mod changes needs no start and no text of its own', () => {
  const { events } = build({ dilemmas_tables: [dilemma('wh3_x'), dilemma('mine', 'mine', true)] }, {}, '', { ofGame: (_k, key) => key === 'wh3_x', picture: () => undefined })
  expect(events[0]).toMatchObject({ ofGame: true, problems: ['picture'] })
  expect(events[1].startedBy).toEqual([{ by: 'game' }])
})

test('placeholders by the picture or the title', () => {
  const { events } = build({ dilemmas_tables: [dilemma('a', 'chs/khorne_placeholder'), dilemma('b'), dilemma('c')] }, { ...title('b', 'Dilemma Title'), ...title('c', 'A Title') })
  expect(events.map((e) => e.problems.includes('placeholder'))).toEqual([true, true, false])
})

test('puts the events of one story together', () => {
  const t = [['s_1_0', 'Gift (1/3)'], ['s_1_1', 'Wine (2/3)'], ['s_1_2', 'Sleep (3/3)'], ['s_1_3', 'Abandon (1/2)'], ['s_1_4', 'Bloom (2/2'], ['pet', 'A Pet'], ['pet_2', 'A Pet'], ['alone', 'Alone']]
  const { scenes } = build({ dilemmas_tables: t.map(([k]) => dilemma(k)), incidents_tables: [{ key: 's_1_i', ui_image: 'x' }, { key: 'reward', ui_image: 'x' }],
    cdir_events_dilemma_incidents_tables: [{ dilemma_key: 'pet_2', choice_key: 'FIRST', incident_key: 'reward' }] }, Object.assign({}, ...t.map(([k, x]) => title(k, x))))
  expect(scenes.map((s) => [s.name, s.events.join(' ')])).toEqual([['Gift', 's_1_0 s_1_1 s_1_2'], ['Abandon', 's_1_3 s_1_4'], ['A Pet', 'pet pet_2 reward'], ['Alone', 'alone'], ['s_1_i', 's_1_i']])
  expect(numbered('First Steps (3/10)')).toEqual({ name: 'First Steps', n: 3, of: 10 })
  expect(numbered('The Year 2/3 Gone By')).toBeNull()
})

test('the game’s marks in a text', () => {
  expect(gameText('A [[col:red]]red [[b]]bold[[/b]][[/col]] word\\n[[img:UI\\flags\\x.png]][[/img]] end')).toEqual([
    { text: 'A ' }, { text: 'red ', color: 'red' }, { text: 'bold', color: 'red', bold: true }, { text: ' word\n' }, { text: '', image: 'ui/flags/x.png' }, { text: ' end' }])
  expect(plain('[[i]]Confederate[[/i]] [[img:a.png]][[/img]]')).toBe('Confederate')
  expect(startCommand({ kind: 'dilemma', key: 'a' })).toBe('cm:trigger_dilemma(cm:get_local_faction_name(true), "a")')
})

test('comments in scripts do not count, text with dashes does', () => {
  expect(luaLines('a = "x -- y" -- note\n--[[ one\ntwo ]] b')).toEqual(['a = "x -- y" ', '', ' b'])
  expect(readScripts([{ file: 'x', text: "cm:trigger_dilemma(f, 'k')" }], ['k']).starts).toHaveLength(1)
})

const bytes = (...parts: (number[] | string)[]) => new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? [...new TextEncoder().encode(p)] : p)))
test('size of a picture and a folder its file still names', () => {
  const png = bytes([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13], 'IHDR', [0, 0, 7, 128, 0, 0, 4, 56], '\0File\0C:\\Users\\Somebody\\scenes\\a.blend\0')
  expect(pictureFacts(png)).toEqual({ width: 1920, height: 1080, folder: 'C:\\Users\\Somebody\\scenes\\a.blend' })
  const jpg = bytes([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 1, 0xff, 0xc0, 0, 17, 8, 3, 0x69, 6, 0x10, 3, 0, 0])
  expect(pictureFacts(jpg)).toEqual({ width: 1552, height: 873 })
  expect(pictureFacts(bytes('nothing'))).toEqual({})
})
