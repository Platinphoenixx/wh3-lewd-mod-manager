import { createHash, randomInt } from 'node:crypto'
import { basename } from 'node:path'
import type { GameScan } from '@shared/api'
import type { EventDraft, EventLink } from '@shared/events'
import { fieldsOf, newLoc, newTable, openLoc, openTable, READS, writeLoc, writeTable, type LocFile, type TableFile } from './dbtable'
import { locateFiles, readPackFiles } from './pack'
import { changePack, stampOf, storedFiles, type PackChange } from './packwrite'
import { readJson, writeJson } from './store'

/**
 * Modding → Events → Edit: writes an event into the modder's own pack – its texts (.loc), its tables and its picture. Only
 * local packs: Steam puts a Workshop mod's files back with the next update. Only files that change are written anew, and only
 * when the app can write them back byte for byte; the state before is kept, so the last saves can be taken back.
 */

export const isLocal = (path: string, scan: GameScan): boolean => {
  const p = path.replace(/\\/g, '/').toLowerCase()
  if (/\/workshop\/(content|downloads)\//.test(p)) return false
  const known = scan.packs.find((x) => x.path.replace(/\\/g, '/').toLowerCase() === p)
  if (known) return known.source === 'data'
  // A pack of the game itself lies in its data folder without being one of the player's mods.
  const data = scan.dataPath?.replace(/\\/g, '/').toLowerCase()
  return !data || !p.startsWith(`${data}/`)
}

/** The versions the game has since 9.0, for a table the mod does not bring yet. */
const NEW: Record<string, number> = {
  dilemmas_tables: 3, incidents_tables: 7, cdir_events_dilemma_choice_details_tables: 4, cdir_events_dilemma_followup_dilemmas_tables: 0,
  cdir_events_dilemma_incidents_tables: 0, cdir_events_incident_followup_dilemmas_tables: 0, cdir_events_incident_followup_incidents_tables: 0,
  cdir_events_dilemma_option_junctions_tables: 1
}
const same = (a: unknown, b: string) => typeof a === 'string' && a === b
const CHOICE_TEXT = 'cdir_events_dilemma_choice_details_localised_choice_'

/** A pack's event tables and texts, opened to change them. */
export class EventFiles {
  readonly tables: TableFile[] = []
  readonly locs: LocFile[] = []
  private readonly broken: string[] = []
  private readonly changed = new Set<TableFile | LocFile>()

  constructor(files: { path: string; data: Buffer | null }[], private readonly name: string) {
    for (const f of files) {
      const table = f.path.startsWith('db/') ? f.path.split('/')[1] : ''
      const open = !f.data ? null : table ? openTable(f.path, table, f.data) : openLoc(f.path, f.data)
      if (!open) this.broken.push(f.path)
      else if ('rows' in open) this.tables.push(open)
      else this.locs.push(open)
    }
  }

  private of(table: string): TableFile[] { return this.tables.filter((t) => t.table === table) }
  private touch(f: TableFile | LocFile): void { this.changed.add(f) }

  /** The file new rows of a table go into: the one with the mod's other rows, else a new one next to its events. */
  private home(table: string): TableFile {
    const at = this.of(table).sort((a, b) => b.rows.length - a.rows.length)[0]
    if (at) return at
    if (this.broken.some((p) => p.startsWith(`db/${table}/`))) throw new Error(`The table ${table} has a format the app cannot write.`)
    const events = [...this.of('dilemmas_tables'), ...this.of('incidents_tables')][0]
    const file = newTable(`db/${table}/${events ? events.path.split('/').pop() : this.name}`, table, NEW[table])
    this.tables.push(file)
    return file
  }
  private add(table: string, row: TableFile['rows'][number]): void {
    const file = this.home(table)
    const empty = Object.fromEntries(fieldsOf(table, file.version).map((f) => [f, null]))
    file.rows.push({ ...empty, ...row })
    this.touch(file)
  }
  private drop(table: string, gone: (row: TableFile['rows'][number]) => boolean): void {
    for (const f of this.of(table)) {
      const left = f.rows.filter((r) => !gone(r))
      if (left.length === f.rows.length) continue
      f.rows = left
      this.touch(f)
    }
  }
  private rows(table: string): TableFile['rows'] { return this.of(table).flatMap((t) => t.rows) }

  /** `text` undefined: it stays as it is. */
  setText(key: string, text: string | undefined, near: string): void {
    if (text === undefined) return
    const want = key.toLowerCase()
    let found = false
    for (const f of this.locs) for (const t of f.texts) {
      if (t.key.toLowerCase() !== want) continue
      found = true
      if (t.text !== text) { t.text = text; this.touch(f) }
    }
    if (found || !text) return
    // Next to the event's other texts, else where the mod keeps texts of this kind.
    const has = (test: (k: string) => boolean) => this.locs.find((f) => f.texts.some((t) => test(t.key.toLowerCase())))
    let file = has((k) => k.endsWith(near.toLowerCase())) ?? has((k) => /^(dilemmas|incidents)_localised_/.test(k))
    if (!file) {
      file = newLoc(`text/db/${this.name}.loc`)
      this.locs.push(file)
    }
    file.texts.push({ key, text, mark: 1 })
    this.touch(file)
  }
  private dropTexts(keys: Set<string>): void {
    for (const f of this.locs) {
      const left = f.texts.filter((t) => !keys.has(t.key.toLowerCase()))
      if (left.length !== f.texts.length) { f.texts = left; this.touch(f) }
    }
  }

  /** The events that show a picture (by its name in the tables). */
  shows(image: string): string[] {
    const want = image.replace(/\\/g, '/').toLowerCase()
    return ['dilemma', 'incident'].flatMap((kind) => this.rows(`${kind}s_tables`).filter((r) => String(r.ui_image ?? '').replace(/\\/g, '/').toLowerCase() === want).map((r) => `${kind}:${String(r.key)}`))
  }

  private links(table: string, from: Record<string, string>, field: string, want: string[]): void {
    const mine = (r: TableFile['rows'][number]) => Object.entries(from).every(([k, v]) => same(r[k], v))
    const now = this.rows(table).filter(mine).map((r) => String(r[field]))
    this.drop(table, (r) => mine(r) && !want.includes(String(r[field])))
    for (const key of want) if (!now.includes(key)) this.add(table, { ...from, [field]: key })
  }

  save(d: EventDraft): void {
    const table = `${d.kind}s_tables`
    const large = `is_large_${d.kind}`
    const row = { key: d.key, ui_image: d.image, [large]: d.large }
    if (d.isNew) {
      if (this.rows(table).some((r) => same(r.key, d.key))) throw new Error(`There is already an event with the key ${d.key}.`)
      this.add(table, { generate: false, localised_title: '', localised_description: '', prioritized: false, prioritised: false, event_category: 'Event', sepia_fade: 0, use_revealing_text: false,
        ...(d.kind === 'dilemma' ? { sound_popup_override: 'UI_CAM_EVENT_Dilemma' } : {}), ...row })
    } else {
      let found = false
      for (const f of this.of(table)) for (const r of f.rows) {
        if (!same(r.key, d.key)) continue
        found = true
        for (const [k, v] of Object.entries(row)) if (k in r && r[k] !== v) { r[k] = v; this.touch(f) }
      }
      if (!found) throw new Error(`The event ${d.key} is not in this pack any more.`)
    }
    this.setText(`${d.kind}s_localised_title_${d.key}`, d.title, d.key)
    this.setText(`${d.kind}s_localised_description_${d.key}`, d.text, d.key)
    const byKind = (l: EventLink[], kind: EventLink['kind']) => [...new Set(l.filter((x) => x.kind === kind && x.key).map((x) => x.key))]
    if (d.kind === 'incident') {
      this.links('cdir_events_incident_followup_dilemmas_tables', { incident_key: d.key }, 'followup_dliemma_key', byKind(d.follow, 'dilemma'))
      this.links('cdir_events_incident_followup_incidents_tables', { incident_key: d.key }, 'followup_incident_key', byKind(d.follow, 'incident'))
      return d.follow.forEach((l) => this.chance(l))
    }
    const details = 'cdir_events_dilemma_choice_details_tables'
    const keep = new Set(d.choices.map((c) => c.key))
    const gone = new Set<string>()
    for (const t of [details, 'cdir_events_dilemma_payloads_tables', 'cdir_events_dilemma_followup_dilemmas_tables', 'cdir_events_dilemma_followup_missions_tables', 'cdir_events_dilemma_incidents_tables'])
      this.drop(t, (r) => same(r.dilemma_key, d.key) && !keep.has(String(r.choice_key)) && !!gone.add(String(r.choice_key)))
    this.dropTexts(new Set([...gone].flatMap((c) => ['label', 'title'].map((x) => `${CHOICE_TEXT}${x}_${d.key}${c}`.toLowerCase()))))
    for (const c of d.choices) {
      if (!this.rows(details).some((r) => same(r.dilemma_key, d.key) && same(r.choice_key, c.key))) this.add(details, { dilemma_key: d.key, choice_key: c.key })
      this.setText(`${CHOICE_TEXT}label_${d.key}${c.key}`, c.label, `${d.key}${c.key}`)
      this.setText(`${CHOICE_TEXT}title_${d.key}${c.key}`, c.text, `${d.key}${c.key}`)
      this.links('cdir_events_dilemma_followup_dilemmas_tables', { dilemma_key: d.key, choice_key: c.key }, 'followup_dilemma_key', byKind(c.follow, 'dilemma'))
      this.links('cdir_events_dilemma_incidents_tables', { dilemma_key: d.key, choice_key: c.key }, 'incident_key', byKind(c.follow, 'incident'))
      c.follow.forEach((l) => this.chance(l))
    }
  }

  /**
   * A dilemma that follows another one has VAR_FOLLOWUP_CHANCE in its options in every mod looked at (100 = always); one the
   * modder links here gets it when it has none. Incidents follow without it.
   */
  private chance(l: EventLink): void {
    const table = 'cdir_events_dilemma_option_junctions_tables'
    if (l.kind !== 'dilemma' || !this.rows('dilemmas_tables').some((r) => same(r.key, l.key))) return
    if (this.rows(table).some((r) => same(r.dilemma_key, l.key) && same(r.option_key, 'VAR_FOLLOWUP_CHANCE'))) return
    const ids = new Set(this.rows(table).map((r) => r.id))
    let id = 0
    do id = 10_000_000_000 + randomInt(80_000_000_000) ; while (ids.has(id))
    this.add(table, { dilemma_key: l.key, id, option_key: 'VAR_FOLLOWUP_CHANCE', value: '100', target: 'default' })
  }

  remove(kind: EventDraft['kind'], key: string): void {
    const choices = new Set(this.rows('cdir_events_dilemma_choice_details_tables').filter((r) => same(r.dilemma_key, key)).map((r) => String(r.choice_key)))
    this.drop(`${kind}s_tables`, (r) => same(r.key, key))
    for (const t of new Set(this.tables.map((x) => x.table))) {
      if (!t.startsWith('cdir_events_')) continue
      const fields = kind === 'dilemma' ? ['dilemma_key', 'followup_dilemma_key', 'followup_dliemma_key'] : ['incident_key', 'followup_incident_key']
      this.drop(t, (r) => fields.some((f) => same(r[f], key)))
    }
    this.dropTexts(new Set([`${kind}s_localised_title_${key}`, `${kind}s_localised_description_${key}`, `${kind}s_button_text_${key}`,
      ...(kind === 'dilemma' ? [...choices].flatMap((c) => ['label', 'title'].map((x) => `${CHOICE_TEXT}${x}_${key}${c}`)) : [])].map((k) => k.toLowerCase())))
  }

  changes(): PackChange[] {
    return [...this.changed].map((f) => ({ path: f.path, data: 'rows' in f ? writeTable(f) : writeLoc(f) }))
  }
}

// ---- saving and taking back ---------------------------------------------------------------------------------------------

interface UndoStep { /** The pack after the save: only then can it be taken back. */ after: string; files: { path: string; data: string | null; compressed?: boolean }[] }
const undoFile = (path: string) => `modding-undo/${createHash('sha1').update(path.toLowerCase()).digest('hex').slice(0, 16)}.json`
const STEPS = 10
const steps = (path: string) => readJson<UndoStep[]>(undoFile(path), []).catch((): UndoStep[] => [])

export async function canUndo(path: string): Promise<boolean> {
  const last = (await steps(path))[0]
  return !!last && last.after === (await stampOf(path).catch(() => ''))
}

async function write(path: string, changes: PackChange[], stamp: string): Promise<void> {
  if (!changes.length) return
  const before = await storedFiles(path, changes.map((c) => c.path))
  const old = (await canUndo(path)) ? await steps(path) : [] // steps before another program's save do not fit any more
  await changePack(path, changes, stamp)
  await writeJson(undoFile(path), [{ after: await stampOf(path), files: before.map((f) => ({ ...f, data: f.data?.toString('base64') ?? null })) }, ...old].slice(0, STEPS))
}

export async function undoSave(path: string): Promise<void> {
  const all = await steps(path)
  if (!all.length || !(await canUndo(path))) throw new Error('The pack was changed since. There is nothing to take back.')
  await changePack(path, all[0].files.map((f) => ({ ...f, data: f.data === null ? null : Buffer.from(f.data, 'base64') })), all[0].after)
  const left = all.slice(1)
  if (left.length) left[0].after = await stampOf(path) // the state before is the one the step before left behind
  await writeJson(undoFile(path), left)
}

const openFiles = async (path: string) =>
  new EventFiles(await readPackFiles(path, (p) => (p.startsWith('db/') && READS.has(p.split('/')[1])) || (p.startsWith('text/') && p.endsWith('.loc'))),
    `${basename(path).replace(/\.pack$/i, '').replace(/[^A-Za-z0-9_]+/g, '_').toLowerCase()}_events`)

let queue: Promise<unknown> = Promise.resolve()
/** One change at a time. */
const inTurn = <T>(run: () => Promise<T>): Promise<T> => {
  const next = queue.then(run, run)
  queue = next.catch(() => {})
  return next
}

/** Saves an event; `toPng` turns the picked picture file into a PNG without what the program that made it wrote into it. */
export const saveEvent = (path: string, stamp: string, draft: EventDraft, toPng: (file: string) => Promise<Buffer>): Promise<void> => inTurn(async () => {
  if (!/^[\w][\w .-]*$/.test(draft.key)) throw new Error('A key may have letters, digits and _.')
  const files = await openFiles(path)
  const changes: PackChange[] = []
  if (draft.picture) {
    // Over the event's own picture; one another event shows too, or that lies in another pack, stays: a new name then.
    const inPack = await locateFiles(path, (p) => p.startsWith('ui/eventpics/'))
    const at = (name: string) => `ui/eventpics/${name.replace(/\\/g, '/').toLowerCase()}.png`
    const free = (name: string) => files.shows(name).every((e) => e === `${draft.kind}:${draft.key}`)
    let name = draft.image && inPack.has(at(draft.image)) && free(draft.image) ? draft.image : draft.key
    for (let n = 2; !free(name) || (name !== draft.image && name !== draft.key && inPack.has(at(name))); n++) name = `${draft.key}_${n}`
    changes.push({ path: at(name), data: await toPng(draft.picture) })
    draft = { ...draft, image: name }
  }
  files.save(draft)
  await write(path, [...files.changes(), ...changes], stamp)
})

export const removeEvent = (path: string, stamp: string, kind: EventDraft['kind'], key: string): Promise<void> => inTurn(async () => {
  const files = await openFiles(path)
  files.remove(kind, key)
  await write(path, files.changes(), stamp)
})
export const undoEvent = (path: string): Promise<void> => inTurn(() => undoSave(path))
