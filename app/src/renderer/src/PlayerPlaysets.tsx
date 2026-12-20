import { useEffect, useMemo, useRef, useState } from 'react'
import type { Catalog, Mod } from '@catalog/schema'
import type { SharedRecord } from '@shared/community'
import { byMaker, ranOf, sharedBy, subjectsOf } from '@shared/setups'
import { bannerMods, headliner } from '@shared/feed'
import { farLine, plainName, playersSay, playsetShowcase, playsetTitle, sharedAgo, type PlaysetCard } from '@shared/showcase'
import { statsOn } from '@shared/stats'
import { bigImages } from './ModCover'
import { useData } from './data'
import { useEscape } from './escape'
import { t, tn } from './i18n'
import { openPlace, useNavState } from './nav'
import { ShareDialog } from './ShareDialog'
import { Pic } from './Start'

/** A small picture that loads when it comes into view and tries the next one when one does not load. */
function Shot({ mod }: { mod: Mod }) {
  const urls = bigImages([mod])
  const [i, setI] = useState(0)
  return i < urls.length ? <img key={urls[i]} src={urls[i]} loading="lazy" referrerPolicy="no-referrer" alt="" onError={() => setI(i + 1)} /> : null
}

/** How many cards fit side by side. */
function useColumns() {
  const ref = useRef<HTMLDivElement>(null)
  const [cols, setCols] = useState(4)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const fit = () => setCols(Math.max(3, Math.min(6, Math.floor((el.clientWidth + 16) / 326))))
    fit()
    const o = new ResizeObserver(fit)
    o.observe(el)
    return () => o.disconnect()
  }, [])
  return { ref, cols }
}

/** One player's list: who shared it, pictures of what they added, their own words, and what other players say. */
function PlayerCard({ card, span = 1 }: { card: PlaysetCard; span?: number }) {
  const data = useData()
  const { preset: p, subject: s } = card
  const stats = statsOn(data.settings)
  const by = sharedBy(data.catalog, p)
  const say = playersSay(p, stats ? ranOf(data.catalog)(p) : 0)
  const pics = card.pics.slice(0, span > 1 ? 5 : 4)
  const more = card.added - Math.min(card.ownPics, pics.length)
  const names = card.own.slice(0, 3).map((m) => plainName(m.name))
  // A list without a character or theme of the start page opens as a playset in Playsets; the rest on Play's page for it.
  const open = () => openPlace(s ? { tab: 'play', 'play.subject': s.key, 'play.setup': p } : { tab: 'profiles', 'profiles.selected': { kind: 'preset', id: p.id } })
  const added = tn(card.added, 'Added {n} mod', 'Added {n} mods')
  return (
    <div className={`pl-card${span > 1 ? ' big' : ''}`} style={span > 1 ? { gridColumn: `span ${span}` } : undefined} onClick={open}>
      <div className="pl-who">
        <div className={`pl-av${by ? '' : ' anon'}`}>{by ? [...by][0].toUpperCase() : <svg viewBox="0 0 24 24" aria-hidden><circle cx="12" cy="8" r="4.4" /><path d="M3.5 21c.5-5 4-7.6 8.5-7.6s8 2.6 8.5 7.6z" /></svg>}</div>
        <div>
          <b>{by ?? t('A player')}{p.official ? <span className="feat-mark"> ✦ {t('Official list')}</span> : byMaker(p) && <span className="feat-mark"> ✦ {t('mod author')}</span>}</b>
          <small>{[sharedAgo(p.source.date), farLine(p.community?.far)].filter(Boolean).join(' · ')}</small>
        </div>
      </div>
      <div className={`pl-pics n${pics.length}`}>
        {pics.map((m, i) => (
          <div key={m.id} title={m.name}>
            {i === 0 && span > 1 ? <Pic urls={bigImages([m])} /> : <Shot mod={m} />}
            {i === pics.length - 1 && i > 0 && more > 0 && <span className="more">+{more}</span>}
          </div>
        ))}
      </div>
      <div className="pl-tx">
        <b className="t">{playsetTitle(card)}</b>
        {p.description && <q>{p.description}</q>}
        <p>{card.added ? (names.length ? `${added}: ${names.join(', ')}${card.added > names.length ? ' …' : ''}` : added) : t('The template as it is')}</p>
      </div>
      <div className="pl-say">
        <span className={say.mood}>{say.text}</span>
        <small>{p.community?.reviewed === false ? t('not reviewed yet') : p.uses && stats ? tn(p.uses, '{n} plays it', '{n} play it') : ''}</small>
      </div>
    </div>
  )
}

/** Community → Full Playsets (mocks/ct1–ct3): the lists players built and shared, by character. */
export function PlayerPlaysets() {
  const data = useData()
  const stats = statsOn(data.settings)
  const subjects = useMemo(() => subjectsOf(data.catalog, data.index), [data.catalog, data.index])
  // While the start page leads with a character, their section comes first, with the official list of their campaign.
  const lead = useMemo(() => headliner(bannerMods(data.catalog, new Date().toISOString().slice(0, 10)))?.featured?.headline?.character, [data.catalog])
  const { makers, groups } = useMemo(() => playsetShowcase(data.catalog, subjects, lead), [data.catalog, subjects, lead])
  const [picked, setPicked] = useNavState<string | null>('community.playsetsOf', null)
  const [sharing, setSharing] = useState(false)
  const { ref, cols } = useColumns()
  const all = [...makers, ...groups.flatMap((g) => g.cards)]
  const only = picked ? all.filter((c) => c.group === picked) : []
  const on = only.length ? picked : null
  const names = useMemo(() => {
    const n = new Map<string, number>()
    for (const c of all) n.set(c.group, (n.get(c.group) ?? 0) + 1)
    const first = groups.find((g) => g.cards.some((c) => c.preset.official))?.name
    return [...n].sort((a, b) => Number(b[0] === first) - Number(a[0] === first) || b[1] - a[1])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [makers, groups])
  const shared = all.filter((c) => !c.preset.official)
  const uses = shared.reduce((n, c) => n + (c.preset.uses ?? 0), 0), works = shared.reduce((n, c) => n + (c.preset.votes?.up ?? 0), 0)
  // What a section's line says: the official list of the campaign first, then the players'.
  const count = (cards: PlaysetCard[]) => {
    const players = cards.filter((c) => !c.preset.official).length
    return cards.length > players ? tn(players, 'The official list and {n} playset from a player', 'The official list and {n} playsets from players') : tn(players, '{n} playset from a player', '{n} playsets from players')
  }
  // The first card is the one most speaks for: it takes the room the others leave, at least two columns.
  const row = (cards: PlaysetCard[], lead: boolean) => cards.map((c, i) => <PlayerCard key={c.preset.id} card={c} span={lead && i === 0 ? Math.max(2, Math.min(3, cols - cards.length + 1)) : 1} />)
  const grid = { gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }
  const several = groups.filter((g) => g.cards.length > 1), single = groups.filter((g) => g.cards.length === 1).map((g) => g.cards[0])
  return (
    <div className="pl-page" ref={ref}>
      <div className="pl-top">
        <div>
          <h2 className="fd">{t('Built by players')}</h2>
          <p>
            {tn(shared.length, '{n} playset, put together and shared by a player.', '{n} playsets, put together and shared by players.')}
            {works > 0 && ' ' + (uses > 0 && stats ? t('Others took them over {uses} times and said {works} times that it works.', { uses, works }) : t('Others said {works} times that it works.', { works }))}
          </p>
        </div>
        <button className="primary" onClick={() => setSharing(true)}>{t('Share your playset')}</button>
      </div>
      {!all.length && <p className="muted">{t('No shared setups yet.')}</p>}
      {names.length > 1 && (
        <nav className="text-filter pl-filter">
          <a className={on ? '' : 'on'} onClick={() => setPicked(null)}>{t('All')} <small>{all.length}</small></a>
          {names.map(([name, n]) => <a key={name} className={on === name ? 'on' : ''} onClick={() => setPicked(name)}>{name} <small>{n}</small></a>)}
        </nav>
      )}
      {on ? (
        <section>
          <div className="pl-head"><h3 className="fd">{on}</h3><span>{count(only)}</span></div>
          <div className="pl-row" style={grid}>{row(only, true)}</div>
        </section>
      ) : (
        <>
          {makers.length > 0 && (
            <section>
              <div className="pl-head"><h3 className="fd">{t('From the mods’ makers')}</h3><span>{t('how they play their own mods')}</span></div>
              <div className="pl-row" style={grid}>{row(makers, makers.length < cols)}</div>
            </section>
          )}
          {several.map((g) => (
            <section key={g.name}>
              <div className="pl-head">
                <h3 className="fd">{g.name}</h3><span>{count(g.cards)}</span>
                {g.cards.length > cols - 1 && <a onClick={() => setPicked(g.name)}>{t('See all {n}', { n: g.cards.length })} ›</a>}
              </div>
              <div className="pl-row" style={grid}>{row(g.cards.slice(0, cols - 1), true)}</div>
            </section>
          ))}
          {single.length > 0 && (
            <section>
              <div className="pl-head"><h3 className="fd">{several.length ? t('More characters') : t('All characters')}</h3><span>{t('one playset each so far')}</span></div>
              <div className="pl-row" style={grid}>{row(single, false)}</div>
            </section>
          )}
        </>
      )}
      {sharing && <ShareDialog onClose={() => setSharing(false)} />}
    </div>
  )
}

const ASKED = 'shareNameAsked'

/** The playsets this PC shared without a name that players now see as "A player"'s; asked about once. */
export async function namelessShares(catalog: Catalog): Promise<SharedRecord[]> {
  if (localStorage.getItem(ASKED)) return []
  const inCatalog = new Map([...catalog.presets, ...(catalog.collections ?? [])].map((p) => [p.id, p]))
  const open = (await window.api.listShared()).filter((s) => {
    const p = inCatalog.get(`community-${s.id}`)
    return !s.shownAs && p && !sharedBy(catalog, p)
  })
  if (open.length) localStorage.setItem(ASKED, '1')
  return open
}

/** One name for every playset this PC shared without one. */
export function ShareNameDialog({ shares, onClose }: { shares: SharedRecord[]; onClose(): void }) {
  useEscape(onClose)
  const [name, setName] = useState(() => localStorage.getItem('shareName') ?? '')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const save = async () => {
    const shownAs = name.trim()
    setBusy(true)
    let left = shares.length, message = ''
    for (const s of shares) {
      const r = await window.api.editSetup({ id: s.id, name: s.name, shownAs, far: s.far, notes: s.notes }).catch((e: unknown) => ({ ok: false, message: e instanceof Error ? e.message : String(e) }))
      message = r.message
      if (!r.ok) break
      left--
      await window.api.saveShared((await window.api.listShared()).map((x) => (x.id === s.id ? { ...x, shownAs } : x)))
    }
    localStorage.setItem('shareName', shownAs)
    setBusy(false)
    setDone(left ? `${message} ${t('You can add your name any time under Community → Full Playsets → Edit your notes.')}` : t('Thank you! Players see your name within a day.'))
  }
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal share" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose}>×</button>
        <h2>{t('Your name with your playsets')}</h2>
        {done ? (
          <>
            <p>{done}</p>
            <div className="form-actions"><button className="primary" onClick={onClose}>{t('Close')}</button></div>
          </>
        ) : (
          <form className="form" onSubmit={(e) => { e.preventDefault(); if (name.trim() && !busy) void save() }}>
            <p className="small muted">{t('Players see it with: {names}', { names: shares.map((s) => s.name).join(', ') })}</p>
            <label>{t('Your name')}<input autoFocus value={name} maxLength={40} placeholder={t('e.g. your Discord or LoversLab name')} onChange={(e) => setName(e.target.value)} /></label>
            <div className="form-actions">
              <button className="primary" disabled={!name.trim() || busy}>{busy ? t('Saving…') : t('Save')}</button>
              <button type="button" onClick={onClose}>{t('Cancel')}</button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
