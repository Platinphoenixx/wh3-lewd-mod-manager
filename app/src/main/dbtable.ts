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
  cdir_events_mission_incidents_tables: { 0: 'incident_key:s mission_key:s status_key:s' },
  cdir_events_dilemma_option_junctions_tables: { 1: 'dilemma_key:s id:l option_key:s value:o target:s', 2: 'dilemma_key:s id:l option_key:s value:o' },
  cdir_events_incident_option_junctions_tables: { 1: 'id:l incident_key:s option_key:s value:o target:s', 2: 'id:l incident_key:s option_key:s value:o' },
  ui_colours_tables: {
    0: 'blue:i green:i key:s red:i', 1: 'blue:i green:i key:s red:i description:s show_in_uied:b',
    3: 'blue:i green:i key:s red:i description:s show_in_uied:b can_player_set:b'
  }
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

/** A table of a pack, to change its rows: `head` is all in front of the row count (its GUID, its version). */
export interface TableFile { path: string; table: string; version: number; head: Buffer; rows: EventTables[string] }

/** The table with its rows; null when the app does not know its format or would not write it back exactly as it is. */
export function openTable(path: string, table: string, b: Buffer): TableFile | null {
  const h = tableHead(b)
  const rows = readTable(table, b)
  if (!h || !rows) return null
  const file = { path, table, version: h.version, head: Buffer.from(b.subarray(0, h.at - 4)), rows }
  return writeTable(file).equals(b) ? file : null
}

/** A new, empty table in the given version. */
export function newTable(path: string, table: string, version: number): TableFile {
  const head = Buffer.alloc(9)
  head.writeUInt32LE(0xfffefdfc)
  head.writeInt32LE(version, 4)
  head[8] = 1
  return { path, table, version, head, rows: [] }
}

/** The fields a table has in a version. */
export const fieldsOf = (table: string, version: number): string[] => (FORMATS[table]?.[version] ?? '').split(' ').map((f) => f.split(':')[0])

const textBytes = (s: string): Buffer => {
  const t = Buffer.from(s, 'utf8')
  if (t.length > 0xffff) throw new Error('This text is too long.')
  const n = Buffer.alloc(2)
  n.writeUInt16LE(t.length)
  return Buffer.concat([n, t])
}

export function writeTable(t: TableFile): Buffer {
  const fields = FORMATS[t.table][t.version].split(' ').map((f) => f.split(':'))
  const count = Buffer.alloc(4)
  count.writeUInt32LE(t.rows.length)
  const out: Buffer[] = [t.head, count]
  for (const row of t.rows) {
    for (const [name, type] of fields) {
      const v = row[name]
      if (type === 's') out.push(textBytes(String(v ?? '')))
      else if (type === 'o') out.push(v === null || v === undefined ? Buffer.from([0]) : Buffer.concat([Buffer.from([1]), textBytes(String(v))]))
      else if (type === 'b') out.push(Buffer.from([v ? 1 : 0]))
      else {
        const b = Buffer.alloc(type === 'l' ? 8 : 4)
        if (type === 'l') b.writeBigInt64LE(BigInt(Number(v ?? 0)))
        else if (type === 'f') b.writeFloatLE(Number(v ?? 0))
        else b.writeInt32LE(Number(v ?? 0))
        out.push(b)
      }
    }
  }
  return Buffer.concat(out)
}

/** A .loc file to change its texts: the keys as they are written, and the byte behind each text. */
export interface LocFile { path: string; head: Buffer; texts: { key: string; text: string; mark: number }[] }

export const newLoc = (path: string): LocFile => ({ path, head: Buffer.from([0xff, 0xfe, 0x4c, 0x4f, 0x43, 0, 1, 0, 0, 0]), texts: [] })

export function openLoc(path: string, b: Buffer): LocFile | null {
  if (b.length < 14 || b.readUInt16LE(0) !== 0xfeff) return null
  const texts: LocFile['texts'] = []
  let i = 14
  const text = () => {
    const l = 2 * b.readUInt16LE(i)
    const s = b.toString('utf16le', i + 2, i + 2 + l)
    i += 2 + l
    return s
  }
  try {
    for (let n = b.readUInt32LE(10); n > 0; n--) texts.push({ key: text(), text: text(), mark: b.readUInt8(i++) })
  } catch {
    return null
  }
  const file = { path, head: Buffer.from(b.subarray(0, 10)), texts }
  return writeLoc(file).equals(b) ? file : null
}

export function writeLoc(f: LocFile): Buffer {
  const count = Buffer.alloc(4)
  count.writeUInt32LE(f.texts.length)
  const wide = (s: string) => {
    if (s.length > 0xffff) throw new Error('This text is too long.')
    const n = Buffer.alloc(2)
    n.writeUInt16LE(s.length)
    return Buffer.concat([n, Buffer.from(s, 'utf16le')])
  }
  return Buffer.concat([f.head, count, ...f.texts.flatMap((t) => [wide(t.key), wide(t.text), Buffer.from([t.mark])])])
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
