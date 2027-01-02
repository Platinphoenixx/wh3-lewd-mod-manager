import { Fragment, useMemo, useState, type ReactNode } from 'react'
import type { Preset } from '@catalog/schema'
import type { InstalledPack } from '@shared/api'
import { cameAlong, lacksBase, linkIn, madeFor, madeForThese, modsOfLink, notUsable } from '@shared/addmods'
import { findMods, matchScore, type FindItem } from '@shared/findmod'
import { parseTargetKey } from '@shared/match'
import { playsetCharacters } from '@shared/onlyfor'
import { isOwnKey } from '@shared/own'
import { baseKeys, nameOf, type Candidate, type Profile, type ResolvedEntry } from '@shared/profile'
import { KIND_LABEL, useData } from './data'
import { ImportDialog } from './ImportDialog'
import { useOwnInstall } from './OwnMods'
import { t, tn } from './i18n'

/** A mod the search can find: in the playset, among the player's own installed mods, or in the catalog. */
export interface AddItem extends FindItem {
  status: string
  cover: ReactNode
  open?(): void
  action?: { label: string; run(): void }
}

const SHOWN = 12
const INSTALLED_SHOWN = 30
const MADE_FOR_SHOWN = 5

/**
 * The first step of a playset for no character (mocks/ep1, ep2). Left: one field that takes a name, a mod page's link or a
 * file, and below it everything installed on this PC (who builds a list by hand mostly has the mods already), each a click
 * away; nothing moves there while adding. Right: what is in the playset with what came along, and the translations, patches
 * and add-ons made for exactly these mods; while it is empty, the import from the WH3 Mod Manager or the game's launcher.
 */
export function AddMods({ profile, preset, entries, options, inList, own, catalog, installed, coverOf, onAdd, onRemove, neededBy, onImport, onNext }: {
  profile: Profile
  preset: Preset
  /** What the playset loads. */
  entries: ResolvedEntry[]
  options: Candidate[]
  inList: AddItem[]
  own: AddItem[]
  catalog: AddItem[]
  /** Everything installed on this PC: profile key → its packs. */
  installed: ReadonlyMap<string, InstalledPack[]>
  coverOf(key: string): ReactNode
  onAdd(key: string): void
  /** 'with': also what needs it; 'anyway': only this one, and it stays out although others need it. */
  onRemove(key: string, how?: 'with' | 'anyway'): void
  /** The names of loaded mods that need it ('' when none). */
  neededBy(key: string): string
  /** A list taken over from another launcher: it takes the empty playset's place. */
  onImport(p: Profile): void
  onNext?: () => void
}) {
  const data = useData()
  const [query, setQuery] = useState('')
  const [all, setAll] = useState(false)
  // The mod whose Remove asks first: loaded mods need it.
  const [asking, setAsking] = useState<string | null>(null)
  const [allMade, setAllMade] = useState(false)
  const [allHere, setAllHere] = useState(false)
  const [importing, setImporting] = useState(false)
  const [newest, setNewest] = useState(false)
  const { busy, msg, setMsg, fromFile, fromWorkshop } = useOwnInstall()
  const q = query.trim()
  const byKey = useMemo(() => new Map(options.map((c) => [c.key, c])), [options])
  const keys = useMemo(() => new Set(entries.map((e) => e.key)), [entries])
  const along = useMemo(() => cameAlong(data.index, entries), [data.index, entries])
  const made = useMemo(() => madeForThese(data.catalog, data.index, options, entries, playsetCharacters(data.index, preset, profile, entries.map((e) => e.key))), [data.catalog, data.index, options, entries, preset, profile])
  const modOf = (key: string) => { const k = parseTargetKey(key); return 'mod' in k ? data.index.mods.get(k.mod) : undefined }
  const names = (list: string[], max = 2) => (list.length > max ? t('{names} and {n} more', { names: list.slice(0, max).join(', '), n: list.length - max }) : list.join(', '))

  // What was added (the collection it started from first, then in the order it was added); requirements stand with it.
  const added = [...new Set([...baseKeys(preset).filter((k) => !profile.removed.includes(k)), ...profile.extras])]
  const extra = entries.filter((e) => e.origin === 'dependency').length

  const link = linkIn(q)
  const linked = link ? new Set(modsOfLink(data.catalog, link).map((m) => `mod:${m.id}`)) : null
  // What is on this PC comes first among the mods whose name fits; weaker matches stay behind.
  const byInstalled = (list: AddItem[]) => {
    const rank = (x: AddItem) => (matchScore(q, { key: x.key, name: x.name }) ? 0 : 2) + (installed.has(x.key) ? 0 : 1)
    return [...list].sort((a, b) => rank(a) - rank(b))
  }
  const everything = [...inList, ...own, ...catalog]
  const found = !q ? [] : linked ? everything.filter((x) => linked.has(x.key) || (!!link?.steam && x.key === `steamId:${link.steam}`)) : byInstalled(findMods(q, everything))
  const shown = all ? found : found.slice(0, SHOWN)
  // Everything on this PC by name, the mods of this app's scene before the general ones and the player's own; added ones stay in place.
  const here = useMemo(() => {
    const rank = (k: string) => { const m = modOf(k); return m ? (m.tags.includes('general') || m.kind === 'utility' || m.kind === 'assets' ? 1 : 0) : 2 }
    const at = (k: string) => Math.max(0, ...(installed.get(k) ?? []).map((p) => p.mtime))
    return [...inList, ...own, ...catalog].filter((x) => installed.has(x.key)).sort((a, b) =>
      (newest ? at(b.key) - at(a.key) : rank(a.key) - rank(b.key)) || a.name.localeCompare(b.name))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inList, own, catalog, installed, data.index, newest])

  const row = (key: string, name: string, cover: ReactNode, sub: ReactNode, button: ReactNode, open?: () => void) => (
    <div key={key} className="am-row">
      <span className={`am-pic${open ? ' open' : ''}`} onClick={open}>{cover}</span>
      <div className="am-tx"><b>{open ? <a onClick={open}>{name}</a> : name}</b><small>{sub}</small></div>
      {button}
    </div>
  )
  const line = (key: string, status: string): ReactNode => {
    const c = byKey.get(key)
    const mod = c?.mod
    const here = mod ?? modOf(key)
    if (!c || !mod) return here ? [t(KIND_LABEL[here.kind]), here.authors?.[0] ?? ''].filter(Boolean).join(' · ') : status
    const bad = notUsable(data.index, mod)
    const parts = [t(KIND_LABEL[mod.kind]), mod.authors?.[0] ?? ''].filter(Boolean).join(' · ')
    const forNames = madeFor(data.catalog, data.index, mod, keys)
    const lacks = forNames.length ? [] : lacksBase(data.index, mod, keys)
    return (
      <>
        {parts}{(forNames.length > 0 || lacks.length > 0) && ` · ${t('for {names}', { names: names(forNames.length ? forNames : lacks.map((k) => nameOf(data.catalog, data.index, k))) })}`}
        {bad && <span className="danger"> · {bad === 'stops' ? t('the game does not start with it') : t('nobody can get it any more')}</span>}
        {!bad && c.conflicts.length > 0 && <span className="danger"> · {t('conflicts with {names}', { names: names(c.conflicts.map((k) => nameOf(data.catalog, data.index, k))) })}</span>}
        {!bad && c.addsDependencies.length > 0 && <em title={c.addsDependencies.map((k) => nameOf(data.catalog, data.index, k)).join(', ')}> · {tn(c.addsDependencies.length, 'brings {n} more it needs', 'brings {n} more it needs')}</em>}
      </>
    )
  }

  /** One thing that can be added: its line, and "+ Add" or that it is in the playset. */
  const offer = (x: AddItem, first = false) => {
    const mod = byKey.get(x.key)?.mod ?? modOf(x.key)
    const usable = !notUsable(data.index, mod)
    const here = installed.has(x.key)
    return row(x.key, x.name, x.cover,
      <>{line(x.key, x.status)}{q && here && x.action && <span className="ok-text"> · {t('installed')}</span>}</>,
      x.action ? usable && <button className={`btn${first ? ' primary' : ''}`} onClick={x.action.run}>{byKey.has(x.key) || isOwnKey(x.key) ? `+ ${t('Add')}` : x.action.label}</button>
        : <span className="small ok-text">✓ {t('in this playset')}</span>, x.open)
  }
  const importLink = <button className="btn" onClick={() => setImporting(true)}>{t('Import a list')}…</button>

  return (
    <section className="add-mods">
      <div className="am-find">
        <h3>{added.length ? t('Add mods') : t('Add your first mod')}</h3>
        <input className="am-in" autoFocus={!added.length} value={query} placeholder={t('Mod name, Workshop link or .pack file')}
          onChange={(e) => { setQuery(e.target.value); setAll(false); setMsg(null) }} onKeyDown={(e) => e.key === 'Escape' && setQuery('')} />
        {q ? (
          <>
            {shown.length > 0 && <div className="am-list">{shown.map((x, i) => offer(x, i === 0))}</div>}
            {found.length > shown.length && <p className="am-foot"><a onClick={() => setAll(true)}>{t('Show all {n} matches', { n: found.length })}</a></p>}
            {q.length >= 2 && !found.length && (link
              ? link.steam && !linked?.size
                ? <div className="am-list">{row('link', t('Workshop item {id}', { id: link.steam }), <span className="placeholder">?</span>, t('Not in the catalog. Steam downloads it, and the app reads its packs.'),
                    <button className="btn primary" disabled={busy} onClick={() => void fromWorkshop(link.steam!).then((ok) => ok && setQuery(''))}>{t('Subscribe')}</button>)}</div>
                : <p className="am-foot">{linked?.size ? t('This mod is outdated: the catalog has a newer one in its place.') : t('This page is not in the catalog. Download its file and drop it here.')}</p>
              : <p className="am-foot">{t('No mod called “{query}” in this playset, your mods or the catalog.', { query: q })} <a onClick={() => window.api.openExternal(`https://steamcommunity.com/workshop/browse/?appid=1142710&searchtext=${encodeURIComponent(q)}`)}>{t('Search the Steam Workshop for “{query}”', { query: q })} ↗</a></p>)}
          </>
        ) : null}
        {msg && <p className="am-foot">{msg}</p>}
        <p className="am-foot">
          {t('You can also drop a .pack file here.')} <a onClick={() => !busy && void fromFile()}>{t('Choose file…')}</a> · <a onClick={() => data.goTab('catalog')}>{t('Look around in Mods')}</a>
        </p>
        {!q && here.length > 0 && (
          <>
            <h4 className="am-sort">{t('Installed on this PC')} <span>{tn(here.length, '{n} mod', '{n} mods')}</span>
              <select className="profile-sort" value={newest ? 'newest' : 'name'} onChange={(e) => setNewest(e.target.value === 'newest')}>
                <option value="name">{t('Name')}</option>
                <option value="newest">{t('Newest')}</option>
              </select>
            </h4>
            <div className="am-list">{(allHere ? here : here.slice(0, INSTALLED_SHOWN)).map((x) => offer(x))}</div>
            {here.length > INSTALLED_SHOWN && <p className="am-foot"><a onClick={() => setAllHere(!allHere)}>{allHere ? t('Show fewer') : t('Show all {n}', { n: here.length })}</a></p>}
          </>
        )}
      </div>

      <div className="am-have">
        <h3>{t('In this playset')} {added.length > 0 && <span>{extra ? t('{n} added, {m} came along', { n: added.length, m: extra }) : t('{n} added', { n: added.length })}</span>}</h3>
        {!added.length && (
          <div className="am-none">
            <p>{t('Nothing in it yet. What a mod needs comes along by itself.')}</p>
            <p><b>{t('You have a list already?')}</b> {t('Take it over from the WH3 Mod Manager or the game’s launcher.')}</p>
            {importLink}
          </div>
        )}
        {added.length > 0 && (
          <div className="am-list">
            {added.map((k) => {
              const mod = modOf(k)
              const item = inList.find((x) => x.key === k)
              const deps = along.get(k) ?? []
              const forNames = madeFor(data.catalog, data.index, mod, new Set([...keys].filter((x) => x !== k)))
              const lacks = lacksBase(data.index, mod, keys)
              const sub = profile.off?.includes(k) ? t('switched off')
                : lacks.length ? <span className="warn-text">{t('For {name}, which is not in this playset:', { name: nameOf(data.catalog, data.index, lacks[0]) })} <a onClick={() => onAdd(lacks[0])}>{t('add it')}</a></span>
                : deps.length ? <span title={deps.map((d) => d.name).join(', ')}>{t('Came along: {list}', { list: names(deps.map((d) => d.name), 3) })}</span>
                : mod ? [t(KIND_LABEL[mod.kind]), forNames.length ? t('for {names}', { names: names(forNames) }) : ''].filter(Boolean).join(' · ')
                : item?.status ?? ''
              const needers = asking === k ? neededBy(k) : ''
              return <Fragment key={k}>
                {row(k, item?.name ?? nameOf(data.catalog, data.index, k), item?.cover ?? coverOf(k), sub,
                  <button className="btn ghost" onClick={() => (neededBy(k) ? setAsking(asking === k ? null : k) : onRemove(k))}>{t('Remove')}</button>, item?.open)}
                {needers && (
                  <div className="ask-box">
                    {t('{names} needs it and would not work without it.', { names: needers })}
                    <div className="ask-row">
                      <button className="primary" onClick={() => { setAsking(null); onRemove(k, 'with') }}>{t('Remove both')}</button>
                      <button onClick={() => { setAsking(null); onRemove(k, 'anyway') }}>{t('Remove anyway')}</button>
                      <button onClick={() => setAsking(null)}>{t('Keep it')}</button>
                    </div>
                    <span className="ask-why">{t('“Anyway” is for when the catalog is wrong about it. The other mod may not work, or the game may stop while loading.')}</span>
                  </div>
                )}
              </Fragment>
            })}
          </div>
        )}
        {onNext && <p className="step-next"><button className="btn" onClick={onNext}>{t('Next: Install')} →</button></p>}
        {made.length > 0 && (
          <>
            <h4>{t('Made for these mods')} <span>{t('translations, patches, add-ons')}</span></h4>
            <div className="am-list">
              {(allMade ? made : made.slice(0, MADE_FOR_SHOWN)).map(({ c }) =>
                row(c.key, c.name, coverOf(c.key), line(c.key, ''), <button className="btn" onClick={() => onAdd(c.key)}>+ {t('Add')}</button>, c.mod ? () => data.openMod(c.mod!.id) : undefined))}
            </div>
            {made.length > MADE_FOR_SHOWN && <p className="am-foot"><a onClick={() => setAllMade(!allMade)}>{allMade ? t('Show fewer') : t('Show all {n}', { n: made.length })}</a></p>}
          </>
        )}
      </div>
      {importing && <ImportDialog onClose={() => setImporting(false)} onCreate={(p) => { setImporting(false); onImport(p) }} />}
    </section>
  )
}
