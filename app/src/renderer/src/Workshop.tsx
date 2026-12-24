import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { baseKeys, emptyProfile, templateOf, type Profile } from '@shared/profile'
import { presetForProfile } from '@shared/authors'
import { withMod } from '@shared/fit'
import {
  catalogMod, goodShare, joined, kindOf, majorUpdate, plainText, stateIn, steamWords, WORKSHOP_KINDS, WORKSHOP_ORDERS, workshopKey,
  type WorkshopItem, type WorkshopKind, type WorkshopOrder
} from '@shared/workshop'
import { useData, type AppData } from './data'
import { useEscape } from './escape'
import { saveOutside } from './ModActions'
import { useNavState } from './nav'
import { t } from './i18n'

/**
 * The Steam Workshop in the Mods tab, for players who tick "Include Steam Workshop" (off by default): what Steam finds, in a tab of its
 * own next to the catalog's mods. Steam is asked through the player's own client when the tab opens, on Enter and when a filter changes,
 * never per key. Mods of the catalog open their page there; of any other the app knows only what Steam says, and says so.
 */
interface Asked { text: string; kind?: WorkshopKind; order: WorkshopOrder }
const same = (a: Asked | null, b: Asked) => !!a && a.text === b.text && a.kind === b.kind && a.order === b.order

export function useWorkshop(active: boolean, typed: string) {
  const data = useData()
  const [kind, setKind] = useState<WorkshopKind | undefined>(undefined)
  const [order, setOrder] = useState<WorkshopOrder>('match')
  const [hideOld, setHideOld] = useState(false)
  const [asked, setAsked] = useState<Asked | null>(null)
  const [state, setState] = useState<{ items: WorkshopItem[]; total: number; page: number; last: boolean; error?: string }>({ items: [], total: 0, page: 0, last: true })
  const [busy, setBusy] = useState(false)
  const [item, setItem] = useNavState<WorkshopItem | null>('mods.item', null)
  const run = useRef(0) // a later question makes an earlier answer worthless

  const ask = async (q: Asked, page: number) => {
    const mine = ++run.current
    setBusy(true)
    setAsked(q)
    if (page === 1) setState({ items: [], total: 0, page: 0, last: true })
    const r = await window.api.searchWorkshop({ ...q, page }).catch((e: Error) => ({ ok: false, message: e.message, total: 0, items: [] as WorkshopItem[], last: true }))
    if (mine !== run.current) return
    setBusy(false)
    setState((s) => (r.ok ? { items: page === 1 ? r.items : joined(s.items, r.items), total: r.total, page, last: r.last } : { ...s, error: steamWords(r.message) ?? t('Steam failed.') }))
  }
  const now: Asked = { text: typed.trim(), order, ...(kind ? { kind } : {}) }
  const search = () => { if (!busy || !same(asked, now)) { setItem(null); void ask(now, 1) } }
  // Opening the tab and changing a filter ask by themselves; words wait for Enter. The first question keeps an open mod: the player
  // came back to it (the mouse's back button).
  useEffect(() => {
    if (active && (!asked || asked.kind !== kind || asked.order !== order || asked.text !== now.text)) { if (asked) search(); else void ask(now, 1) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, kind, order])

  const major = majorUpdate(data.catalog.gameUpdates, data.scan?.gameVersion)
  const items = useMemo(() => (hideOld ? state.items.filter((i) => i.updated >= major.date) : state.items), [state.items, hideOld, major.date])
  const shown = item && items.some((i) => i.id === item.id) ? item : items[0]
  return {
    kind, setKind, order, setOrder, hideOld, setHideOld, major, items, total: state.total, error: state.error, busy, last: state.last, loaded: state.items.length,
    /** What is shown is the answer to what stands in the field. */
    current: !busy && !state.error && same(asked, now), waiting: !!asked && asked.text !== now.text,
    search, more: () => { if (asked && !busy) void ask(asked, state.page + 1) }, // also after an error: the page that did not come
    item, setItem, shown, catalogId: shown && catalogMod(data.index, shown.id)
  }
}
type Workshop = ReturnType<typeof useWorkshop>

export function WorkshopFilters({ ws }: { ws: Workshop }) {
  const row = (key: string, on: boolean, label: string, set: () => void) => (
    <div key={key} className={`filter-row${on ? ' on' : ''}`} onClick={set}><span>{label}</span><span className="count">{on ? '✓' : ''}</span></div>
  )
  return (
    <div className="roster-list">
      <div className="facet2">
        <div className="kicker roster-group">{t('Kind')}</div>
        {(Object.keys(WORKSHOP_KINDS) as WorkshopKind[]).map((k) => row(k, ws.kind === k, t(WORKSHOP_KINDS[k]), () => ws.setKind(ws.kind === k ? undefined : k)))}
      </div>
      <div className="facet2">
        <div className="kicker roster-group">{t('Order')}</div>
        {(Object.keys(WORKSHOP_ORDERS) as WorkshopOrder[]).map((o) => row(o, ws.order === o, t(WORKSHOP_ORDERS[o]), () => ws.setOrder(o)))}
      </div>
      {ws.major.date && (
        <div className="facet2">
          <div className="kicker roster-group">{t('Show')}</div>
          {row('old', ws.hideOld, t('Hide mods from before {version}', { version: ws.major.name }), () => ws.setHideOld(!ws.hideOld))}
        </div>
      )}
    </div>
  )
}

const isInstalled = (data: AppData, id: string) => !!data.scan?.packs.some((p) => p.steamId === id)

function Picture({ src, className }: { src?: string; className?: string }) {
  const [gone, setGone] = useState(!src)
  return gone ? (className ? null : <span className="placeholder" />) : <img className={className} src={src} loading="lazy" referrerPolicy="no-referrer" onError={() => setGone(true)} />
}

export function WorkshopGrid({ ws, beside }: { ws: Workshop; beside: boolean }) {
  const data = useData()
  return (
    <div className="mods-grid ws-grid">
      {ws.waiting && !ws.busy && <p className="ws-note">{t('Press Enter to search the Workshop.')} <button className="link" onClick={ws.search}>{t('Search now')}</button></p>}
      {ws.items.map((i) => {
        const known = catalogMod(data.index, i.id)
        const kind = kindOf(i)
        return (
          <article key={i.id} className={`mod-tile${beside && i.id === ws.shown?.id ? ' on' : ''}`} onClick={() => (known && !beside ? data.openMod(known) : ws.setItem(i))}>
            <div className="im"><Picture src={i.picture} /></div>
            <div className="tx">
              <div className="k">
                <span>{kind ? t(WORKSHOP_KINDS[kind]) : 'Mod'}</span>
                {isInstalled(data, i.id) ? <span className="have">✓ {t('Installed')}</span> : known ? <span className="have">{t('In the catalog')}</span> : null}
              </div>
              <b title={i.title}>{i.title}</b>
              <small>{t('{n} subs', { n: i.subscribers.toLocaleString('en-US') })} · {i.updated}</small>
            </div>
          </article>
        )
      })}
      {ws.busy && <p className="ws-note muted">{t('Asking Steam…')}</p>}
      {ws.error && <p className="ws-note danger">{ws.error} <button className="link" onClick={ws.more}>{t('Try again')}</button></p>}
      {!ws.busy && !ws.error && !ws.items.length && (
        <p className="ws-note muted">{ws.loaded ? t('All mods found so far are from before {version}.', { version: ws.major.name }) : t('Steam finds nothing for that. It looks for whole words, so check the spelling.')}</p>
      )}
      {!ws.busy && !ws.error && !ws.last && <p className="ws-note"><button className="btn" onClick={ws.more}>{t('Show more')}</button></p>}
    </div>
  )
}

/** A Workshop mod the catalog does not know, over the list. It sits in the window's own layer, above the menu. */
export function WorkshopPage({ item, onClose }: { item: WorkshopItem; onClose(): void }) {
  useEscape(onClose)
  return createPortal(
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer" onClick={(e) => e.stopPropagation()}>
        <button className="drawer-close" title={t('Close (Esc)')} onClick={onClose}>← {t('Close')}</button>
        <WorkshopBody item={item} />
      </aside>
    </div>,
    document.querySelector('.app') ?? document.body
  )
}

export function WorkshopBody({ item }: { item: WorkshopItem }) {
  const data = useData()
  const kind = kindOf(item)
  const share = goodShare(item)
  // A tool the catalog only names because its mods need it (MCT, MIXER): known, with no page of its own.
  const tool = data.index.bySteamId.has(item.id)
  const url = `https://steamcommunity.com/sharedfiles/filedetails/?id=${item.id}`
  const [busy, setBusy] = useState(false)
  const have = isInstalled(data, item.id)

  /** Subscribes unless it is there already; true once Steam has downloaded it. */
  const get = async (): Promise<boolean> => {
    if (have) return true
    const id = `get-${item.id}`
    setBusy(true)
    data.notify({ id, kind: 'info', text: t('Subscribing to {mod}…', { mod: item.title }), timeout: 0 })
    const r = await window.api.subscribeWorkshop([item.id]).catch((e: Error) => ({ ok: false, message: e.message, results: [] as { status: string; error?: string }[] }))
    setBusy(false)
    const done = r.ok && r.results[0]?.status === 'installed'
    data.notify({ id, kind: done ? 'done' : 'error', text: done ? t('{mod} is installed.', { mod: item.title }) : r.results[0]?.error ?? steamWords(r.message) ?? t('Steam failed.') })
    if (r.ok) data.rescan()
    return done
  }

  return (
    <div className="mod-detail ws-mod">
      <h2>{item.title}</h2>
      <p className="muted small">{[t('Steam Workshop'), kind && t(WORKSHOP_KINDS[kind]), tool ? t('mods in the catalog use it') : t('not in the catalog')].filter(Boolean).join(' · ')}</p>
      <div className="ws-actions">
        {have ? <span className="ok-text">✓ {t('Installed')}</span> : <button className="btn primary" disabled={busy} onClick={() => void get()}>{busy ? t('Subscribing…') : t('Subscribe')}</button>}
        <AddItem item={item} get={get} busy={busy} />
        <button className="btn" onClick={() => void window.api.openExternal(url)}>{t('Open on Steam')}</button>
      </div>
      {(!tool || item.needs > 0) && <p className="callout warn small">
        {!tool && t('Nobody has checked this mod for the catalog: what it needs or conflicts with is not known here. Once it is installed, the app reads its files and tells you what it can see.')}
        {item.needs > 0 && <> <b>{t('Steam lists {n} it needs: see its Steam page.', { n: item.needs })}</b></>}
      </p>}
      <div className="ws-facts">
        <div><b>{item.subscribers.toLocaleString('en-US')}</b><small>{t('subscribers')}</small></div>
        {share !== undefined && <div><b>{share} %</b><small>{t('of {n} ratings are good', { n: (item.up + item.down).toLocaleString('en-US') })}</small></div>}
        <div><b>{item.updated}</b><small>{t('last update')}</small></div>
      </div>
      <Picture className="ws-big" src={item.picture} />
      <p className="ws-text">{plainText(item.description)}</p>
      <p><a onClick={() => data.contribute({ type: 'new-mod', prefill: { name: item.title, links: url } })}>{t('Does it belong in the catalog? Suggest it')}</a></p>
    </div>
  )
}

/** "Add to playset ▾" for a mod the catalog does not know: it is subscribed to first, since a playset finds such a mod by its files. */
function AddItem({ item, get, busy }: { item: WorkshopItem; get(): Promise<boolean>; busy: boolean }) {
  const data = useData()
  const key = workshopKey(data.index, item.id)
  const [open, setOpen] = useState(false)
  const [profiles, setProfiles] = useState<Profile[] | null>(null)
  useEffect(() => {
    if (!open) return
    window.api.listProfiles().then((l) => setProfiles(l.filter((p) => !p.friend).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))), () => setProfiles([]))
    const close = () => setOpen(false)
    window.addEventListener('click', close)
    return () => window.removeEventListener('click', close)
  }, [open])
  const add = async (p: Profile) => {
    setOpen(false)
    if (!(await get())) return
    // A download can take minutes: the playset as it is now, not as it was when the list opened.
    const now = (await window.api.listProfiles()).find((x) => x.id === p.id)
    if (!now) return
    const base = templateOf(data.catalog, now.presetId)
    await saveOutside(withMod(now, key, base ? baseKeys(presetForProfile(base, now).preset) : []))
    data.notify({ id: `get-${item.id}`, kind: 'done', text: t('{mod} is in “{playset}”.', { mod: item.title, playset: now.name }), actions: [{ label: t('Open playset'), run: () => data.openProfile({ profile: now.id }, 'order') }] })
  }
  const inNew = async () => {
    setOpen(false)
    if (!(await get())) return
    const p = emptyProfile(item.title.slice(0, 80), (profiles ?? []).map((x) => x.name))
    await saveOutside({ ...p, extras: [key] })
    data.openProfile({ profile: p.id }, 'choices')
  }
  return (
    <span className={`add-profile ${open ? 'open' : ''}`}>
      <button className="btn" disabled={busy} onClick={(e) => { e.stopPropagation(); setOpen(!open) }}>{t('Add to playset')} ▾</button>
      {open && (
        <div className="add-profile-pop" onClick={(e) => e.stopPropagation()}>
          <div className="small muted add-profile-head">{t('Add {mod} to', { mod: item.title })}</div>
          {profiles === null && <div className="small muted add-profile-row">{t('Loading…')}</div>}
          {profiles?.length === 0 && <div className="small muted add-profile-row">{t('No playsets yet.')}</div>}
          {profiles?.map((p) => {
            const base = templateOf(data.catalog, p.presetId)
            const state = stateIn(p, key, base ? baseKeys(base) : [])
            return (
              <div key={p.id} className="add-profile-row">
                <div className="add-profile-name"><div>{p.name}</div>{state !== 'new' && <div className={`small ${state === 'in' ? 'ok-text' : 'muted'}`}>{state === 'in' ? `✓ ${t('already in it')}` : t('in it, switched off')}</div>}</div>
                {state !== 'in' && <button onClick={() => void add(p)}>{state === 'off' ? t('Switch on') : t('Add')}</button>}
              </div>
            )
          })}
          <div className="add-profile-row"><a onClick={() => void inNew()}>{t('New empty playset with it')}</a></div>
        </div>
      )}
    </span>
  )
}
