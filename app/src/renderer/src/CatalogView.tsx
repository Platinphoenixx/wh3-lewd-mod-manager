import { useMemo, useState } from 'react'
import type { Mod } from '@catalog/schema'
import { matchInstalled, targetKey } from '@shared/match'
import { KIND_LABEL, useData } from './data'
import { ModCover, withParents } from './ModCover'
import { ModDetailBody } from './ModDetail'
import { useNavState } from './nav'
import { useWorkshop, WorkshopBody, WorkshopFilters, WorkshopGrid, WorkshopPage } from './Workshop'
import { skaven } from './look'
import { t } from './i18n'

type Source = 'loverslab' | 'steam' | 'nexus' | 'discord'
type Sort = 'name' | 'updated'

const SOURCE_LABEL: Record<Source, string> = { loverslab: 'LoversLab', steam: 'Steam Workshop', nexus: 'Nexus Mods', discord: 'Discord' }

function updatedOf(m: Mod): string {
  // Newest known date of any source (LoversLab update, Workshop update, Nexus upload).
  return [m.sources.loverslab?.updated, ...(m.sources.steam ?? []).map((s) => s.updated), m.sources.nexus?.uploaded]
    .filter((d): d is string => !!d).sort().pop() ?? ''
}

/** One lower-case string per mod with everything worth searching. */
function haystack(m: Mod): string {
  return [
    m.name, m.summary, m.description, m.recommendedFor, ...(m.tags ?? []), ...m.authors, ...(m.features ?? []),
    ...(m.playAs?.map((p) => p.character) ?? []), ...m.packs.map((p) => p.file)
  ].filter(Boolean).join(' \n ').toLowerCase()
}

// "Archaon / Belakor / Sigvald" style entries list several characters; "Any faction" is none.
const playAsNames = (m: Mod) =>
  (m.playAs ?? []).flatMap((p) => p.character.split(/\s*[/,]\s*/)).map((c) => c.replace(/\s*\(.*\)$/, '').trim()).filter((c) => c && !/^(any|all)\b/i.test(c))
// One key per character however it is spelled ("Bel'akor" / "Belakor", "Shen-zoo" / "Shenzoo").
const charKey = (c: string) => c.toLowerCase().replace(/[^a-z]/g, '')

/**
 * Characters for the filter: the ones a mod lets you play and the ones its tags name (reskins, add-ons), so
 * "Alarielle" finds everything for her. Each is shown in its most common spelling.
 */
function characterNames(mods: Mod[]): Map<string, string> {
  const spellings = new Map<string, Map<string, number>>()
  for (const c of mods.flatMap(playAsNames)) {
    const s = spellings.get(charKey(c)) ?? new Map<string, number>()
    spellings.set(charKey(c), s.set(c, (s.get(c) ?? 0) + 1))
  }
  // A longer name that starts with a shorter one is the same character ("Valkia the Bloody").
  const keys = [...spellings.keys()]
  const merged = new Map(keys.map((k) => [k, keys.find((o) => o !== k && k.startsWith(o) && o.length >= 5) ?? k]))
  const names = new Map<string, string>()
  for (const [k, into] of merged) {
    const all = [...spellings.get(into)!.entries()]
    names.set(k, all.sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0])
  }
  return names
}

function characters(m: Mod, names: Map<string, string>): string[] {
  const fromTags = m.tags.map(charKey).filter((k) => names.has(k))
  return [...new Set([...playAsNames(m).map(charKey), ...fromTags].map((k) => names.get(k) ?? k))]
}

function Facet<T extends string>({ title, values, selected, onToggle, label }: {
  title: string; values: [T, number][]; selected: Set<T>; onToggle(v: T): void; label(v: T): string
}) {
  const [all, setAll] = useState(false)
  const shown = all ? values : values.slice(0, 10)
  return (
    <div className="facet2">
      <div className="kicker roster-group">{title}</div>
      {shown.map(([v, n]) => (
        <div key={v} className={`filter-row${selected.has(v) ? ' on' : ''}`} onClick={() => onToggle(v)}>
          <span>{label(v)}</span><span className="count">{n}</span>
        </div>
      ))}
      {values.length > 10 && <div className="filter-row more" onClick={() => setAll(!all)}>{all ? t('Fewer') : t('All {n}', { n: values.length })} ›</div>}
    </div>
  )
}

function toggler<T>(set: Set<T>, setter: (s: Set<T>) => void) {
  return (v: T) => {
    const next = new Set(set)
    if (next.has(v)) next.delete(v)
    else next.add(v)
    setter(next)
  }
}

// The catalog tags normal gameplay/UI/visual mods "general"; everything else belongs to the lewd scene.
type Content = 'lewd' | 'general'
const contentOf = (m: Mod): Content => (m.tags.includes('general') ? 'general' : 'lewd')
const CONTENT_LABEL: Record<Content, string> = { lewd: 'Lewd mods', general: 'General mods' }

const DETAILS_KEY = 'modsDetails'
const WORKSHOP_KEY = 'workshopSearch'

export function CatalogView() {
  const data = useData()
  const [query, setQuery] = useState('')
  const [kinds, setKinds] = useState<Set<Mod['kind']>>(new Set())
  const [chars, setChars] = useState<Set<string>>(new Set())
  const [sources, setSources] = useState<Set<Source>>(new Set())
  const [contents, setContents] = useState<Set<Content>>(new Set())
  const [showTranslations, setShowTranslations] = useState(false)
  const [showOutdated, setShowOutdated] = useState(false)
  const [onlyInstalled, setOnlyInstalled] = useState(false)
  const [sort, setSort] = useState<Sort>('updated')
  // The mod shown on the right (a click on a card; the first result until then).
  const [selectedId, setSelectedId] = useState<string | null>(null)
  // A mod opens in the drawer over the list (the default) or, if the player prefers, in a column beside it (per PC).
  const [beside, setBeside] = useState(() => { try { return localStorage.getItem(DETAILS_KEY) === 'side' } catch { return false } })
  const setDetails = (side: boolean) => {
    setBeside(side)
    try { localStorage.setItem(DETAILS_KEY, side ? 'side' : 'drawer') } catch { /* kept for this session only */ }
  }

  // The Steam Workshop next to the catalog: off until the player ticks it (per PC). Steam is asked only then, on Enter or when its tab opens.
  const [include, setInclude] = useState(() => { try { return localStorage.getItem(WORKSHOP_KEY) === '1' } catch { return false } })
  const [view, setView] = useNavState<'catalog' | 'workshop'>('mods.view', 'catalog')
  const workshop = include && view === 'workshop'
  const ws = useWorkshop(workshop, query)
  const toggleWorkshop = (on: boolean) => {
    setInclude(on)
    setView(on ? 'workshop' : 'catalog')
    ws.setItem(null)
    try { localStorage.setItem(WORKSHOP_KEY, on ? '1' : '0') } catch { /* kept for this session only */ }
  }

  const installed = useMemo(() => (data.scan ? matchInstalled(data.index, data.scan.packs).known : new Map()), [data.scan, data.index])
  const prepared = useMemo(() => {
    const names = characterNames(data.catalog.mods)
    return data.catalog.mods
        .filter((m) => m.kind !== 'collection')
        .map((m) => ({
          m,
          text: haystack(m),
          chars: characters(m, names),
          srcs: (['loverslab', 'steam', 'nexus', 'discord'] as Source[]).filter((s) => (s === 'steam' ? m.sources.steam?.length : m.sources[s])),
          outdated: ['superseded', 'abandoned'].includes(m.status ?? ''),
          content: contentOf(m)
        }))
  }, [data.catalog])

  const q = query.trim().toLowerCase()
  const base = prepared.filter(
    (x) =>
      (showOutdated || !x.outdated) &&
      (showTranslations || x.m.kind !== 'translation' || kinds.has('translation')) &&
      (!onlyInstalled || installed.has(targetKey({ mod: x.m.id }))) &&
      (!q || q.split(/\s+/).every((w) => x.text.includes(w)))
  )
  const result = base
    .filter((x) => (!kinds.size || kinds.has(x.m.kind)) && (!chars.size || x.chars.some((c) => chars.has(c))) && (!sources.size || x.srcs.some((s) => sources.has(s))) && (!contents.size || contents.has(x.content)))
    .sort((a, b) => (sort === 'name' ? a.m.name.localeCompare(b.m.name) : updatedOf(b.m).localeCompare(updatedOf(a.m)) || a.m.name.localeCompare(b.m.name)))

  // Facet counts reflect the other active filters, so you can see where a click will lead.
  const count = <T extends string>(get: (x: (typeof base)[number]) => T[]) => {
    const n = new Map<T, number>()
    for (const x of base) for (const v of get(x)) n.set(v, (n.get(v) ?? 0) + 1)
    return [...n.entries()].sort((a, b) => b[1] - a[1])
  }
  const kindCounts = count((x) => [x.m.kind])
  const charCounts = count((x) => x.chars)
  const sourceCounts = count((x) => x.srcs)
  const contentCounts = count((x) => [x.content])
  const active = kinds.size + chars.size + sources.size + contents.size

  const shownId = selectedId && result.some((x) => x.m.id === selectedId) ? selectedId : result[0]?.m.id
  const flag = (on: boolean, label: string, set: (v: boolean) => void) => (
    <div className={`filter-row${on ? ' on' : ''}`} onClick={() => set(!on)}><span>{label}</span><span className="count">{on ? '✓' : ''}</span></div>
  )
  return (
    <div className={`camp mods${beside ? '' : ' wide'}`}>
      <aside className="roster">
        <div className="roster-head"><h2>{t('Mods')}</h2></div>
        {workshop ? <WorkshopFilters ws={ws} /> : <div className="roster-list">
          <Facet title={t('Content')} values={contentCounts} selected={contents} onToggle={toggler(contents, setContents)} label={(c) => t(CONTENT_LABEL[c])} />
          <Facet title={t('Kind')} values={kindCounts} selected={kinds} onToggle={toggler(kinds, setKinds)} label={(k) => t(KIND_LABEL[k])} />
          <Facet title={t('Character')} values={charCounts} selected={chars} onToggle={toggler(chars, setChars)} label={(c) => c} />
          <Facet title={t('Source')} values={sourceCounts} selected={sources} onToggle={toggler(sources, setSources)} label={(x) => t(SOURCE_LABEL[x])} />
          <div className="facet2">
            <div className="kicker roster-group">{t('Show')}</div>
            {flag(onlyInstalled, t('Installed only'), setOnlyInstalled)}
            {flag(showTranslations, t('Translations'), setShowTranslations)}
            {flag(showOutdated, t('Outdated or removed'), setShowOutdated)}
          </div>
          {active > 0 && <div className="roster-foot"><a onClick={() => { setKinds(new Set()); setChars(new Set()); setSources(new Set()); setContents(new Set()) }}>{t('Clear filters ({n})', { n: active })}</a></div>}
        </div>}
      </aside>
      <section className="mods-main">
        <div className="mods-bar">
          <input className="search" type="search" placeholder={t('Name, author, character or pack file…')} value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && include && ws.search()} />
          <label className="ws-check"><input type="checkbox" checked={include} onChange={(e) => toggleWorkshop(e.target.checked)} /> {t('Include Steam Workshop')}</label>
          {!workshop && <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="updated">{t('Newest')}</option>
            <option value="name">{t('Name')}</option>
          </select>}
          <div className="view-toggle" role="group" aria-label={t('Where a mod opens')}>
            <button className={beside ? '' : 'on'} aria-pressed={!beside} title={t('Details over the list')} onClick={() => setDetails(false)}>
              <svg viewBox="0 0 20 16" aria-hidden="true"><rect x="1" y="1" width="18" height="14" rx="2" className="frame" /><rect x="3" y="3" width="4" height="4" rx=".6" /><rect x="8" y="3" width="4" height="4" rx=".6" /><rect x="3" y="9" width="4" height="4" rx=".6" /><rect x="10.5" y="2" width="7.5" height="12" rx="1.2" className="over" /></svg>
            </button>
            <button className={beside ? 'on' : ''} aria-pressed={beside} title={t('Details beside the list')} onClick={() => setDetails(true)}>
              <svg viewBox="0 0 20 16" aria-hidden="true"><rect x="1" y="1" width="18" height="14" rx="2" className="frame" /><rect x="3" y="3" width="3.5" height="4" rx=".6" /><rect x="7.5" y="3" width="3.5" height="4" rx=".6" /><rect x="3" y="9" width="3.5" height="4" rx=".6" /><rect x="7.5" y="9" width="3.5" height="4" rx=".6" /><line x1="12.6" y1="2" x2="12.6" y2="14" className="frame" /><rect x="14" y="3" width="3.5" height="1.6" rx=".5" /><rect x="14" y="6" width="3.5" height="1.2" rx=".5" /><rect x="14" y="8.5" width="3.5" height="1.2" rx=".5" /></svg>
            </button>
          </div>
          {!include && <span className="muted small">{t('{a} of {b}', { a: result.length, b: prepared.length })}</span>}
          <button className="btn" onClick={() => data.contribute({ type: 'new-mod' })}>{t('Missing a mod?')}</button>
        </div>
        {include && (
          <div className="ws-tabs" role="tablist">
            <button role="tab" aria-selected={!workshop} className={workshop ? '' : 'on'} onClick={() => setView('catalog')}>{t('In the catalog')}<i>{result.length}</i></button>
            <button role="tab" aria-selected={workshop} className={workshop ? 'on' : ''} onClick={() => setView('workshop')}>{t('Steam Workshop')}{ws.current && <i>{ws.total.toLocaleString('en-US')}</i>}</button>
            {workshop && <span>{t('Straight from Steam, not checked by us.')}</span>}
          </div>
        )}
        {workshop ? <WorkshopGrid ws={ws} beside={beside} /> : <div className="mods-grid">
          {result.map(({ m }) => {
            const isInstalled = installed.has(targetKey({ mod: m.id }))
            return (
              <article key={m.id} className={`mod-tile${beside && m.id === shownId ? ' on' : ''}`} onClick={() => (beside ? setSelectedId(m.id) : data.openMod(m.id))}>
                <div className="im"><ModCover mods={withParents(data.index.mods, m)} placeholder={t(KIND_LABEL[m.kind])} /></div>
                <div className="tx">
                  <div className="k">
                    <span>{t(KIND_LABEL[m.kind])}</span>
                    {m.status && m.status !== 'stable' && <span className="st">{t(m.status)}</span>}
                    {m.curation.confidence === 'low' && <span className="st">{t('unverified')}</span>}
                    {isInstalled && <span className="have">✓ {t('Installed')}</span>}
                  </div>
                  <b title={m.name}>{m.name}</b>
                  <small>{[m.authors.slice(0, 2).join(', '), updatedOf(m).slice(0, 10)].filter(Boolean).join(' · ')}</small>
                </div>
              </article>
            )
          })}
        </div>}
        {!workshop && result.length === 0 && <p className="muted pad">{skaven(t('No mods match. Try fewer filters or another search.'), t('Nothing-nothing! Try fewer filters or another search.'))}</p>}
      </section>
      {beside && (
        <aside className="side mods-side">
          <div className="pad">{workshop ? (ws.catalogId ? <ModDetailBody key={ws.catalogId} id={ws.catalogId} /> : ws.shown ? <WorkshopBody key={ws.shown.id} item={ws.shown} /> : null)
            : shownId ? <ModDetailBody key={shownId} id={shownId} /> : null}</div>
        </aside>
      )}
      {workshop && !beside && ws.item && <WorkshopPage item={ws.item} onClose={() => ws.setItem(null)} />}
    </div>
  )
}
