import { useContext, useEffect, useId, useRef, useState } from 'react'
import { draftOf, freeChoice, isChanged, plain, type EventForm, type EventLink, type EventReport, type ModEvent } from '@shared/events'
import { EventColors, GameText, pictureUrl } from './EventText'
import { mark, t } from './i18n'

/** What main answers when a save does not work (modedit.ts, packwrite.ts), marked for translation. */
export const SAVE_ERRORS = [
  mark('Another program has the pack open (the game, for example). Close it and save again.'), mark('The pack was saved by another program in the meantime. Nothing was changed.'),
  mark('Only packs on your PC can be changed, not Workshop mods.'), mark('The pack was changed since. There is nothing to take back.'),
  mark('This picture could not be read. PNG and JPEG work.'), mark('This pack is not installed any more.')
]

/**
 * Modding → Events → Edit: the event's own page with fields in it. What is typed is kept (Modding.tsx) until it is saved or
 * given up, also when another event is looked at in between. Saving writes into the modder's pack (main/modedit.ts).
 */
export function EventEditor({ form, was, report, onChange, onSaved, onCancel }: {
  form: EventForm
  /** The event as the pack has it; a new one has none. */
  was?: ModEvent
  report: EventReport
  onChange(f: EventForm): void
  onSaved(key: string): void
  onCancel(): void
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState(false)
  const names = useId()
  const set = (p: Partial<EventForm>) => { setError(''); onChange({ ...form, ...p }) }
  const stamp = `${report.size}:${report.mtime}`
  const run = async (what: Promise<{ error?: string }>, key: string) => {
    setBusy(true)
    const r = await what.catch((e) => ({ error: String(e) }))
    setBusy(false)
    if (r.error) setError(t(r.error))
    else onSaved(key)
  }
  const save = () => {
    const key = form.key.trim()
    if (form.isNew && !/^\w+$/.test(key)) return setError(t('A key may have letters, digits and _.'))
    if (form.isNew && report.events.some((e) => e.key === key)) return setError(t('There is already an event with this key.'))
    if (busy || !isChanged(form, was)) return
    void run(window.api.saveEvent(report.path, stamp, draftOf(form, was)), key)
  }
  const saveNow = useRef(save)
  saveNow.current = save
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveNow.current() } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const pickPicture = async () => {
    const r = await window.api.pickPicture()
    if (!r) return
    if ('error' in r) setError(t(r.error))
    else set({ picture: r })
  }
  // The name typed: shown when the mod has it, else what the pack showed before.
  const named = form.image.replace(/\\/g, '/').toLowerCase()
  const shown = form.picture?.preview ?? (was && form.image === was.image ? was.picture && pictureUrl(was.picture.path, report.mtime, 1400) : report.pictures.includes(named) ? pictureUrl(`ui/eventpics/${named}.png`, report.mtime, 1400) : undefined)
  const inScripts = !!was && (was.handledBy.length > 0 || was.startedBy.some((s) => s.by === 'script' || s.by === 'named' || (s.by === 'event' && s.ref)))

  return (
    <section className="m edit">
      <div className="bar">
        {form.isNew ? (
          <>
            <select value={form.kind} onChange={(e) => set({ kind: e.target.value as EventForm['kind'] })}><option value="dilemma">{t('Dilemma')}</option><option value="incident">{t('Incident')}</option></select>
            <input className="key" value={form.key} placeholder={t('key, e.g. my_event_1')} spellCheck={false} onChange={(e) => set({ key: e.target.value })} />
          </>
        ) : <><span>{form.kind === 'dilemma' ? t('Dilemma') : t('Incident')}</span><code>{form.key}</code></>}
        <span className="sp" />
        <button className="primary" disabled={busy || !isChanged(form, was)} title="Ctrl+S" onClick={save}>{busy ? t('Saving…') : t('Save to the pack')}</button>
        <button onClick={onCancel}>{t('Cancel')}</button>
      </div>
      {error && <p className="warn-text err">{error}</p>}
      <article className="game">
        {shown ? <img className="pic" src={shown} alt="" /> : <div className="pic none">{t('No picture')}</div>}
        <div className="picbar">
          <button onClick={() => void pickPicture()}>{t('Choose a picture…')}</button>
          {form.picture ? <span className="muted">{t('It is put into the pack when you save.')} <a onClick={() => set({ picture: undefined })}>{t('Take back')}</a></span>
            : <input list={names} value={form.image} placeholder={t('or the name of one in the mod')} spellCheck={false} onChange={(e) => set({ image: e.target.value })} />}
          <datalist id={names}>{report.pictures.map((p) => <option key={p} value={p} />)}</datalist>
          <label className="toggle"><input type="checkbox" checked={form.large} onChange={(e) => set({ large: e.target.checked })} /> {t('Large window')}</label>
        </div>
        <div className="body">
          <input className="title" value={form.title} placeholder={t('Title')} onChange={(e) => set({ title: e.target.value })} />
          <Marked value={form.text} placeholder={t('What happens?')} v={report.mtime} onChange={(text) => set({ text })} />
        </div>
        {form.kind === 'dilemma' ? (
          <div className="choices n1">
            {form.choices.map((c, i) => {
              const change = (p: Partial<typeof c>) => set({ choices: form.choices.map((x, k) => (k === i ? { ...x, ...p } : x)) })
              return (
                <div key={c.key}>
                  <div className="chead"><input value={c.label} placeholder={t('Choice {n}', { n: i + 1 })} onChange={(e) => change({ label: e.target.value })} />
                    {form.choices.length > 1 && <button className="link" title={t('Remove this choice')} onClick={() => set({ choices: form.choices.filter((_, k) => k !== i) })}>×</button>}</div>
                  <textarea rows={1} value={c.text} placeholder={t('Text below it (optional)')} onChange={(e) => change({ text: e.target.value })} />
                  <Follow links={c.follow} self={form.key} report={report} onChange={(follow) => change({ follow })} />
                </div>
              )
            })}
            {freeChoice(form) && <button className="more" onClick={() => set({ choices: [...form.choices, { key: freeChoice(form)!, label: '', text: '', follow: [] }] })}>+ {t('Choice')}</button>}
          </div>
        ) : <div className="choices n1"><div><Follow links={form.follow} self={form.key} report={report} onChange={(follow) => set({ follow })} /></div></div>}
      </article>
      {was && (
        <div className="del">
          {!sure ? <a onClick={() => setSure(true)}>{t('Delete this event…')}</a> : (
            <>
              <span>{t('Its texts, choices and links go too.')} {inScripts && <b className="warn-text">{t('A script still names it.')}</b>}</span>
              <button disabled={busy} onClick={() => void run(window.api.removeEvent(report.path, stamp, was.kind, was.key), '')}>{t('Delete')}</button>
              <button onClick={() => setSure(false)}>{t('Keep it')}</button>
            </>
          )}
        </div>
      )}
    </section>
  )
}

/** What the tables start after it: at most one dilemma and one incident, as every mod has it. */
function Follow({ links, self, report, onChange }: { links: EventLink[]; self: string; report: EventReport; onChange(l: EventLink[]): void }) {
  const [typed, setTyped] = useState('')
  const id = useId()
  const others = report.events.filter((e) => e.key !== self)
  const find = (l: EventLink) => report.events.find((e) => e.key === l.key && e.kind === l.kind)
  const add = (value: string) => {
    setTyped(value)
    const e = others.find((x) => x.key === value)
    if (!e) return
    onChange([...links.filter((l) => l.kind !== e.kind), { kind: e.kind, key: e.key }])
    setTyped('')
  }
  return (
    <div className="follow">
      <small>{t('Then')}</small>
      {links.map((l) => (
        <span key={l.kind + l.key} className="lk">{l.kind === 'incident' ? `${t('Incident')} ` : ''}<b>{plain(find(l)?.title ?? '') || l.key}</b> <button className="link" title={t('Remove')} onClick={() => onChange(links.filter((x) => x !== l))}>×</button></span>
      ))}
      <input list={id} value={typed} placeholder={links.length ? t('another event…') : t('nothing – or pick an event…')} spellCheck={false} onChange={(e) => add(e.target.value)} />
      {typed.length > 1 && <datalist id={id}>{others.filter((e) => `${e.key} ${plain(e.title)}`.toLowerCase().includes(typed.toLowerCase())).slice(0, 60).map((e) => <option key={e.id} value={e.key}>{plain(e.title)}</option>)}</datalist>}
    </div>
  )
}

const USUAL = ['green', 'yellow', 'red', 'dark_r', 'white', 'magic', 'fabulous_pink', 'orange', 'blue']
/** The event's text with the game's marks: buttons put them around what is selected; "Preview" shows them as the game does. */
function Marked({ value, placeholder, v, onChange }: { value: string; placeholder: string; v: number; onChange(s: string): void }) {
  const [look, setLook] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  const colors = useContext(EventColors)
  const wrap = (open: string, close: string) => {
    const el = box.current
    if (!el) return
    const { selectionStart: a, selectionEnd: b } = el
    el.focus()
    el.setRangeText(open + value.slice(a, b) + close, a, b)
    el.setSelectionRange(a + open.length, b + open.length)
    onChange(el.value)
  }
  const color = (name: string) => wrap(`[[col:${name}]]`, '[[/col]]')
  return (
    <div className="marked">
      <div className="tools">
        {!look && <>
          <button title={t('Bold')} onClick={() => wrap('[[b]]', '[[/b]]')}><b>B</b></button>
          <button title={t('Italic')} onClick={() => wrap('[[i]]', '[[/i]]')}><i>I</i></button>
          {USUAL.filter((c) => colors[c]).map((c) => <button key={c} className="dot" title={c} style={{ color: colors[c] }} onClick={() => color(c)}>●</button>)}
          <select value="" title={t('All colours')} onChange={(e) => e.target.value && color(e.target.value)}><option value="">{t('Colour…')}</option>{Object.keys(colors).sort().map((c) => <option key={c} value={c}>{c}</option>)}</select>
        </>}
        <span className="sp" />
        <a onClick={() => setLook(!look)}>{look ? t('Write') : t('Preview')}</a>
      </div>
      {look ? <div className="text"><GameText text={value} v={v} /></div> : <textarea ref={box} rows={6} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />}
    </div>
  )
}
