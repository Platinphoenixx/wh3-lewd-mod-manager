import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { EventPack } from '@shared/api'
import { gameText, plain, startCommand, type EventNext, type EventProblem, type EventReport, type EventStart, type ModEvent, type ScriptRef } from '@shared/events'
import { targetFor, targetKey } from '@shared/match'
import { resolveTarget, useData, type AppData } from './data'
import { t, tn } from './i18n'
import { useNavState } from './nav'

/**
 * The Modding tab (Settings → Modding, on for authors with a key): tools for people who make mods. Events shows every
 * dilemma and incident of a mod the way the game does, what starts it, what follows each choice, and what is missing –
 * read from the pack (main/modding.ts), which stays as it is.
 */
export function ModdingView() {
  const [path, setPath] = useNavState<string | null>('modding.pack', () => localStorage.getItem('moddingPack'))
  const [packs, setPacks] = useState<EventPack[] | null>(null)
  const [report, setReport] = useState<EventReport | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const data = useData()
  const scan = data.scan

  useEffect(() => { if (scan) void window.api.eventPacks().then(setPacks, () => setPacks([])) }, [scan])

  // The mod's other packs: from the same Workshop item, or packs the catalog knows as the same mod.
  const also = useMemo(() => {
    const all = scan?.packs ?? []
    const own = all.find((p) => p.path === path)
    if (!own) return []
    const key = keyOf(data, own)
    return all.filter((p) => p !== own && ((own.steamId && p.steamId === own.steamId) || (key && keyOf(data, p) === key))).map((p) => p.path)
  }, [path, scan, data.index])

  const load = useCallback(async () => {
    if (!path || !scan) return
    setBusy(true)
    const r = await window.api.readEvents(path, also).catch((e) => ({ error: String(e) }))
    setBusy(false)
    if ('error' in r) { setError(r.error); setReport(null) } else { setError(''); setReport(r) }
  }, [path, also, scan])
  useEffect(() => { setReport((r) => (r?.path === path ? r : null)); void load() }, [load, path])

  // Saved in RPFM while the app is open: read the pack again.
  useEffect(() => {
    if (!report) return
    const stamp = `${report.size}:${report.mtime}`
    const look = () => { if (!document.hidden) void window.api.packStamp(report.path).then((s) => { if (s && s !== stamp) void load() }) }
    const timer = window.setInterval(look, 4000)
    window.addEventListener('focus', look)
    return () => { window.clearInterval(timer); window.removeEventListener('focus', look) }
  }, [report, load])

  const choose = (p: string | null) => {
    if (p) localStorage.setItem('moddingPack', p)
    setPath(p)
  }
  const open = async () => { const p = await window.api.pickPack(); if (p) { choose(p); if (p === path) void load() } }

  return (
    <div className="comm2 mdg">
      <header className="comm2-head">
        <h1 className="fd">{t('Modding')}</h1>
        <nav className="comm2-tabs"><a className="on">{t('Events')}{report && <span className="n">{report.events.length}</span>}</a></nav>
        <div className="comm2-actions"><button onClick={() => void open()}>{t('Open a pack…')}</button></div>
      </header>
      {path && report ? <Events key={report.path} report={report} name={nameOf(data, packs?.find((p) => p.path === path)) ?? report.file} onChange={() => choose(null)} />
        : path && !error ? <p className="muted mdg-wait">{busy || !scan ? t('Reading the pack…') : ''}</p>
          : <PackList packs={packs} error={path ? error : ''} onPick={choose} />}
    </div>
  )
}

const keyOf = (data: AppData, p: EventPack): string => { const x = targetFor(data.index, p); return x ? targetKey(x) : '' }
function nameOf(data: AppData, p: EventPack | undefined): string | undefined {
  if (!p) return undefined
  const target = targetFor(data.index, p)
  const r = target && resolveTarget(data, target)
  if (r?.kind === 'mod') return r.mod.name
  if (r?.kind === 'external') return r.ext.name
  return (p.steamId && data.workshopDetails[p.steamId]?.title) || undefined
}

/** Which mod? The installed packs that bring events, the author's own ones first. */
function PackList({ packs, error, onPick }: { packs: EventPack[] | null; error: string; onPick(path: string): void }) {
  const data = useData()
  const [q, setQ] = useState('')
  const own = new Set(data.author?.ok ? (data.author.mods ?? []).map((id) => `mod:${id}`) : [])
  const rows = (packs ?? []).map((p) => ({ p, name: nameOf(data, p) ?? p.file, mine: !!p.picked || own.has(keyOf(data, p)) }))
    .filter((r) => !q || `${r.name} ${r.p.file}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => Number(b.mine) - Number(a.mine) || a.name.localeCompare(b.name))
  return (
    <div className="mdg-packs">
      <h2 className="fd">{t('Whose events do you want to see?')}</h2>
      <p className="muted">{t('Pick an installed mod, or open a pack you are working on. Packs are only read, never changed.')}</p>
      {error && <p className="warn-text">{t('This pack could not be read: {message}', { message: error })}</p>}
      {packs && packs.length > 8 && <input placeholder={t('Name or file…')} value={q} onChange={(e) => setQ(e.target.value)} autoFocus />}
      {!packs ? <p className="muted">{t('Looking through your mods…')}</p> : !rows.length ? <p className="muted">{q ? t('Nothing found.') : t('None of your installed mods brings events.')}</p> : (
        <div className="mdg-rows">
          {rows.map(({ p, name, mine }) => (
            <button key={p.path} onClick={() => onPick(p.path)}>
              <b>{name}</b>
              <small>{name === p.file ? '' : `${p.file} · `}{new Date(p.mtime).toLocaleDateString()}{p.picked ? ` · ${p.path.replace(/[\\/][^\\/]+$/, '')}` : mine ? ` · ${t('yours')}` : ''}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

const PROBLEM: Record<EventProblem, string> = {
  title: 'no title', text: 'no text', picture: 'picture not found', placeholder: 'placeholder', label: 'a choice without text', start: 'no start found'
}
/** "No start found" can have good reasons (another mod, a name put together): it is a list of its own, not a fault. */
const faults = (e: ModEvent) => e.problems.filter((p) => p !== 'start')
const KIND = { dilemma: 'Dilemma', incident: 'Incident', mission: 'Mission' }

const pictureUrl = (path: string, v: number, w?: number) => `wh3lmm://modding/${path.split('/').map(encodeURIComponent).join('/')}?v=${Math.round(v)}${w ? `&w=${w}` : ''}`

function Events({ report, name, onChange }: { report: EventReport; name: string; onChange(): void }) {
  const [filter, setFilter] = useState<'all' | 'check' | 'start'>('all')
  const [q, setQ] = useState('')
  const [chosen, setChosen] = useNavState<string | null>('modding.event', null)
  const [closed, setClosed] = useState<string | null>(null) // the open scene, folded by hand
  const list = useRef<HTMLDivElement>(null)
  const byId = useMemo(() => new Map(report.events.map((e) => [e.id, e])), [report])

  const check = report.events.filter((e) => faults(e).length)
  const lost = report.events.filter((e) => e.problems.includes('start'))
  const want = q.trim().toLowerCase()
  const fits = (e: ModEvent) => (filter === 'all' || (filter === 'check' ? faults(e).length > 0 : e.problems.includes('start')))
    && (!want || `${e.key}\n${plain(e.title)}\n${plain(e.text)}\n${e.choices.map((c) => plain(c.label)).join('\n')}`.toLowerCase().includes(want))
  const flat = filter !== 'all' || !!want
  // A list that does not have the event shown starts with its first one.
  const pick = (f: typeof filter) => {
    setFilter(f)
    const e = byId.get(chosen ?? '')
    if (f !== 'all' && !(e && (f === 'check' ? faults(e).length : e.problems.includes('start')))) setChosen(report.events.find((x) => (f === 'check' ? faults(x).length : x.problems.includes('start')))?.id ?? null)
  }
  const shown = useMemo(() => report.scenes.map((s) => ({ ...s, events: s.events.map((id) => byId.get(id)!).filter(fits) })).filter((s) => s.events.length), [report, byId, filter, want])
  const order = useMemo(() => shown.flatMap((s) => s.events), [shown])
  const event = byId.get(chosen ?? '') ?? order[0] ?? report.events[0]
  const at = order.findIndex((e) => e.id === event?.id)
  const go = (id: string) => { setChosen(id); setClosed(null) }
  const step = (by: number) => { const next = order[at + by]; if (next) go(next.id) }

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if ((ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') || ev.altKey || ev.ctrlKey || document.querySelector('.modal-backdrop, .drawer-backdrop')) return
      if (/^(INPUT|TEXTAREA|SELECT)$/.test((ev.target as HTMLElement).tagName)) return
      ev.preventDefault()
      step(ev.key === 'ArrowDown' ? 1 : -1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  useEffect(() => { list.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' }) }, [event?.id])

  const row = (e: ModEvent, sub: boolean) => {
    const wrong = faults(e)
    const note = filter === 'start' ? t(KIND[e.kind]) : wrong.length ? wrong.map((p) => t(PROBLEM[p])).join(', ') : e.kind === 'incident' ? t('Incident') : tn(e.choices.length, '{n} choice', '{n} choices')
    return (
      <button key={e.id} className={`ev${sub ? ' sub' : ''}${event?.id === e.id ? ' on' : ''}`} onClick={() => go(e.id)}>
        <Thumb e={e} v={report.mtime} />
        <span className="tx"><b>{plain(e.title) || e.key}</b><small className={wrong.length && filter !== 'start' ? 'w' : ''}>{note}</small></span>
      </button>
    )
  }
  const dilemmas = report.events.filter((e) => e.kind === 'dilemma').length
  const incidents = report.events.length - dilemmas
  return (
    <div className="mdg-grid">
      <aside className="l">
        <div className="who">
          <b>{name}</b>
          <small>{[dilemmas && tn(dilemmas, '{n} dilemma', '{n} dilemmas'), incidents && tn(incidents, '{n} incident', '{n} incidents')].filter(Boolean).join(' · ')}</small>
          <a onClick={onChange}>{t('Other mod…')}</a>
        </div>
        <input className="find" placeholder={t('Title, text or key…')} value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="flt">
          <a className={filter === 'all' ? 'on' : ''} onClick={() => pick('all')}>{t('All')}</a>
          {check.length > 0 && <a className={filter === 'check' ? 'on' : ''} onClick={() => pick('check')}>{t('To check')} {check.length}</a>}
          {lost.length > 0 && <a className={filter === 'start' ? 'on' : ''} title={t('The app found nothing in this mod that starts them.')} onClick={() => pick('start')}>{t('No start')} {lost.length}</a>}
        </div>
        <div className="evs" ref={list}>
          {filter === 'check' && !want && report.unknown.length > 0 && (
            <div className="unknown">
              <b>{t('Started by a script, but not in this mod or the game')}</b>
              <small>{t('A misspelled key, or an event of another mod.')}</small>
              {report.unknown.map((u, i) => <div key={i}><code>{u.key}</code><Script r={u.ref} /></div>)}
            </div>
          )}
          {!shown.length && <p className="muted none">{t('Nothing found.')}</p>}
          {shown.map((s, i) => {
            if (flat || s.events.length === 1) return <Fragment key={i}>{s.events.map((e) => row(e, false))}</Fragment>
            const open = s.events.some((e) => e.id === event?.id) && closed !== s.events[0].id
            const wrong = s.events.filter((e) => faults(e).length).length
            return (
              <Fragment key={i}>
                <button className="ev scene" aria-expanded={open} onClick={() => (open ? setClosed(s.events[0].id) : s.events.some((e) => e.id === event?.id) ? setClosed(null) : go(s.events[0].id))}>
                  <Thumb e={s.events.find((e) => e.picture) ?? s.events[0]} v={report.mtime} />
                  <span className="tx"><b>{s.name}</b><small className={wrong ? 'w' : ''}>{wrong ? t('{n} to check', { n: wrong }) : tn(s.events.length, '{n} event', '{n} events')}</small></span>
                  <span className="n">{s.events.length}</span>
                </button>
                {open && s.events.map((e) => row(e, true))}
              </Fragment>
            )
          })}
        </div>
        {report.unread.length > 0 && <p className="small muted unread" title={report.unread.join('\n')}>{tn(report.unread.length, '{n} file has a format the app cannot read.', '{n} files have a format the app cannot read.')}</p>}
      </aside>
      {event && <EventPage key={event.id} e={event} v={report.mtime} prev={at > 0 ? () => step(-1) : undefined} next={at >= 0 && at < order.length - 1 ? () => step(1) : undefined} />}
      {event && <EventFacts key={`f${event.id}`} e={event} byId={byId} go={(id) => { if (flat && !order.some((x) => x.id === id)) { setFilter('all'); setQ('') } go(id) }} v={report.mtime} />}
    </div>
  )
}

function Thumb({ e, v }: { e: ModEvent; v: number }) {
  return <span className="th">{e.picture && <img src={pictureUrl(e.picture.path, v, 160)} loading="lazy" alt="" />}</span>
}

// The game's colour names, as far as they say what they are; anything else gets the accent.
const COLORS: [RegExp, string][] = [
  [/white/, 'var(--text)'], [/green/, 'var(--ok)'], [/dark_r|red/, '#d9604f'], [/yellow|gold/, '#e6c15c'], [/blue|magic/, '#7fa9dd'], [/pink|slaanesh|nkari/, '#e58fbd'], [/orange/, '#e0934a'], [/gr[ae]y/, 'var(--muted)']
]
const colorOf = (name: string) => COLORS.find(([re]) => re.test(name))?.[1] ?? 'var(--accent-2)'

/** A text with the game's marks: colours, bold, pictures in the line. */
function GameText({ text, v }: { text: string; v: number }) {
  return (
    <>
      {gameText(text).map((p, i) => p.image
        ? <img key={i} className="ico" src={pictureUrl(p.image, v)} alt="" onError={(e) => { e.currentTarget.style.display = 'none' }} />
        : <span key={i} style={{ ...(p.color ? { color: colorOf(p.color) } : {}), ...(p.bold ? { fontWeight: 700 } : {}), ...(p.italic ? { fontStyle: 'italic' } : {}) }}>{p.text}</span>)}
    </>
  )
}

/** The event as the game shows it: picture, title, text, choices. */
function EventPage({ e, v, prev, next }: { e: ModEvent; v: number; prev?(): void; next?(): void }) {
  return (
    <section className="m">
      <div className="bar">
        <span>{t(KIND[e.kind])}</span><code>{e.key}</code>
        {e.ofGame && <span>{t('an event of the game, changed')}</span>}
        <span className="sp" />
        <button className="link" disabled={!prev} title="↑" onClick={prev}>← {t('previous')}</button>
        <button className="link" disabled={!next} title="↓" onClick={next}>{t('next')} →</button>
      </div>
      <article className="game">
        {e.picture ? <img className="pic" src={pictureUrl(e.picture.path, v, 1400)} alt="" />
          : <div className="pic none">{e.image ? <>{t('Picture not found')}<code>ui/eventpics/{e.image.replace(/\\/g, '/')}.png</code></> : t('No picture')}</div>}
        <div className="body">
          <h2 className={e.title ? '' : 'miss'}>{e.title ? <GameText text={e.title} v={v} /> : t('No title')}</h2>
          <div className={`text${e.text ? '' : ' miss'}`}>{e.text ? <GameText text={e.text} v={v} /> : t('No text')}</div>
        </div>
        {e.choices.length > 0 && (
          <div className={`choices n${Math.min(e.choices.length, 4)}`}>
            {e.choices.map((c) => (
              <div key={c.key}>
                <b className={c.label ? '' : 'miss'}>{c.label ? <GameText text={c.label} v={v} /> : t('No text for {choice}', { choice: c.key })}</b>
                {c.text && <span><GameText text={c.text} v={v} /></span>}
              </div>
            ))}
          </div>
        )}
      </article>
    </section>
  )
}

/** A place in a script, with a look at the lines around it. */
function Script({ r }: { r: ScriptRef }) {
  const [open, setOpen] = useState(false)
  const margin = Math.min(...r.code.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length)) // what all lines are indented by
  return (
    <span className="scr">
      <code>{r.file}</code> <span className="at"><small>{t('line {n}', { n: r.line })}</small> <a onClick={() => setOpen(!open)}>{open ? t('Hide') : t('Show')}</a></span>
      {open && <pre>{r.code.map((l, i) => <div key={i} className={r.from + i === r.line ? 'hit' : ''}><i>{r.from + i}</i>{l.slice(margin) || ' '}</div>)}</pre>}
    </span>
  )
}

function Next({ n, byId, go, v }: { n: EventNext; byId: Map<string, ModEvent>; go(id: string): void; v: number }) {
  const e = n.kind === 'incident' && byId.has(`incident:${n.key}`) ? byId.get(`incident:${n.key}`) : byId.get(n.key)
  return (
    <div className="nx">
      {e ? <Thumb e={e} v={v} /> : <span className="th" />}
      <div>
        {e ? <a onClick={() => go(e.id)}>{plain(n.title) || n.key}</a> : <b>{plain(n.title) || n.key}</b>}
        {!e && <small>{n.kind === 'mission' ? t('Mission') : t('an event of the game or another mod')}</small>}
        {n.ref ? <Script r={n.ref} /> : e && <small>{t('from the mod’s tables')}</small>}
      </div>
    </div>
  )
}

function EventFacts({ e, byId, go, v }: { e: ModEvent; byId: Map<string, ModEvent>; go(id: string): void; v: number }) {
  const [copied, setCopied] = useState(false)
  const [all, setAll] = useState(false)
  const command = startCommand(e)
  const starts = all ? e.startedBy : e.startedBy.slice(0, 5)
  const several = e.choices.length > 1
  const choices = e.choices.filter((c) => c.next.length || c.payloads.length)
  return (
    <aside className="r">
      <h3>{t('What happens next')}</h3>
      {choices.map((c) => (
        <div key={c.key} className="branch">
          {several && <div className="when">{plain(c.label) || c.key}</div>}
          {c.next.map((n) => <Next key={n.kind + n.key} n={n} byId={byId} go={go} v={v} />)}
          {c.payloads.length > 0 && <Payloads list={c.payloads} />}
        </div>
      ))}
      {e.next.length > 0 && (
        <div className="branch">
          {several && <div className="when">{t('Whatever is chosen')}</div>}
          {e.next.map((n) => <Next key={n.kind + n.key} n={n} byId={byId} go={go} v={v} />)}
        </div>
      )}
      {e.payloads.length > 0 && <Payloads list={e.payloads} />}
      {!choices.length && !e.next.length && !e.payloads.length && <p className="muted">{t('No event found that follows.')}</p>}
      {e.handledBy.length > 0 && <div className="branch"><div className="when">{t('Scripts that react to it')}</div>{e.handledBy.map((r, i) => <Script key={i} r={r} />)}</div>}

      <h3>{t('What starts it')}</h3>
      {starts.map((s, i) => <Start key={i} s={s} byId={byId} go={go} />)}
      {e.startedBy.length > starts.length && <a onClick={() => setAll(true)}>{t('{n} more', { n: e.startedBy.length - starts.length })}</a>}
      {!e.startedBy.length && <p className="muted">{e.ofGame ? t('The game itself.') : t('Nothing found in this mod. Another mod can start it, or a script that puts the name together.')}</p>}

      <h3>{t('Try it in the game')}</h3>
      <pre className="cmd">{command}</pre>
      <button className="btn" onClick={() => void navigator.clipboard.writeText(command).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1800) })}>{copied ? t('Copied') : t('Copy for a Lua console mod')}</button>

      <h3>{t('Check')}</h3>
      <ul className="ck">
        <li className={e.problems.includes('title') || e.problems.includes('text') || e.problems.includes('label') ? 'w' : ''}>
          {e.problems.some((p) => p === 'title' || p === 'text' || p === 'label')
            ? t('Missing: {what}', { what: e.problems.filter((p) => p === 'title' || p === 'text' || p === 'label').map((p) => t(PROBLEM[p])).join(', ') })
            : e.kind === 'incident' ? t('Title and text are there') : t('Title, text and choices are there')}
        </li>
        {e.picture ? (
          <li>
            {e.picture.width ? t('Picture found, {w} × {h}', { w: e.picture.width, h: e.picture.height ?? 0 }) : t('Picture found')}
            {e.picture.pack && <small>{e.picture.pack}</small>}
          </li>
        ) : e.image ? <li className="w">{t('Picture not found in this mod, the game or your other mods')}</li> : null}
        {e.problems.includes('placeholder') && <li className="w">{t('Looks like a placeholder')}</li>}
        {e.picture?.folder && <li className="w">{t('The picture file names a folder on somebody’s PC: {folder}', { folder: e.picture.folder })}</li>}
      </ul>
    </aside>
  )
}

function Payloads({ list }: { list: string[] }) {
  return <div className="pay">{list.slice(0, 8).map((p, i) => <code key={i}>{p}</code>)}{list.length > 8 && <small>{t('{n} more', { n: list.length - 8 })}</small>}</div>
}

function Start({ s, byId, go }: { s: EventStart; byId: Map<string, ModEvent>; go(id: string): void }) {
  if (s.by === 'game') return <p className="st">{t('The game picks it by itself (“generate” is on).')}</p>
  if (s.by === 'table') return <p className="st">{t('Named in the table')} <code>{s.table.replace(/_tables$/, '')}</code></p>
  if (s.by === 'event') {
    const e = s.kind === 'incident' && byId.has(`incident:${s.key}`) ? byId.get(`incident:${s.key}`) : byId.get(s.key)
    const title = plain(s.title) || s.key
    return (
      <p className="st">
        {s.kind === 'mission' ? t('Mission') : t('Follows')} {e ? <a onClick={() => go(e.id)}>{title}</a> : <b>{title}</b>}
        {s.choice && <small>{t('choice “{choice}”', { choice: plain(s.choice) })}</small>}
      </p>
    )
  }
  return (
    <p className="st">
      {s.by === 'named' && <small>{t('Named in a script')}</small>}
      {s.by === 'built' && <small>{t('A script puts names like this together')}</small>}
      <Script r={s.ref} />
    </p>
  )
}
