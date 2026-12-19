/**
 * The scene in the app (mocks/cn1–cn3): subscriptions, "Not for me" and the player's own hearts (kept on this PC,
 * localStorage), the feed's context from their playsets, and the pieces Community and the start page share – cards,
 * the featured magazine and banner, ★ Subscribe, ♥ Recommend and the subscriptions dialog.
 */
import { useEffect, useMemo, useState } from 'react'
import type { Mod, Preset } from '@catalog/schema'
import { templateOf, type Profile } from '@shared/profile'
import { authorSub, characterSub, factionSub, featuredKicker, matches, subCounts, subKey, subName, suggestedSubs, THEMES, type FeedContext, type FeedItem, type Subscription, type Why } from '@shared/feed'
import { FACTIONS } from '@shared/suggest'
import { catalogNames, normName } from '@shared/authors'
import { byMaker, ranOf, sharedBy, subjectsOf, topPlaysets, type Subject } from '@shared/setups'
import { statsOn } from '@shared/stats'
import { useData } from './data'
import { CreatorLink } from './Author'
import { AddToProfile } from './ModActions'
import { ModCover, bigImages, coverCandidates } from './ModCover'
import { openPlace } from './nav'
import { Pic, subjectPictures } from './Start'
import { useEscape } from './escape'
import { t, tn } from './i18n'

const today = () => new Date().toISOString().slice(0, 10)

// ---- what stays on this PC --------------------------------------------------------------------------------------
const EVENT = 'scene-store'
function read<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key)
    const p: unknown = v ? JSON.parse(v) : fallback
    // Only a value of the same shape counts (a list stays a list, a map a map): anything else is as if nothing was kept.
    return p !== null && typeof p === typeof fallback && Array.isArray(p) === Array.isArray(fallback) ? (p as T) : fallback
  } catch {
    return fallback
  }
}
function write(key: string, value: unknown): void {
  try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* then only for this session */ }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: key }))
}
function useStored<T>(key: string, fallback: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => read(key, fallback))
  useEffect(() => {
    const on = (e: Event) => { if ((e as CustomEvent).detail === key) setV(read(key, fallback)) }
    window.addEventListener(EVENT, on)
    return () => window.removeEventListener(EVENT, on)
  }, [key])
  return [v, (next: T) => { setV(next); write(key, next) }]
}

export function useSubscriptions() {
  const [subs, setSubs] = useStored<Subscription[]>('subscriptions', [])
  const has = (s: Pick<Subscription, 'kind' | 'key'>) => subs.some((x) => subKey(x) === subKey(s))
  const toggle = (s: Subscription) => setSubs(has(s) ? subs.filter((x) => subKey(x) !== subKey(s)) : [...subs, s])
  return { subs, has, toggle }
}
export function useNotForMe() {
  const [ids, setIds] = useStored<string[]>('notForMe', [])
  return { ids: new Set(ids), hide: (id: string) => setIds([...new Set([...ids, id])]), clear: () => setIds([]) }
}

/** ♥ Recommend: the player's hearts, with the count the catalog had when they gave one (it reaches the catalog a day
 * later; until then the count shown adds theirs). */
export function useHeart(mod: Mod) {
  const data = useData()
  const [mine, setMine] = useStored<Record<string, number>>('myHearts', {})
  const on = mod.id in mine
  const base = mod.hearts ?? 0
  const count = on && base <= mine[mod.id] ? base + 1 : base
  const toggle = async () => {
    const next = { ...mine }
    if (on) delete next[mod.id]
    else next[mod.id] = base
    setMine(next)
    const r = await window.api.modVote({ mod: mod.id, on: !on }).catch(() => ({ ok: false, message: t('Not sent – no connection.') }))
    if (!r.ok) {
      // Only this heart goes back; one given to another mod meanwhile stays.
      const now = read<Record<string, number>>('myHearts', {})
      if (on) now[mod.id] = mine[mod.id]
      else delete now[mod.id]
      setMine(now)
      data.notify({ kind: 'error', text: r.message })
    }
  }
  return { on, count, toggle }
}

/** What the feed knows about the player: their playsets' mods, characters, factions and authors, their subscriptions. */
export function useFeedContext(): FeedContext {
  const data = useData()
  const { subs } = useSubscriptions()
  const { ids } = useNotForMe()
  const [profiles, setProfiles] = useState<Profile[]>([])
  useEffect(() => { void window.api.listProfiles().then(setProfiles, () => {}) }, [])
  return useMemo(() => {
    const playsetMods = new Set<string>()
    const characters = new Set<string>()
    const factions = new Set<string>()
    for (const p of profiles) {
      const preset = templateOf(data.catalog, p.presetId)
      const removed = new Set(p.removed)
      for (const e of preset?.entries ?? []) if (e.target && 'mod' in e.target && !removed.has(`mod:${e.target.mod}`)) playsetMods.add(e.target.mod)
      for (const k of p.extras) if (k.startsWith('mod:')) playsetMods.add(k.slice(4))
      for (const c of p.playAs ?? preset?.playAs ?? []) characters.add(c.toLowerCase())
      for (const f of preset?.factions ?? []) factions.add(f.toLowerCase())
    }
    const authorsUsed = new Set([...playsetMods].flatMap((id) => (data.index.mods.get(id)?.authors ?? []).map(normName)))
    return { today: today(), subs, playsetMods, characters, factions, authorsUsed, notForMe: ids, statsOn: statsOn(data.settings) }
  }, [profiles, subs, ids, data.catalog, data.index, data.settings])
}

// ---- small pieces ------------------------------------------------------------------------------------------------
export function SubscribeButton({ sub, label }: { sub: Subscription; label?: boolean }) {
  const { has, toggle } = useSubscriptions()
  const on = has(sub)
  return (
    <button className={`sub-btn${on ? ' on' : ''}`} title={on ? t('Unsubscribe') : t('New mods and versions come first in For you, and a card tells you when one arrives.')}
      onClick={(e) => { e.stopPropagation(); toggle(sub) }}>
      {on ? `★ ${t('Subscribed')}` : label ? `★ ${t('Subscribe to {name}', { name: subName(sub) })}` : `★ ${t('Subscribe')}`}
    </button>
  )
}

export function HeartButton({ mod }: { mod: Mod }) {
  const h = useHeart(mod)
  return (
    <button className={`heart-btn${h.on ? ' on' : ''}`} title={h.on ? t('You recommend it – click to take it back') : t('Recommend it to other players')}
      onClick={(e) => { e.stopPropagation(); void h.toggle() }}>
      <span className="hg">{h.on ? '♥' : '♡'}</span> {h.on ? t('Recommended') : t('Recommend')}{h.count ? ` · ${h.count}` : ''}
    </button>
  )
}

const WHY_LABEL: Record<Why, string> = { pick: 'Featured', new: 'New', version: 'New version', updated: 'Updated', favourite: 'Favourite' }
/** "Wood Elves", "Alarielle", "Slaanesh": what a mod is about, for a card's kicker. */
function topicOf(m: Mod): string {
  const tags = (m.tags ?? []).map((x) => x.toLowerCase())
  const f = tags.find((x) => FACTIONS[x])
  if (f) return FACTIONS[f]
  const c = m.playAs?.[0]?.character
  return c ?? ''
}

/** A mod as a card: picture, "NEW · WOOD ELVES", name, author, ♥ and kind; optionally "Not for me". */
export function FeedCard({ mod, why, reason, topic, onHide }: { mod: Mod; why?: Why; reason?: string; topic?: string; onHide?(): void }) {
  const data = useData()
  const h = useHeart(mod)
  const kicker = [why ? t(WHY_LABEL[why]) : '', topic ?? topicOf(mod)].filter(Boolean).join(' · ')
  return (
    <div className="feed-card" onClick={() => data.openMod(mod.id)}>
      <div className="pic"><ModCover mods={[mod]} placeholder={mod.name.slice(0, 1)} /></div>
      {onHide && <button className="hide" title={t('Not for me')} onClick={(e) => { e.stopPropagation(); onHide() }}>×</button>}
      <div className="tx">
        {kicker && <div className="kicker">{kicker}</div>}
        <b>{mod.name}</b>
        <small>{(mod.authors ?? []).slice(0, 2).map((a, i) => <span key={a}>{i > 0 && ', '}<CreatorLink name={a} /></span>)}</small>
        {reason && <small className="why">{reason}</small>}
      </div>
      <div className="foot">
        <button className={`heart-mini${h.on ? ' on' : ''}`} onClick={(e) => { e.stopPropagation(); void h.toggle() }}
          title={h.on ? t('You recommend it – click to take it back') : t('Recommend it to other players')}><span className="hg">{h.on ? '♥' : '♡'}</span>{h.count ? ` ${h.count}` : ''}</button>
        <span>{t(KIND[mod.kind] ?? mod.kind)}</span>
      </div>
    </div>
  )
}
const KIND: Record<string, string> = { framework: 'framework', campaign: 'campaign', progression: 'progression', reskin: 'reskin', units: 'units', submod: 'submod', patch: 'patch', translation: 'translation', assets: 'assets', utility: 'utility', collection: 'collection' }

/** A row of cards with a title and "All ›". */
export function CardRow({ title, items, all, extra, reasonAsTopic, allLabel, empty }: { title: string; items: FeedItem[] | Mod[]; all?(): void; extra?: React.ReactNode; reasonAsTopic?: boolean; allLabel?: string; empty?: React.ReactNode }) {
  if (!items.length && !empty) return null
  return (
    <section className="feed-row">
      <div className="feed-row-head">
        <h2 className="fd">{title}</h2>
        {extra}
        {all && <a className="all" onClick={all}>{allLabel ?? t('All')} ›</a>}
      </div>
      {!items.length && <p className="muted small">{empty}</p>}
      <div className="feed-cards">
        {items.slice(0, 5).map((x) => ('mod' in x
          ? <FeedCard key={x.mod.id} mod={x.mod} why={x.why} {...(reasonAsTopic ? { topic: x.reasons[0] } : { reason: x.reasons[0] })} />
          : <FeedCard key={x.id} mod={x} />))}
      </div>
    </section>
  )
}

/** Featured in the magazine style: the first big, two more beside it. */
export function FeaturedMagazine({ mods }: { mods: Mod[] }) {
  const data = useData()
  const [main, ...rest] = mods
  if (!main) return null
  const author = (main.authors ?? [])[0]
  const a = author ? data.catalog.scene?.find((x) => x.names.some((n) => normName(n) === normName(author))) : undefined
  return (
    <section className="mag">
      <div className="mag-main" onClick={() => data.openMod(main.id)}>
        <Pic urls={bigImages([main])} className="mag-bg" />
        <div className="mag-tx">
          <div className="kicker">{t('Featured')} · {featuredKicker(data.catalog, main)}</div>
          <h1 className="fd">{main.featured?.headline?.title ?? main.name}</h1>
          <p className="by">{author && <>{t('by')} <CreatorLink name={author} /></>}{main.updated ? ` · ${t('updated {date}', { date: main.updated.slice(0, 10) })}` : ''}</p>
          <p className="sum">{main.featured?.text ?? main.summary}</p>
          <div className="mag-actions" onClick={(e) => e.stopPropagation()}>
            {main.featured?.headline ? <PlayHeadline mod={main} /> : <AddToProfile key={main.id} mod={main} primary float />}
            <button onClick={() => data.openMod(main.id)}>{t('Details')}</button>
            {author && <SubscribeButton sub={authorSub(a ? a.name : author, a?.id)} label />}
          </div>
        </div>
      </div>
      <div className="mag-side">
        {rest.slice(0, 2).map((m) => (
          <div key={m.id} className="mag-small" onClick={() => data.openMod(m.id)}>
            <Pic urls={bigImages([m])} className="mag-bg" />
            <div className="mag-tx">
              <div className="kicker">{featuredKicker(data.catalog, m)}</div>
              <b className="fd">{m.name}</b>
              <small>{m.featured?.text ?? m.summary}</small>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

/** A featured mod with a headline: its page in Play ("Play as Pulvis Libinde"), when the catalog has lists for that name. */
function PlayHeadline({ mod }: { mod: Mod }) {
  const data = useData()
  const who = mod.featured?.headline?.character
  const s = useMemo(() => subjectsOf(data.catalog, data.index).find((x) => x.kind === 'character' && x.name === who), [data.catalog, data.index, who])
  return s ? <button className="primary head-play" onClick={() => openPlace({ mod: null, tab: 'play', 'play.subject': s.key, 'play.tier': null, 'play.setup': null, 'play.withMod': null, 'play.group': null })}>{t('Play as {name}', { name: s.name })}</button> : null
}

/** The start page's featured banner between "Who will you play?" and the tiles' row above (mocks/cn2): it changes every
 * few seconds (not while the mouse is on it); ‹ › and the dots pick one. A mod with a headline stands first, with
 * its own title, who can be played and a button that plays it, and only its maker's mods turn with it (`bannerMods`). */
export function FeaturedBanner({ mods }: { mods: Mod[] }) {
  const data = useData()
  const [i, setI] = useState(0)
  const [paused, setPaused] = useState(false)
  const [adding, setAdding] = useState(false) // "Add to playset" is open: the banner stays on its mod
  const n = mods.length
  useEffect(() => {
    if (paused || adding || n < 2) return
    const timer = setInterval(() => setI((x) => (x + 1) % n), 8000)
    return () => clearInterval(timer)
  }, [paused, adding, n, i])
  const m = mods[i % Math.max(1, n)]
  if (!m) return null
  const head = m.featured?.headline
  const author = (m.authors ?? [])[0]
  const go = (d: number) => setI((x) => (x + d + n) % n)
  return (
    <div className={`feat-banner${head ? ' headline' : ''}`} onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onClick={() => data.openMod(m.id)}>
      <Pic key={m.id} urls={bigImages([m])} className="feat-bg" />
      <div className="feat-tx">
        <div className="kicker">{head ? t('New campaign') : t('Featured')} · {head ? m.name.replace(/\s*\([^)]*\)$/, '') : featuredKicker(data.catalog, m)}</div>
        <h2 className="fd">{head?.title ?? m.name}</h2>
        <p className="by">{author && <>{t('by')} {m.authors.slice(0, 2).map((x, k) => <span key={x}>{k > 0 && ' & '}<CreatorLink name={x} /></span>)}</>}</p>
        <p className="sum">{m.featured?.text ?? m.summary}</p>
        {head?.also && <div className="head-also">{head.also.map((x) => <div key={x.name}><b>{x.name}</b><small>{x.note}</small></div>)}</div>}
        <div className="feat-actions" onClick={(e) => e.stopPropagation()}>
          {head ? <PlayHeadline mod={m} /> : <AddToProfile key={m.id} mod={m} primary float onOpen={setAdding} />}
          <button onClick={() => data.openMod(m.id)}>{t('Details')}</button>
          <HeartButton mod={m} />
        </div>
      </div>
      {n > 1 && (
        <>
          <button className="feat-arrow prev" title={t('Previous')} onClick={(e) => { e.stopPropagation(); go(-1) }}>‹</button>
          <button className="feat-arrow next" title={t('Next')} onClick={(e) => { e.stopPropagation(); go(1) }}>›</button>
          <div className="feat-dots" onClick={(e) => e.stopPropagation()}>
            {mods.map((x, k) => <i key={x.id} className={k === i % n ? 'on' : ''} title={x.name} onClick={() => setI(k)} />)}
          </div>
        </>
      )}
    </div>
  )
}

/**
 * The players' playsets beside the featured mods on the start page (mocks/cp1): one tile that leads to all of them
 * (Community → Full Playsets), with the best of three characters as its picture, and Share yours.
 */
export function CommunityPlaysets({ subjects, onShare }: { subjects: Subject[]; onShare(): void }) {
  const data = useData()
  const top = useMemo(() => topPlaysets(subjects, 3, ranOf(data.catalog)), [subjects, data.catalog])
  const all = data.catalog.presets.filter((p) => p.origin === 'community').length
  const line = (p: Preset) => [p.votes ? `▲ ${p.votes.up}` : '', p.uses && statsOn(data.settings) ? tn(p.uses, '{n} player', '{n} players') : ''].filter(Boolean).join(' · ') || t('new')
  // "Alarielle – Everything" under "Alarielle": only what the heading does not say.
  const rest = (s: Subject, p: Preset) => (p.name.startsWith(`${s.name} – `) ? p.name.slice(s.name.length + 3) : p.name === s.name ? tn(p.entries.length, '{n} mod', '{n} mods') : p.name)
  return (
    <div className="com-banner" onClick={() => openPlace({ tab: 'community', 'community.view': 'playsets' })}>
      <div className="com-head">
        <h2 className="fd">{t('Community Playsets')}</h2>
        {all > 0 && <span className="go">{t('All {n}', { n: all })} ›</span>}
      </div>
      <div className="com-slices">
        {top.map(({ subject: s, preset: p }) => {
          const urls = subjectPictures(data, s)
          const by = byMaker(p) ? sharedBy(data.catalog, p) : null
          return (
            <div key={p.id} className="com-slice">
              <div className="in">
                <Pic urls={urls} first={urls.chosen} letter={s.name.slice(0, 1)} />
                <div className="tx"><b>{s.name}</b><small>{rest(s, p)}</small><small>{by ? `✦ ${by} · ` : ''}{line(p)}</small></div>
              </div>
            </div>
          )
        })}
        {!top.length && <p className="muted">{t('No shared setups yet.')}</p>}
      </div>
      <div className="com-foot">
        <span>{t('Built a playset that works? Share it in a minute, no account needed.')}</span>
        <button className="primary" onClick={(e) => { e.stopPropagation(); onShare() }}>{t('Share yours')}</button>
      </div>
    </div>
  )
}

// ---- the subscriptions dialog (mocks/cn3) ------------------------------------------------------------------------
export function SubscriptionsDialog({ onClose }: { onClose(): void }) {
  useEscape(onClose)
  const data = useData()
  const ctx = useFeedContext()
  const { subs } = useSubscriptions()
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const day = today()
  const suggested = useMemo(() => suggestedSubs(data.catalog, ctx), [data.catalog, ctx])
  // Everything one can subscribe to: every author in the catalog (the big names first), every faction and character
  // the catalog has mods for, the themes.
  const all = useMemo(() => {
    const big = (data.catalog.scene ?? []).filter((a) => a.big).map((a) => authorSub(a.name, a.id))
    const authors = catalogNames(data.catalog).map((a) => {
      const sc = data.catalog.scene?.find((x) => x.names.some((n) => normName(n) === normName(a.name)))
      return authorSub(sc ? sc.name : a.name, sc?.id)
    })
    const tags = new Set(data.catalog.mods.flatMap((m) => (m.tags ?? []).map((x) => x.toLowerCase())))
    const factions = Object.keys(FACTIONS).filter((f) => tags.has(f)).map(factionSub)
    const chars = [...new Set(subjectsOf(data.catalog, data.index).flatMap((x) => (x.kind === 'character' ? x.characters : [])))].map(characterSub)
    return { author: [...big, ...authors], faction: factions, character: chars, theme: THEMES.map((x) => ({ kind: 'theme' as const, key: x.key, name: x.name })) }
  }, [data.catalog, data.index])
  const counts = useMemo(() => new Map<string, ReturnType<typeof subCounts>>(), [data.catalog])
  const countOf = (s: Subscription) => {
    if (!counts.has(subKey(s))) counts.set(subKey(s), subCounts(data.catalog, s, day))
    return counts.get(subKey(s))!
  }
  const group = (kind: Subscription['kind']) => {
    const seen = new Set<string>()
    const list = [...subs.filter((s) => s.kind === kind), ...suggested.filter((s) => s.kind === kind), ...all[kind]]
      .filter((s) => (seen.has(subKey(s)) ? false : (seen.add(subKey(s)), true)))
      .filter((s) => kind === 'theme' || subs.some((x) => subKey(x) === subKey(s)) || countOf(s).mods > 0) // the player's own always stay
    const hit = q.trim() ? list.filter((s) => normName(subName(s)).includes(normName(q))) : list
    return { shown: q.trim() || open[kind] ? hit : hit.slice(0, 6), total: hit.length }
  }
  const fromPlaysets = (s: Subscription) => suggested.some((x) => subKey(x) === subKey(s))
  const tile = (s: Subscription) => {
    const n = countOf(s)
    const pic = data.catalog.mods.find((m) => matches(m, s) && coverCandidates(m).length)
    const theme = s.kind === 'theme' ? THEMES.find((x) => x.key === s.key) : undefined
    return (
      <div key={subKey(s)} className="sub-tile">
        <span className="ic">{pic ? <ModCover mods={[pic]} /> : null}</span>
        <div className="tx">
          <b>{subName(s)}{s.kind === 'author' && data.catalog.authors?.some((a) => a.id === s.key) ? ' ✦' : ''}</b>
          <small>{theme ? t(theme.text) : [tn(n.mods, '{n} mod', '{n} mods'), n.fresh ? t('{n} new', { n: n.fresh }) : '', fromPlaysets(s) ? t('from your playsets') : ''].filter(Boolean).join(' · ')}</small>
        </div>
        <SubscribeButton sub={s} />
      </div>
    )
  }
  const section = (kind: Subscription['kind'], title: string, note?: string) => {
    const g = group(kind)
    if (!g.total) return null
    return (
      <>
        <div className="sub-head">
          <h4 className="kicker">{title}</h4>
          {!q.trim() && g.total > 6 && <a onClick={() => setOpen({ ...open, [kind]: !open[kind] })}>{open[kind] ? t('Show fewer') : t('Show all {n}', { n: g.total })}</a>}
        </div>
        <div className="sub-grid">{g.shown.map(tile)}</div>
        {note && <p className="small muted">{note}</p>}
      </>
    )
  }
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal subs-dialog" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose}>×</button>
        <h2>{t('Your subscriptions')}</h2>
        <p className="lead">{t('New mods and new versions from what you subscribe to come first in For you, and a card tells you when one arrives. Kept on this PC, nothing is sent.')}</p>
        <input className="sub-search" value={q} autoFocus placeholder={t('Find an author, faction or character…')} onChange={(e) => setQ(e.target.value)} />
        {section('author', t('Authors'), !q.trim() && suggested.some((s) => s.kind === 'author') ? t('Suggested first: authors whose mods are in your playsets.') : undefined)}
        {section('faction', t('Factions'))}
        {section('character', t('Characters'))}
        {section('theme', t('Themes'))}
        {q.trim() && !(['author', 'faction', 'character', 'theme'] as const).some((k) => group(k).total) && <p className="muted">{t('Nothing found.')}</p>}
        <div className="form-actions spread">
          <span className="small muted">{t('Also on every author, character and mod page: ★ Subscribe.')}</span>
          <button className="primary" onClick={onClose}>{t('Done')}</button>
        </div>
      </div>
    </div>
  )
}

/** Who a mod's ★ Subscribe button follows: its first author (by their Exalted id when they have one). */
export function authorSubOf(data: ReturnType<typeof useData>, mod: Mod): Subscription | null {
  const name = (mod.authors ?? [])[0]
  if (!name) return null
  const a = data.catalog.scene?.find((x) => x.names.some((n) => normName(n) === normName(name)))
  return authorSub(a ? a.name : name, a?.id)
}

