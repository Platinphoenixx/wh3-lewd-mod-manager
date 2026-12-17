/**
 * The dilemmas and incidents of a mod (Modding → Events): what its tables, texts and scripts say about each, put together the
 * way a modder reads them – the event as the game shows it, what starts it, what follows each choice and what is missing.
 * Reading the files is main's part (main/modding.ts); nothing here changes a mod.
 */

/** A place in a script: the line and a few around it. */
export interface ScriptRef {
  file: string
  line: number
  /** The lines around it, `from` being the number of the first one. */
  from: number
  code: string[]
}

export type EventKind = 'dilemma' | 'incident' | 'mission'

/** An event that follows; `ref` when a script starts it, otherwise the mod's tables say so. */
export interface EventNext {
  kind: EventKind
  key: string
  title: string
  ref?: ScriptRef
}

export interface EventChoice {
  key: string
  label: string
  text: string
  next: EventNext[]
  /** What the tables give for it, as they say it ("MONEY 1000"). */
  payloads: string[]
}

export type EventStart =
  | { by: 'event'; kind: EventKind; key: string; title: string; /** The choice's label, when only one leads here. */ choice?: string; ref?: ScriptRef }
  /** A script starts it, or only names it (in a list, as a value it passes on), or puts names like it together ("intro_" .. n). */
  | { by: 'script' | 'named' | 'built'; ref: ScriptRef }
  /** The game may pick it by itself ("generate" is on in its table). */
  | { by: 'game' }
  /** Another table of the mod names it (a ritual, a skill …). */
  | { by: 'table'; table: string }

export type EventProblem = 'title' | 'text' | 'picture' | 'placeholder' | 'label' | 'start'

export interface EventPicture {
  /** Path in the pack, "ui/eventpics/x.png". */
  path: string
  /** The pack it comes from, when that is not the mod's own. */
  pack?: string
  width?: number
  height?: number
  /** A folder of somebody's PC the picture file still names (a program such as Blender writes it into the file). */
  folder?: string
}

export interface ModEvent {
  /** The key, or "incident:<key>" where a dilemma has the same one. */
  id: string
  key: string
  kind: 'dilemma' | 'incident'
  title: string
  text: string
  /** An event of the game itself that this mod changes. */
  ofGame?: boolean
  /** Shown in the big window (is_large_dilemma, is_large_incident). */
  large?: boolean
  /** The picture's name as the table has it. */
  image: string
  picture?: EventPicture
  choices: EventChoice[]
  /** What follows whatever the player chooses (of an incident: what follows it). */
  next: EventNext[]
  payloads: string[]
  startedBy: EventStart[]
  /** Scripts that wait for this event and act on it. */
  handledBy: ScriptRef[]
  problems: EventProblem[]
}

/** Events that tell one story, in order. */
export interface EventScene { name: string; events: string[] }

/**
 * How an event shall be after editing (Modding → Edit): main works out which tables and texts that changes. Follow-ups are
 * those of the tables; what a script starts stays the script's.
 */
export interface EventDraft {
  kind: 'dilemma' | 'incident'
  key: string
  /** Not in the pack yet. */
  isNew?: boolean
  /** A text that is not given stays as it is (it may come from the game or another pack of the mod). */
  title?: string
  text?: string
  image: string
  large: boolean
  /** A picture file on this PC that shall go into the pack. */
  picture?: string
  choices: { key: string; label?: string; text?: string; follow: EventLink[] }[]
  /** Of an incident: what follows it. */
  follow: EventLink[]
}
export interface EventLink { kind: 'dilemma' | 'incident'; key: string }

export interface EventReport {
  file: string
  path: string
  size: number
  mtime: number
  events: ModEvent[]
  scenes: EventScene[]
  /** Can it be changed here? Only local packs: the next update would overwrite a Workshop mod's. */
  editable: boolean
  /** The last save can be taken back. */
  undo?: boolean
  /** The text colours of the game and the mod, by name ("#rrggbb"). */
  colors: Record<string, string>
  /** Event pictures in the mod's own packs (names as the tables use them). */
  pictures: string[]
  /** Events the scripts start that neither the mod nor the game has (a misspelled key, or another mod's event). */
  unknown: { key: string; ref: ScriptRef }[]
  /** Tables the app could not read (a format it does not know), by name. */
  unread: string[]
}

type Row = Record<string, string | number | boolean | null>
/** Rows by table name ("dilemmas_tables"). */
export type EventTables = Record<string, Row[]>
export interface LuaFile { file: string; text: string }

export interface EventInput {
  tables: EventTables
  /** Text by its key, lower case. */
  text: (key: string) => string | undefined
  scripts: LuaFile[]
  picture: (image: string) => EventPicture | undefined
  /** Is it an event of the game (which starts it by itself)? */
  ofGame?: (kind: 'dilemma' | 'incident', key: string) => boolean
  /** The mod's other tables that name an event (asked only when nothing else starts it). */
  otherTables?: (key: string) => string[]
}

/** The keys of a dilemma's choices, in order. */
export const CHOICES = ['FIRST', 'SECOND', 'THIRD', 'FOURTH', 'FIFTH', 'SIXTH', 'SEVENTH', 'EIGHTH']
const choiceRank = (k: string) => { const i = CHOICES.indexOf(k.toUpperCase()); return i < 0 ? CHOICES.length : i }

// ---- scripts -------------------------------------------------------------------------------------------------------

/** A script's lines without its comments (the line numbers stay). Text in quotes keeps a "--" of its own. */
export function luaLines(text: string): string[] {
  const noBlocks = text.replace(/--\[(=*)\[[\s\S]*?\]\1\]/g, (m) => m.replace(/[^\n]/g, ''))
  return noBlocks.split(/\r?\n/).map((l) => {
    let quote = ''
    for (let i = 0; i < l.length; i++) {
      const c = l[i]
      if (quote) {
        if (c === '\\') i++
        else if (c === quote) quote = ''
      } else if (c === '"' || c === "'") quote = c
      else if (c === '-' && l[i + 1] === '-') return l.slice(0, i)
    }
    return l
  })
}

export interface ScriptFacts {
  /** Where a script starts an event, with the event it answers and the choice (0 = first) when it is inside such an answer. */
  starts: { key: string; kind: 'dilemma' | 'incident'; ref: ScriptRef; after?: string[]; choice?: number }[]
  /** Where a script names an event without starting it there. */
  named: { key: string; ref: ScriptRef }[]
  /** Where a script waits for an event. */
  handled: { key: string; ref: ScriptRef }[]
  /** Beginnings of names a script puts together. */
  built: { like: RegExp; length: number; ref: ScriptRef }[]
  /** Keys in a start that are none of the given events. */
  unknown: { key: string; ref: ScriptRef }[]
}

const STARTS = /\btrigger_(?:dilemma|incident|custom_dilemma|custom_incident)\w*\s*\(/
const LITERAL = /"([^"\n]+)"|'([^'\n]+)'/g
const indent = (l: string) => l.length - l.trimStart().length

/**
 * What the scripts say about the given events. A start counts for the event named in the call or in the variable it is
 * given (the nearest value above, "local dilemma_key = …"). Inside a listener that checks `context:dilemma() == "x"`
 * the start follows x, and the choice is read from the `if choice == n` block around it (by how far the lines are indented).
 */
export function readScripts(scripts: LuaFile[], keys: Iterable<string>): ScriptFacts {
  const known = new Set(keys)
  const out: ScriptFacts = { starts: [], named: [], handled: [], built: [], unknown: [] }
  for (const { file, text } of scripts) {
    const raw = text.split(/\r?\n/)
    const lines = luaLines(text)
    const ref = (i: number): ScriptRef => {
      const from = Math.max(0, i - 4)
      return { file, line: i + 1, from: from + 1, code: raw.slice(from, i + 5).map((l) => l.replace(/\t/g, '    ').slice(0, 240)) }
    }
    const vars = new Map<string, string>()
    let after: string[] = []
    let afterAt = -1
    let choice: { n: number; at: number } | null = null
    lines.forEach((l, i) => {
      if (!l.trim()) return
      for (const m of l.matchAll(/(?:"([^"\n]{4,})"|'([^'\n]{4,})')(\s*\.\.)?/g)) {
        const s = m[1] ?? m[2]
        const parts = s.split(/%[sd]/)
        if (!/^\w[\w %]*$/.test(s) || !(m[3] || parts.length > 1) || parts[0].length < 4) continue
        out.built.push({ like: new RegExp(`^${parts.join('\\w+')}${m[3] ? '' : '$'}`), length: parts.join('').length, ref: ref(i) })
      }
      if (/\badd_listener\s*\(/.test(l)) { after = []; afterAt = -1; choice = null }
      if (choice && indent(l) <= choice.at && !/\bchoice\b/.test(l)) choice = null // the block ended (or its else began)
      const asked = /\bdilemma\s*\(\s*\)\s*==|\bdilemma_key\s*==|\bincident\s*\(\s*\)\s*==/.test(l)
      const pick = /\bchoice(?:_key)?\b(?:\s*\(\s*\))?\s*==\s*(\d)/.exec(l)
      if (pick) choice = { n: Number(pick[1]), at: indent(l) }
      const found = [...l.matchAll(LITERAL)].map((m) => m[1] ?? m[2]).filter((k) => known.has(k))
      const start = STARTS.test(l)
      if (start) {
        // The call's own text, or the variable it passes.
        let hit = found
        if (!hit.length) {
          const args = l.slice(l.search(STARTS)).match(/[A-Za-z_]\w*/g) ?? []
          hit = args.slice(1).map((a) => vars.get(a)).filter((k): k is string => !!k).slice(0, 1)
        }
        const call = /\btrigger_(?:dilemma|incident)(?:_raw)?\s*\(.*?,\s*(?:"([^"\n]+)"|'([^'\n]+)')\s*[,)]/.exec(l)
        const named = call?.[1] ?? call?.[2]
        if (named && !known.has(named)) out.unknown.push({ key: named, ref: ref(i) })
        for (const key of hit) out.starts.push({ key, kind: /\btrigger_(?:custom_)?incident/.test(l) ? 'incident' : 'dilemma', ref: ref(i), ...(after.length ? { after, ...(choice ? { choice: choice.n } : {}) } : {}) })
      } else if (asked && found.length) {
        // "or context:dilemma() == …" on the next lines asks for several events at once.
        after = afterAt >= 0 && i - afterAt <= 1 ? [...after, ...found] : found
        afterAt = i
        choice = pick ? choice : null
        for (const key of found) out.handled.push({ key, ref: ref(i) })
      } else if (found.length) {
        const set = /^\s*(?:local\s+)?([A-Za-z_]\w*)\s*=\s*["']/.exec(l)
        for (const key of found) if (!set) out.named.push({ key, ref: ref(i) })
        if (set) vars.set(set[1], found[0])
      }
      const other = /^\s*(?:local\s+)?([A-Za-z_]\w*)\s*=/.exec(l)
      if (other && !found.length) vars.delete(other[1]) // the variable holds something else from here on
    })
    // A value nobody in this file passes to a start is still a place that names the event.
    lines.forEach((l, i) => {
      const set = /^\s*(?:local\s+)?[A-Za-z_]\w*\s*=\s*(?:"([^"\n]+)"|'([^'\n]+)')/.exec(l)
      const key = set?.[1] ?? set?.[2]
      if (key && known.has(key) && !out.starts.some((s) => s.key === key && s.ref.file === file)) out.named.push({ key, ref: ref(i) })
    })
  }
  return out
}

// ---- events --------------------------------------------------------------------------------------------------------

const str = (v: Row[string] | undefined) => (typeof v === 'string' ? v : '')
/** Texts a table still carries from its template ("dummy"); the game shows the text from the .loc file instead. */
const clean = (v: string | undefined) => (v ?? '').trim()
const PLACEHOLDER = /place_?-?holder/i

export function buildEvents(input: EventInput): Pick<EventReport, 'events' | 'scenes' | 'unknown'> {
  const rows = (t: string) => input.tables[t] ?? []
  const text = (key: string) => clean(input.text(key.toLowerCase()))
  const titleOf = (kind: EventKind, key: string) => text(`${kind}s_localised_title_${key}`)

  const events = new Map<string, ModEvent>() // by id
  /** The event a table or script means: of its kind when two share the key. */
  const get = (key: string, kind?: EventKind): ModEvent | undefined => {
    const twin = events.get(`incident:${key}`)
    if (twin && kind === 'incident') return twin
    const e = events.get(key)
    return kind && twin && e?.kind !== kind ? undefined : e
  }
  for (const kind of ['dilemma', 'incident'] as const) {
    for (const r of rows(`${kind}s_tables`)) {
      const key = str(r.key)
      if (!key || /^-{3,}/.test(key) || // a line some modders put between their rows
         get(key)?.kind === kind || events.has(`incident:${key}`)) continue
      const id = events.has(key) ? `incident:${key}` : key
      const image = str(r.ui_image)
      events.set(id, {
        id, key, kind, title: titleOf(kind, key), text: text(`${kind}s_localised_description_${key}`), image, picture: image ? input.picture(image) : undefined, ...(input.ofGame?.(kind, key) ? { ofGame: true } : {}), ...(r[`is_large_${kind}`] === true ? { large: true } : {}),
        choices: [], next: [], payloads: [], startedBy: r.generate === true ? [{ by: 'game' }] : [], handledBy: [], problems: []
      })
    }
  }

  const choiceOf = (dilemma: string, choice: string): EventChoice | null => {
    const e = get(dilemma, 'dilemma')
    if (!e || e.kind !== 'dilemma' || !choice) return null
    let c = e.choices.find((x) => x.key === choice)
    if (!c) {
      const at = `cdir_events_dilemma_choice_details_localised_choice_`
      c = { key: choice, label: text(`${at}label_${dilemma}${choice}`), text: text(`${at}title_${dilemma}${choice}`), next: [], payloads: [] }
      e.choices.push(c)
    }
    return c
  }
  for (const r of rows('cdir_events_dilemma_choice_details_tables')) choiceOf(str(r.dilemma_key), str(r.choice_key))

  const payload = (r: Row) => [str(r.payload_key), str(r.value)].filter(Boolean).join(' ')
  for (const r of rows('cdir_events_dilemma_payloads_tables')) choiceOf(str(r.dilemma_key), str(r.choice_key))?.payloads.push(payload(r))
  for (const r of rows('cdir_events_incident_payloads_tables')) get(str(r.incident_key), 'incident')?.payloads.push(payload(r))

  const add = (list: EventNext[], n: EventNext) => { if (!list.some((x) => x.key === n.key && x.kind === n.kind)) list.push(n) }
  const follow = (fromKind: 'dilemma' | 'incident' | undefined, from: string, choice: string | null, kind: EventKind, key: string, ref?: ScriptRef) => {
    if (!key) return
    const title = titleOf(kind, key)
    const source = get(from, fromKind)
    const c = choice ? choiceOf(from, choice) : null
    if (source) add(c ? c.next : source.next, { kind, key, title, ...(ref ? { ref } : {}) })
    const target = get(key, kind)
    if (!target || !source) return
    const known = target.startedBy.find((s) => s.by === 'event' && s.key === from)
    if (known && known.by === 'event') { if (known.choice !== c?.label) delete known.choice } // more than one choice leads here
    else target.startedBy.push({ by: 'event', kind: source.kind, key: from, title: source.title, ...(c?.label && source.choices.length > 1 ? { choice: c.label } : {}), ...(ref ? { ref } : {}) })
  }
  for (const r of rows('cdir_events_dilemma_followup_dilemmas_tables')) follow('dilemma', str(r.dilemma_key), str(r.choice_key), 'dilemma', str(r.followup_dilemma_key))
  for (const r of rows('cdir_events_dilemma_incidents_tables')) follow('dilemma', str(r.dilemma_key), str(r.choice_key), 'incident', str(r.incident_key))
  for (const r of rows('cdir_events_dilemma_followup_missions_tables')) follow('dilemma', str(r.dilemma_key), str(r.choice_key), 'mission', str(r.followup_mission_key))
  for (const r of rows('cdir_events_incident_followup_dilemmas_tables')) follow('incident', str(r.incident_key), null, 'dilemma', str(r.followup_dliemma_key))
  for (const r of rows('cdir_events_incident_followup_incidents_tables')) follow('incident', str(r.incident_key), null, 'incident', str(r.followup_incident_key))
  for (const r of rows('cdir_events_incident_followup_missions_tables')) follow('incident', str(r.incident_key), null, 'mission', str(r.followup_mission_key))
  const mission = (key: string, kind: EventKind, target: string) => {
    const e = get(target, kind)
    if (e && !e.startedBy.some((s) => s.by === 'event' && s.key === key)) e.startedBy.push({ by: 'event', kind: 'mission', key, title: titleOf('mission', key) })
  }
  for (const r of rows('cdir_events_mission_followup_dilemmas_tables')) mission(str(r.mission_key), 'dilemma', str(r.followup_dilemma_key))
  for (const r of rows('cdir_events_mission_incidents_tables')) mission(str(r.mission_key), 'incident', str(r.incident_key))

  // Scripts: an answer to another event is what follows that event, everything else starts it on its own.
  const facts = readScripts(input.scripts, [...events.values()].map((e) => e.key))
  for (const s of facts.starts) {
    const e = get(s.key, s.kind) ?? get(s.key)!
    const from = (s.after ?? []).filter((k) => k !== s.key)
    for (const k of from) {
      const choices = get(k)!.choices.map((c) => c.key).sort((a, b) => choiceRank(a) - choiceRank(b))
      follow(undefined, k, s.choice === undefined ? null : choices[s.choice] ?? null, e.kind, s.key, s.ref)
    }
    if (!from.length) e.startedBy.push({ by: 'script', ref: s.ref })
  }
  for (const h of facts.handled) get(h.key)!.handledBy.push(h.ref)
  for (const n of facts.named) get(n.key)!.startedBy.push({ by: 'named', ref: n.ref })

  for (const e of events.values()) {
    if (!e.startedBy.length && !e.ofGame) {
      const best = facts.built.filter((b) => b.like.test(e.key)).sort((a, b) => b.length - a.length)[0]
      if (best) e.startedBy.push({ by: 'built', ref: best.ref })
    }
    if (!e.startedBy.length && !e.ofGame) for (const table of input.otherTables?.(e.key) ?? []) e.startedBy.push({ by: 'table', table })
    e.choices.sort((a, b) => choiceRank(a.key) - choiceRank(b.key))
    if (!e.title && !e.ofGame) e.problems.push('title') // the game fills some texts of its own events by itself
    if (!e.text && !e.ofGame) e.problems.push('text')
    if (e.image && !e.picture) e.problems.push('picture')
    if (PLACEHOLDER.test(e.image) || /^(place_?-?holder|dummy|(dilemma|incident) title)$/i.test(plain(e.title))) e.problems.push('placeholder')
    if (e.choices.some((c) => !c.label)) e.problems.push('label')
    if (!e.startedBy.length && !e.ofGame) e.problems.push('start')
  }
  const list = [...events.values()]
  const unknown = facts.unknown.filter((u) => !input.ofGame?.('dilemma', u.key) && !input.ofGame?.('incident', u.key))
  return { events: list, scenes: scenes(list), unknown }
}

// ---- scenes --------------------------------------------------------------------------------------------------------

/** "First Steps (3/10)" → its name, number and how many there are. */
export function numbered(title: string): { name: string; n: number; of: number } | null {
  const m = /^(.*?)\s*[([]\s*(\d{1,2})\s*\/\s*(\d{1,2})\s*[)\]]?\s*$/.exec(plain(title))
  return m ? { name: m[1].trim(), n: Number(m[2]), of: Number(m[3]) } : null
}
/** The key without its last part: "kerb_elsp_1_3" → "kerb_elsp_1". */
const stem = (key: string) => key.replace(/_?[^_]{1,12}$/, '') || key

/**
 * Puts events that tell one story together: numbered titles that go on ("(2/7)" after "(1/7)"), the same title again, or a
 * key that continues the first one's. Incidents join the scene they end (their own number, or the dilemma that leads to them).
 */
export function scenes(events: ModEvent[]): EventScene[] {
  type Scene = { events: ModEvent[]; n: number; of: number }
  const out: Scene[] = []
  const fits = (s: Scene, e: ModEvent): boolean => {
    const first = s.events[0]
    const num = numbered(e.title)
    if (num) return num.n > 1 && s.of === num.of && num.n > s.n && num.n <= s.n + 3 && stem(first.key) === stem(e.key)
    if (s.of) return false
    const name = plain(e.title).toLowerCase()
    return (!!name && name === plain(first.title).toLowerCase() && e.key.slice(0, 4) === first.key.slice(0, 4)) || e.key.startsWith(`${first.key}_`)
  }
  const put = (e: ModEvent, s: Scene | undefined) => {
    const num = numbered(e.title)
    if (s) { s.events.push(e); if (num) s.n = num.n } else out.push({ events: [e], n: num?.n ?? 0, of: num?.of ?? 0 })
  }
  for (const e of events.filter((x) => x.kind === 'dilemma')) {
    const last = out[out.length - 1]
    put(e, last && fits(last, e) ? last : undefined)
  }
  const told = out.length
  for (const e of events.filter((x) => x.kind === 'incident')) {
    const from = e.startedBy.filter((s) => s.by === 'event' && s.kind === 'dilemma').map((s) => (s as { key: string }).key)
    const home = from.length === 1 ? out.find((s) => s.events.some((x) => x.key === from[0])) : undefined
    const num = numbered(e.title)
    const ends = num ? out.slice(0, told).find((s) => s.of === num.of && s.n === num.n - 1 && stem(s.events[0].key) === stem(e.key)) : undefined
    const last = out.length > told ? out[out.length - 1] : undefined
    put(e, home ?? ends ?? (last && fits(last, e) ? last : undefined))
  }
  return out.map((s) => {
    const titled = s.events.find((e) => e.title)
    return { name: titled ? numbered(titled.title)?.name || plain(titled.title) : s.events[0].key, events: s.events.map((e) => e.id) }
  })
}

// ---- the game's text ------------------------------------------------------------------------------------------------

export interface TextPart { text: string; color?: string; bold?: boolean; italic?: boolean; /** A picture in the text: its path in the packs. */ image?: string }

/** The game's marks in a text ([[col:red]]…[[/col]], [[b]], [[i]], [[img:path]][[/img]], "\n") as pieces to show. Unknown marks are dropped. */
export function gameText(text: string): TextPart[] {
  const out: TextPart[] = []
  const colors: string[] = []
  let bold = 0
  let italic = 0
  let skip = false
  const push = (s: string) => {
    if (!s || skip) return
    const color = colors[colors.length - 1]
    out.push({ text: s, ...(color ? { color } : {}), ...(bold > 0 ? { bold: true } : {}), ...(italic > 0 ? { italic: true } : {}) })
  }
  for (const part of text.replace(/\\\\n|\\n/g, '\n').split(/(\[\[[^\]]*\]\])/)) {
    const m = /^\[\[(\/?)(\w+)(?::([^\]]*))?\]\]$/.exec(part)
    if (!m) { push(part); continue }
    const [, close, name, value] = m
    if (name === 'col') close ? colors.pop() : colors.push(value ?? '')
    else if (name === 'b') bold += close ? -1 : 1
    else if (name === 'i') italic += close ? -1 : 1
    else if (name === 'img') {
      if (!close && value) out.push({ text: '', image: value.replace(/\\/g, '/').toLowerCase() })
    } else if (name === 'tooltip' || name === 'url' || name === 'sl') skip = false
  }
  return out
}
/** The same text without any marks. */
export const plain = (text: string): string => gameText(text).map((p) => p.text).join('').trim()

/** The line for a Lua console mod that starts the event for the player. */
export const startCommand = (e: Pick<ModEvent, 'kind' | 'key'>): string =>
  e.kind === 'dilemma' ? `cm:trigger_dilemma(cm:get_local_faction_name(true), "${e.key}")` : `cm:trigger_incident(cm:get_local_faction_name(true), "${e.key}", true)`

// ---- pictures -------------------------------------------------------------------------------------------------------

/** Size of a PNG or JPEG and a folder of somebody's PC its file names, from the file's first bytes. */
export function pictureFacts(b: Uint8Array): { width?: number; height?: number; folder?: string } {
  const u16 = (i: number) => (b[i] << 8) | b[i + 1]
  const u32 = (i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0
  let size: { width?: number; height?: number } = {}
  if (b.length > 24 && u32(0) === 0x89504e47) size = { width: u32(16), height: u32(20) }
  else if (b.length > 4 && u16(0) === 0xffd8) {
    for (let i = 2; i + 9 < b.length && b[i] === 0xff; i += 2 + u16(i + 2)) {
      const marker = b[i + 1]
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) { size = { width: u16(i + 7), height: u16(i + 5) }; break }
    }
  }
  let s = ''
  for (let i = 0; i < b.length; i++) s += b[i] >= 32 && b[i] < 127 ? String.fromCharCode(b[i]) : '\n'
  const folder = /(?:[A-Za-z]:[\\/]Users|\/(?:home|Users))[\\/][^\n\\/<>"|]{1,60}(?:[\\/][^\n<>"|]{0,200})?/.exec(s)?.[0]
  return { ...size, ...(folder ? { folder } : {}) }
}

// ---- editing -------------------------------------------------------------------------------------------------------------

/** An event while it is edited: all its texts, and the follow-ups the tables hold (a script's stay in the script). */
export interface EventForm {
  kind: 'dilemma' | 'incident'
  key: string
  isNew?: boolean
  title: string
  text: string
  image: string
  large: boolean
  picture?: { file: string; preview: string }
  choices: { key: string; label: string; text: string; follow: EventLink[] }[]
  follow: EventLink[]
}

const tableLinks = (next: EventNext[]): EventLink[] => next.flatMap((n) => (n.ref || n.kind === 'mission' ? [] : [{ kind: n.kind, key: n.key }]))

export const formOf = (e: ModEvent): EventForm => ({
  kind: e.kind, key: e.key, title: e.title, text: e.text, image: e.image, large: !!e.large,
  choices: e.choices.map((c) => ({ key: c.key, label: c.label, text: c.text, follow: tableLinks(c.next) })), follow: e.kind === 'incident' ? tableLinks(e.next) : []
})

/** A new event: empty with one choice, or like another one. */
export const newForm = (key: string, like?: ModEvent): EventForm => like
  ? { ...formOf(like), key, isNew: true, follow: [], choices: formOf(like).choices.map((c) => ({ ...c, follow: [] })) }
  : { kind: 'dilemma', key, isNew: true, title: '', text: '', image: '', large: true, choices: [{ key: CHOICES[0], label: '', text: '', follow: [] }], follow: [] }

/** What to save: only texts that were changed, so those of the game or another pack are not copied into this one. */
export function draftOf(f: EventForm, was?: ModEvent): EventDraft {
  const changed = (now: string, before: string | undefined) => (f.isNew || now !== before ? now : undefined)
  return {
    kind: f.kind, key: f.key.trim(), ...(f.isNew ? { isNew: true } : {}), title: changed(f.title, was?.title), text: changed(f.text, was?.text),
    image: f.image.trim(), large: f.large, ...(f.picture ? { picture: f.picture.file } : {}),
    choices: f.kind === 'incident' ? [] : f.choices.map((c) => {
      const old = was?.choices.find((x) => x.key === c.key)
      return { key: c.key, label: changed(c.label, old?.label), text: changed(c.text, old?.text), follow: c.follow.filter((l) => l.key) }
    }),
    follow: f.follow.filter((l) => l.key)
  }
}

/** Is there something to save? */
export const isChanged = (f: EventForm, was?: ModEvent): boolean => !was || !!f.picture || JSON.stringify(f) !== JSON.stringify(formOf(was))

/** The next free choice key; undefined when all eight are taken. */
export const freeChoice = (f: EventForm): string | undefined => CHOICES.find((k) => !f.choices.some((c) => c.key === k))

/** The key of a new event after the one shown: "intro_2" → "intro_3", else with "_2" behind it. */
export function nextKey(key: string, taken: (key: string) => boolean): string {
  const m = /^(.*?)(\d+)$/.exec(key)
  const base = m ? m[1] : `${key}_`
  for (let n = m ? Number(m[2]) + 1 : 2; ; n++) if (!taken(base + n)) return base + n
}
