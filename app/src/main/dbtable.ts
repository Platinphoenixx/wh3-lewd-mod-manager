import type { EventTables } from '@shared/events'
import { tableHead } from './repair'

/**
 * The few tables of the game the Modding tab reads (its dilemmas and incidents), with every format mods still use. Field
 * types: s text, o text that may be missing, b yes/no, i number, f fraction, l long number. From RPFM's public schema.
 */
const FORMATS: Record<string, Record<number, string>> = {
  dilemmas_tables: {
    2: 'generate:b key:s localised_description:s localised_title:s ui_image:s prioritized:b event_category:o sound_popup_override:o sound_click_override:o override_icon:o',
    3: 'generate:b key:s localised_description:s localised_title:s ui_image:s prioritized:b event_category:o sound_popup_override:o sound_click_override:o override_icon:o is_large_dilemma:b',
    5: 'generate:b key:s localised_description:s localised_title:s ui_image:s prioritized:b event_category:o sound_popup_override:o sound_click_override:o'
  },
  incidents_tables: {
    3: 'generate:b key:s ui_image:s prioritised:b event_category:o override_icon:o',
    4: 'generate:b key:s ui_image:s prioritised:b event_category:o override_icon:o is_large_incident:b',
    5: 'generate:b key:s ui_image:s prioritised:b event_category:o override_icon:o is_large_incident:b additional_sound_event:o',
    6: 'generate:b key:s ui_image:s prioritised:b event_category:o override_icon:o is_large_incident:b additional_sound_event:o sepia_fade:f',
    7: 'generate:b key:s ui_image:s prioritised:b event_category:o override_icon:o is_large_incident:b additional_sound_event:o sepia_fade:f use_revealing_text:b'
  },
  cdir_events_dilemma_choice_details_tables: {
    0: 'choice_key:s dilemma_key:s', 1: 'choice_key:s dilemma_key:s audio:o', 2: 'choice_key:s dilemma_key:s audio:o',
    3: 'choice_key:s dilemma_key:s audio:o', 4: 'choice_key:s dilemma_key:s audio_event_hover:o audio_choice_vo:o'
  },
  cdir_events_dilemma_payloads_tables: { 0: 'choice_key:s dilemma_key:s id:l payload_key:s value:o target_key:s', 2: 'choice_key:s dilemma_key:s id:l payload_key:s value:o' },
  cdir_events_incident_payloads_tables: { 1: 'id:l incident_key:s payload_key:s value:s', 2: 'id:l incident_key:s payload_key:s value:s target_key:s' },
  cdir_events_dilemma_followup_dilemmas_tables: { 0: 'choice_key:s dilemma_key:s followup_dilemma_key:s' },
  cdir_events_dilemma_followup_missions_tables: { 0: 'dilemma_key:s choice_key:s followup_mission_key:s' },
  cdir_events_dilemma_incidents_tables: { 0: 'choice_key:s dilemma_key:s incident_key:s' },
  cdir_events_incident_followup_dilemmas_tables: { 0: 'incident_key:s followup_dliemma_key:s' },
  cdir_events_incident_followup_incidents_tables: { 0: 'incident_key:s followup_incident_key:s' },
  cdir_events_incident_followup_missions_tables: { 0: 'incident_key:s followup_mission_key:s' },
  cdir_events_mission_followup_dilemmas_tables: { 0: 'mission_key:s status_key:s followup_dilemma_key:s' },
  cdir_events_mission_incidents_tables: { 0: 'incident_key:s mission_key:s status_key:s' }
}
export const READS = new Set(Object.keys(FORMATS))

/** A table's rows by field name; null when its format is not known or the bytes do not fit it. */
export function readTable(table: string, b: Buffer): EventTables[string] | null {
  const h = tableHead(b)
  const format = h && FORMATS[table]?.[h.version]
  if (!h || !format) return null
  const fields = format.split(' ').map((f) => f.split(':'))
  const rows: EventTables[string] = []
  let i = h.at
  const text = () => {
    const n = b.readUInt16LE(i)
    if (i + 2 + n > b.length) throw new Error('truncated table')
    const s = b.toString('utf8', i + 2, i + 2 + n)
    i += 2 + n
    return s
  }
  try {
    for (let r = 0; r < h.rows; r++) {
      const row: EventTables[string][number] = {}
      for (const [name, type] of fields) {
        if (type === 's') row[name] = text()
        else if (type === 'o') row[name] = b.readUInt8(i++) ? text() : null
        else if (type === 'b') row[name] = b.readUInt8(i++) === 1
        else if (type === 'i') { row[name] = b.readInt32LE(i); i += 4 }
        else if (type === 'f') { row[name] = b.readFloatLE(i); i += 4 }
        else { row[name] = Number(b.readBigInt64LE(i)); i += 8 }
      }
      rows.push(row)
    }
  } catch {
    return null
  }
  return i === b.length ? rows : null
}

/** The texts of a .loc file: key → text, the keys in lower case. */
export function readLoc(b: Buffer): [string, string][] {
  const out: [string, string][] = []
  if (b.length < 14 || b.readUInt16LE(0) !== 0xfeff) return out
  const n = b.readUInt32LE(10)
  let i = 14
  const text = () => {
    const l = 2 * b.readUInt16LE(i)
    const s = b.toString('utf16le', i + 2, i + 2 + l)
    i += 2 + l
    return s
  }
  try {
    for (let k = 0; k < n && i < b.length; k++) {
      const key = text().toLowerCase()
      out.push([key, text()])
      i += 1
    }
  } catch {
    // a damaged file: keep what was read
  }
  return out
}
