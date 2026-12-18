import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { EventPack } from '@shared/api'
import { changelog, saveWarnings, type CompareReport, type EventPart, type FileChanges, type Named, type PackDiff, type Thing } from '@shared/packdiff'
import { targetFor } from '@shared/match'
import { UpdateDialog } from './Author'
import { useData } from './data'
import { useEscape } from './escape'
import { mark, t, tn } from './i18n'

/**
 * Modding → Compare versions (mocks/md3): what changed between two versions of a pack, by the names things have in the game,
 * with a first draft of the changelog and what to try with a running campaign. Asked for a local pack, the version before is
 * the installed Workshop copy of the same file: what changed since the last upload.
 */
const THING: Record<Thing, string> = {
  units: 'Units', characters: 'Characters', skills: 'Skills', traits: 'Traits', items: 'Items', abilities: 'Abilities', factions: 'Factions', buildings: 'Buildings',
  technologies: 'Technologies', rites: 'Rites', missions: 'Missions', effects: 'Effects'
}
const PART: Record<EventPart, string> = { title: 'title', text: 'text', picture: 'picture', choices: 'choices', next: 'what follows' }

/** What main answers when a pack is gone, marked for translation. */
export const COMPARE_ERROR = mark('This pack is not installed any more.')

type Side = 'old' | 'new'
const KEPT = 'moddingCompare'
const kept = (): Partial<Record<Side, string>> => { try { return JSON.parse(localStorage.getItem(KEPT) ?? '{}') } catch { return {} } }

export function Versions({ pack, picked }: { pack: string | null; /** Packs opened from a folder. */ picked: EventPack[] }) {
  const data = useData()
  const installed = useMemo(() => data.scan?.packs ?? [], [data.scan])
  const twin = (path: string) => {
    const file = path.split(/[\\/]/).pop()!.toLowerCase()
    return installed.filter((p) => p.file.toLowerCase() === file && p.path !== path).sort((a, b) => Number(b.source === 'workshop') - Number(a.source === 'workshop'))[0]?.path
  }
  const [pair, setPair] = useState<Partial<Record<Side, string>>>(() => {
    const last = kept()
    return pack && last.new !== pack ? { new: pack, old: twin(pack) } : last.new ? last : {}
  })
  const [report, setReport] = useState<CompareReport | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [choosing, setChoosing] = useState<Side | null>(null)

  useEffect(() => {
    setReport(null)
    setError('')
    if (!pair.old || !pair.new) return
    let gone = false
    setBusy(true)
    void window.api.comparePacks(pair.old, pair.new).catch((e) => ({ error: String(e) })).then((r) => {
      if (gone) return
      setBusy(false)
      if ('error' in r) setError(r.error)
      else setReport(r)
    })
    return () => { gone = true }
  }, [pair.old, pair.new])

  const set = (side: Side, path: string) => {
    const next = { ...pair, [side]: path }
    if (side === 'new' && !next.old) next.old = twin(path)
    localStorage.setItem(KEPT, JSON.stringify(next))
    setPair(next)
    setChoosing(null)
  }
  const swap = () => setPair({ old: pair.new, new: pair.old })
  const box = (side: Side, info?: CompareReport['old']) => {
    const path = pair[side]
    const p = installed.find((x) => x.path === path)
    return (
      <button className="ver" onClick={() => setChoosing(side)}>
        <small>{side === 'old' ? t('Before') : t('Now')}</small>
        <b>{path ? path.split(/[\\/]/).pop() : t('Choose a pack…')}</b>
        {path && <span>{[info && new Date(info.mtime).toLocaleDateString(), info && size(info.size), p ? (p.source === 'workshop' ? t('Workshop') : t('in the game’s data folder')) : path.replace(/[\\/][^\\/]+$/, '')].filter(Boolean).join(' · ')}</span>}
      </button>
    )
  }
  return (
    <div className={`mdg-vs${report && !report.diff.same ? ' two' : ''}`}>
      <div className="m">
        <div className="pair">{box('old', report?.old)}<button className="link" title={t('Swap')} disabled={!pair.old || !pair.new} onClick={swap}>⇄</button>{box('new', report?.new)}</div>
        {error && <p className="warn-text">{t('The packs could not be compared: {message}', { message: t(error) })}</p>}
        {busy && <p className="muted">{t('Comparing…')}</p>}
        {!busy && !report && !error && <p className="muted hint">{pair.new && !pair.old ? t('Choose the version before: the one you uploaded last, or an older file.') : t('Choose two versions of a pack. You see what is new, changed and gone, and get a draft of the changelog.')}</p>}
        {report && (report.diff.same ? <p>{t('Both packs hold the same files.')}</p> : <Changes d={report.diff} />)}
      </div>
      {report && !report.diff.same && <Upload r={report} />}
      {choosing && <Chooser side={choosing} other={pair[choosing === 'old' ? 'new' : 'old']} picked={picked} onPick={(p) => set(choosing, p)} onClose={() => setChoosing(null)} />}
    </div>
  )
}

export const size = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`)

/** Packs of the same name first, then the modder's own files, the data folder, the Workshop; or any file. */
export function Chooser({ side, title: heading, other, picked, onPick, onClose }: { side: Side; title?: string; other?: string; picked: EventPack[]; onPick(path: string): void; onClose(): void }) {
  const data = useData()
  useEscape(onClose)
  const [q, setQ] = useState('')
  const file = other?.split(/[\\/]/).pop()?.toLowerCase()
  const want = q.trim().toLowerCase()
  const where = (p: { path: string; source: string }) => (picked.some((x) => x.path === p.path) ? p.path.replace(/[\\/][^\\/]+$/, '') : p.source === 'workshop' ? t('Workshop') : t('in the game’s data folder'))
  const rank = (p: { path: string; file: string; source: string }) => (p.file.toLowerCase() === file ? 0 : picked.some((x) => x.path === p.path) ? 1 : p.source === 'data' ? 2 : 3)
  const packs = [...picked, ...(data.scan?.packs ?? [])].filter((p) => p.path !== other && (!want || `${p.file} ${title(p.steamId)}`.toLowerCase().includes(want)))
    .sort((a, b) => rank(a) - rank(b) || a.file.replace(/^\W+/, '').localeCompare(b.file.replace(/^\W+/, '')))
  function title(steamId?: string) {
    const x = steamId ? data.index.bySteamId.get(steamId) : undefined
    return (x && 'mod' in x && data.index.mods.get(x.mod)?.name) || (steamId && data.workshopDetails[steamId]?.title) || ''
  }
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal mdg-choose" onClick={(e) => e.stopPropagation()}>
        <button className="close" title={t('Close (Esc)')} onClick={onClose}>×</button>
        <h2>{heading ?? (side === 'old' ? t('The version before') : t('The version now'))}</h2>
        <div className="row"><input autoFocus placeholder={t('Name or file…')} value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="primary" onClick={() => void window.api.pickPack().then((p) => p && onPick(p))}>{t('Open a file…')}</button></div>
        <div className="list">
          {packs.slice(0, 80).map((p) => (
            <button key={p.path} onClick={() => onPick(p.path)}><b>{p.file}</b><small>{[title(p.steamId), where(p), new Date(p.mtime).toLocaleDateString()].filter(Boolean).join(' · ')}</small></button>
          ))}
          {!packs.length && <p className="muted">{t('Nothing found.')}</p>}
        </div>
      </div>
    </div>
  )
}

const SIGN = { added: '+', changed: '~', removed: '−' } as const
type What = keyof typeof SIGN
const WHAT: What[] = ['added', 'changed', 'removed']

function Line({ what, children }: { what: What; children: ReactNode }) {
  return <div className={`ln ${what}`}><i>{SIGN[what]}</i><div>{children}</div></div>
}

/** A row of names: the first few, the rest on a click. Things without a name of their own come last. */
function Names({ what, label, list, max = 8 }: { what: What; label?: string; list: Named[]; max?: number }) {
  const [all, setAll] = useState(false)
  if (!list.length) return null
  const sorted = [...list].sort((a, b) => Number(a.name === a.key) - Number(b.name === b.key))
  const shown = all ? sorted : sorted.slice(0, list.length <= max + 2 ? list.length : max)
  return (
    <Line what={what}>
      {label && <b>{label}: </b>}
      {shown.map((x, i) => <span key={x.key} title={x.key}>{i ? ', ' : ''}{x.name}</span>)}
      {shown.length < list.length && <> … <a onClick={() => setAll(true)}>{t('{n} more', { n: list.length - shown.length })}</a></>}
    </Line>
  )
}
const files = (l: string[]): Named[] => l.map((p) => ({ key: p, name: p.split('/').pop()! }))

const counts = (c: { added: number; changed: number; removed: number }) =>
  [c.added && t('{n} new', { n: c.added }), c.changed && t('{n} changed', { n: c.changed }), c.removed && t('{n} removed', { n: c.removed })].filter(Boolean).join(', ')
const count = (f: FileChanges | { added: unknown[]; changed: unknown[]; removed: unknown[] }) => counts({ added: f.added.length, changed: f.changed.length, removed: f.removed.length })

function Section({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  return <section className="df"><h3>{title} <small>{sub}</small></h3>{children}</section>
}

export function Changes({ d }: { d: PackDiff }) {
  const [allEvents, setAllEvents] = useState(false)
  const renamed = d.events.changed.filter((e) => e.parts.length === 1 && e.parts[0] === 'title')
  // Events of which the same thing changed stand in one line ("picture: …"); with a new title each has its own.
  const rewritten = d.events.changed.filter((e) => !renamed.includes(e) && e.was !== undefined)
  const alike = new Map<string, Named[]>()
  for (const e of d.events.changed) if (e.was === undefined) { const k = e.parts.map((p) => t(PART[p])).join(', '); alike.set(k, [...(alike.get(k) ?? []), e]) }
  const anyEvent = d.events.added.length + d.events.changed.length + d.events.removed.length > 0
  const texts = d.texts.added + d.texts.changed + d.texts.removed
  const plainFiles: [string, FileChanges][] = [[t('Scripts'), d.scripts], [t('Pictures'), d.pictures], [t('Models and animations'), d.models], [t('Sounds'), d.sounds], [t('Other files'), d.other]]
  return (
    <>
      {anyEvent && (
        <Section title={t('Events')} sub={count(d.events)}>
          <Names what="added" list={d.events.added} />
          {(allEvents ? rewritten : rewritten.slice(0, 12)).map((e) => (
            <Line key={e.key} what="changed">{e.was && <><s>{e.was}</s> → </>}<span title={e.key}>{e.name}</span> <small>{e.parts.map((p) => t(PART[p])).join(', ')}</small></Line>
          ))}
          {!allEvents && rewritten.length > 12 && <Line what="changed"><a onClick={() => setAllEvents(true)}>{t('{n} more', { n: rewritten.length - 12 })}</a></Line>}
          {[...alike].map(([what, list]) => <Names key={what} what="changed" label={what} list={list} />)}
          {renamed.length > 0 && <Line what="changed"><b>{t('New titles')}: </b>{renamed.slice(0, 8).map((e, i) => <span key={e.key} title={e.key}>{i ? ', ' : ''}<s>{e.was}</s> → {e.name}</span>)}{renamed.length > 8 && ` … ${t('{n} more', { n: renamed.length - 8 })}`}</Line>}
          <Names what="removed" list={d.events.removed} />
        </Section>
      )}
      {d.things.map((x) => (
        <Section key={x.thing} title={t(THING[x.thing])} sub={count(x)}>{WHAT.map((w) => <Names key={w} what={w} list={x[w]} />)}</Section>
      ))}
      {plainFiles.map(([title, f]) => count(f) && <Section key={title} title={title} sub={count(f)}>{WHAT.map((w) => <Names key={w} what={w} list={files(f[w])} max={6} />)}</Section>)}
      {texts > 0 && (
        <Section title={t('Texts')} sub={counts(d.texts)}>
          {d.texts.changes.slice(0, 14).map((c, i) => <Line key={i} what="changed">{c.before && `… ${c.before} `}{c.was && <s>{c.was}</s>}{c.was ? ' → ' : ''}{c.now || t('(gone)')}{c.n > 1 && <small> {t('{n} times', { n: c.n })}</small>}</Line>)}
          {d.texts.changes.length > 14 && <Line what="changed">{t('{n} more', { n: d.texts.changes.length - 14 })}</Line>}
        </Section>
      )}
      {d.tables.length > 0 && <Section title={t('Other tables')} sub={tn(d.tables.length, '{n} table', '{n} tables')}><Names what="changed" list={d.tables.map((x) => ({ key: x, name: x }))} max={10} /></Section>}
    </>
  )
}

const GONE: Record<Thing | 'events' | 'scripts', [string, string]> = {
  units: ['{n} unit was removed', '{n} units were removed'], characters: ['{n} character was removed', '{n} characters were removed'], skills: ['{n} skill was removed', '{n} skills were removed'],
  traits: ['{n} trait was removed', '{n} traits were removed'], items: ['{n} item was removed', '{n} items were removed'], abilities: ['{n} ability was removed', '{n} abilities were removed'],
  factions: ['{n} faction was removed', '{n} factions were removed'], buildings: ['{n} building was removed', '{n} buildings were removed'], technologies: ['{n} technology was removed', '{n} technologies were removed'],
  rites: ['{n} rite was removed', '{n} rites were removed'], missions: ['{n} mission was removed', '{n} missions were removed'], effects: ['{n} effect was removed', '{n} effects were removed'],
  events: ['{n} event was removed', '{n} events were removed'], scripts: ['{n} script was removed', '{n} scripts were removed']
}

/** Next to it what belongs to an upload: the changelog, running campaigns, a last look at the pack. */
function Upload({ r }: { r: CompareReport }) {
  const data = useData()
  const draft = useMemo(() => changelog(r.diff), [r])
  const [text, setText] = useState(draft)
  const [copied, setCopied] = useState(false)
  const [telling, setTelling] = useState(false)
  useEffect(() => setText(draft), [draft])
  const gone = saveWarnings(r.diff)
  const pack = data.scan?.packs.find((p) => p.path === r.new.path) ?? data.scan?.packs.find((p) => p.file.toLowerCase() === r.new.file.toLowerCase())
  const target = pack && targetFor(data.index, pack)
  const mod = target && 'mod' in target && data.author?.ok && data.author.mods?.includes(target.mod) ? data.index.mods.get(target.mod) : undefined
  return (
    <aside className="r">
      <h3>{t('Changelog draft')}</h3>
      <textarea value={text} spellCheck={false} placeholder={t('Nothing the app can put into words. Write what you changed.')} onChange={(e) => setText(e.target.value)} />
      <div className="row">
        <button className="primary" disabled={!text.trim()} onClick={() => void navigator.clipboard.writeText(text).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1800) })}>{copied ? t('Copied') : t('Copy')}</button>
        {mod && <button onClick={() => setTelling(true)}>{t('Tell players: new version…')}</button>}
      </div>
      <h3>{t('Running campaigns')}</h3>
      <ul className="ck">
        {gone.map((g) => <li key={g.thing} className="w">{t(GONE[g.thing][g.n === 1 ? 0 : 1], { n: g.n })}<small>{g.names.slice(0, 4).join(', ')}{g.n > 4 ? ' …' : ''}</small></li>)}
        {gone.length ? <li className="p">{t('Try a save that has them before you upload.')}</li> : <li>{t('Nothing was removed that a save could miss')}</li>}
      </ul>
      <h3>{t('Before you upload')}</h3>
      <ul className="ck">
        {r.stops ? <li className="w">{t('A table still has the format from before game 9.0: the game stops while loading.')}</li> : <li>{t('No table from before game 9.0')}</li>}
        {r.old.file.toLowerCase() === r.new.file.toLowerCase() ? <li>{t('Same pack name')}</li> : <li className="w">{t('The pack has another name: players’ lists and mods that need it look for the old one.')}</li>}
        {r.folders.length > 0 && <li className="w">{tn(r.folders.length, '{n} picture names a folder on somebody’s PC', '{n} pictures name a folder on somebody’s PC')}<small>{r.folders[0].path.split('/').pop()}: {r.folders[0].folder}</small></li>}
      </ul>
      {telling && mod && <UpdateDialog mod={mod} text={text} onClose={(m) => { setTelling(false); if (m) data.notify({ kind: 'done', text: m }) }} />}
    </aside>
  )
}
