import { useEffect, useMemo, useState } from 'react'
import type { Mod, Preset } from '@catalog/schema'
import { CONTRIBUTION_LABEL, type Contribution, type ContributionStatus, type SharedRecord } from '@shared/community'
import { nameOf, templateOf } from '@shared/profile'
import { bigImages, playsetMods } from './ModCover'
import { useData } from './data'
import { statsOn } from '@shared/stats'
import { CatalogNumbers, CommunityNumbers, HistoryNumbers, StatsNumbers } from './Stats'
import { useEscape } from './escape'
import { t, tn } from './i18n'
import { favourites, featured, forYou, fromSubscriptions, newMods, subKey, subName, updatedMods, type Why } from '@shared/feed'
import { byMaker, rankPlaysets, ranOf, sharedBy, subjectsOf, turnsPlayed } from '@shared/setups'
import { CardRow, FeaturedMagazine, FeedCard, SubscriptionsDialog, useFeedContext, useNotForMe, useSubscriptions } from './Scene'
import { Pic, subjectPictures } from './Start'
import { openPlace, useNavState } from './nav'

const RULE_TEXT: Record<string, string> = {
  requires: 'requires', incompatible: 'is incompatible with', recommends: 'works well with', optional: 'optional for',
  loadAbove: 'loads above', loadBelow: 'loads below', supersedes: 'replaces', extends: 'extends'
}

const REASON: Record<string, string> = { start: 'it did not start', campaign: 'a crash in the campaign', content: 'content missing or broken', other: 'something else' }

export type ActivityAt = 'setups' | 'sent' | 'rules' | 'numbers'
type View = 'foryou' | 'featured' | 'new' | 'updated' | 'favourites' | 'playsets' | 'collections' | 'contributions' | ActivityAt

/**
 * Community (mocks/cn1–cn3): the scene's showcase – featured mods, what is new and updated, what players recommend,
 * shared playsets (the player's own on top), and "For you" from the player's subscriptions and playsets; what the player
 * sent (contributions, flags, rules) and the statistics have tabs of their own.
 */
export function CommunityView() {
  const data = useData()
  const [stored, setView] = useNavState<View>('community.view', 'foryou')
  // Places saved before the Your contributions tab name its parts.
  const view: View = stored === 'sent' || stored === 'rules' ? 'contributions' : stored === 'setups' ? 'playsets' : stored
  const [subsOpen, setSubsOpen] = useState(false)
  const [filter, setFilter] = useState<string | null>(null)
  const ctx = useFeedContext()
  const { subs } = useSubscriptions()
  const notForMe = useNotForMe()
  const day = ctx.today
  const lists = useMemo(() => ({
    featured: featured(data.catalog, day, 3),
    allFeatured: featured(data.catalog, day, 12),
    fresh: newMods(data.catalog, day),
    updated: updatedMods(data.catalog, day),
    favourites: favourites(data.catalog, ctx.statsOn),
    forYou: forYou(data.catalog, ctx),
    fromSubs: fromSubscriptions(data.catalog, subs, day),
    playsets: rankPlaysets(data.catalog.presets.filter((p) => p.origin === 'community'), ranOf(data.catalog)),
    collections: rankPlaysets(data.catalog.collections ?? [], ranOf(data.catalog))
  }), [data.catalog, day, ctx, subs])
  const featuredIds = new Set(lists.featured.map((m) => m.id))
  // What fits the player first (a reason of their own), then the rest of the feed, so the row is never empty.
  const inSubs = new Set(lists.fromSubs.slice(0, 5).map((f) => f.mod.id))
  const picked = lists.forYou.filter((f) => !featuredIds.has(f.mod.id) && !inSubs.has(f.mod.id))
  // A filter for a subscription the player has since taken back counts as none.
  const on = filter && subs.some((s) => subName(s) === filter) ? filter : null
  const subsShown = on ? lists.fromSubs.filter((f) => f.reasons.includes(on)).map((f) => ({ ...f, reasons: [on] })) : lists.fromSubs
  const tabs: { id: View; title: string; n?: number }[] = [
    { id: 'foryou', title: t('For you') },
    { id: 'featured', title: t('Featured'), n: lists.allFeatured.length },
    { id: 'new', title: t('New'), n: lists.fresh.length },
    { id: 'updated', title: t('Updated'), n: lists.updated.length },
    { id: 'favourites', title: t('Favourites') },
    { id: 'playsets', title: t('Full Playsets'), n: lists.playsets.length },
    { id: 'collections', title: t('Collections'), n: lists.collections.length },
    { id: 'contributions', title: t('Your contributions') },
    { id: 'numbers', title: t('Statistics') }
  ]
  const grid = (mods: Mod[], why?: Why) => (
    <div className="feed-grid">{mods.map((m) => <FeedCard key={m.id} mod={m} why={why} />)}</div>
  )
  return (
    <div className="comm2">
      <header className="comm2-head">
        <h1 className="fd">{t('Community')}</h1>
        <nav className="comm2-tabs">
          {tabs.map((x) => (
            <a key={x.id} className={view === x.id ? 'on' : ''} onClick={() => setView(x.id)}>{x.title}{x.n ? <span className="n">{x.n}</span> : null}</a>
          ))}
        </nav>
        <div className="comm2-actions">
          <button onClick={() => setSubsOpen(true)}>★ {t('Subscriptions')}{subs.length ? ` · ${subs.length}` : ''}</button>
          <button onClick={() => data.contribute({ type: 'new-mod' })}>{t('Suggest a mod')}</button>
        </div>
      </header>
      <div className="comm2-body">
        {view === 'foryou' && (
          <>
            <FeaturedMagazine mods={lists.featured} />
            {subs.length > 0 ? (
              <CardRow title={t('From your subscriptions')} items={subsShown} all={() => setSubsOpen(true)} allLabel={t('Manage')} reasonAsTopic
                empty={on ? t('Nothing new from {name} in the last 30 days.', { name: on }) : t('Nothing new from your subscriptions in the last 30 days.')}
                extra={<span className="text-filter">
                  <a className={!on ? 'on' : ''} onClick={() => setFilter(null)}>{t('All')}</a>
                  {subs.map((s) => <a key={subKey(s)} className={on === subName(s) ? 'on' : ''} onClick={() => setFilter(subName(s))}>{subName(s)}</a>)}
                </span>} />
            ) : (
              <section className="feed-row empty-subs">
                <h2 className="fd">{t('From your subscriptions')}</h2>
                <p className="muted">{t('Subscribe to authors, factions, characters or themes: their new mods and versions come first here.')} <a onClick={() => setSubsOpen(true)}>{t('Choose subscriptions')} ›</a></p>
              </section>
            )}
            {(picked.length > 0 || notForMe.ids.size > 0) && (
              <section className="feed-row">
                <div className="feed-row-head">
                  <h2 className="fd">{t('Picked for you')}</h2><span className="small muted">{t('By your playsets and subscriptions first; worked out on this PC only')}</span>
                  {notForMe.ids.size > 0 && <a className="all" onClick={notForMe.clear}>{tn(notForMe.ids.size, '{n} hidden – show it again', '{n} hidden – show them again')}</a>}
                </div>
                <div className="feed-cards">
                  {picked.slice(0, 5).map((f) => <FeedCard key={f.mod.id} mod={f.mod} why={f.why} reason={f.reasons[0]} onHide={() => notForMe.hide(f.mod.id)} />)}
                </div>
              </section>
            )}
            <CardRow title={t('New in the catalog')} items={lists.fresh} all={() => setView('new')} />
            <CardRow title={t('Community favourites')} items={lists.favourites} all={() => setView('favourites')} />
            {!lists.favourites.length && (
              <section className="feed-row">
                <h2 className="fd">{t('Community favourites')}</h2>
                <p className="muted">{t('Nobody has recommended a mod yet. Open a mod you like and press ♥ Recommend.')}</p>
              </section>
            )}
          </>
        )}
        {view === 'featured' && <><h2 className="fd feed-title">{t('Featured')}</h2><p className="muted feed-lead">{t('New mods and new versions from the big names of the scene, and the maintainers’ picks.')}</p>{grid(lists.allFeatured)}</>}
        {view === 'new' && <><h2 className="fd feed-title">{t('New in the catalog')}</h2><p className="muted feed-lead">{t('In the catalog for less than 30 days, newest first.')}</p>{grid(lists.fresh, 'new')}</>}
        {view === 'updated' && <><h2 className="fd feed-title">{t('Updated')}</h2><p className="muted feed-lead">{t('Changed in the last 30 days, newest first.')}</p>{grid(lists.updated, 'updated')}</>}
        {view === 'favourites' && <><h2 className="fd feed-title">{t('Favourites')}</h2><p className="muted feed-lead">{t('What players recommend (♥), with what they had running for an hour or more when they share statistics.')}</p>{lists.favourites.length ? grid(lists.favourites) : <p className="muted">{t('Nobody has recommended a mod yet. Open a mod you like and press ♥ Recommend.')}</p>}</>}
        {view === 'playsets' && <><Activity show={['setups']} /><Playsets presets={lists.playsets} /></>}
        {view === 'collections' && <><Activity show={['setups']} collections /><Collections list={lists.collections} /></>}
        {view === 'numbers' && <div className="activity stats-page"><StatsNumbers /><HistoryNumbers /><CommunityNumbers /><CatalogNumbers /></div>}
        {view === 'contributions' && <Activity show={['sent', 'rules']} />}
      </div>
      {subsOpen && <SubscriptionsDialog onClose={() => setSubsOpen(false)} />}
    </div>
  )
}

/** Shared playsets, the maker's first, then the best rated; a click opens it in Play. */
function Playsets({ presets }: { presets: Preset[] }) {
  const data = useData()
  const subjects = useMemo(() => subjectsOf(data.catalog, data.index), [data.catalog, data.index])
  return (
    <>
      <h2 className="fd feed-title">{t('Playsets from the community')}</h2>
      <p className="muted feed-lead">{t('Lists players shared that worked for them; the makers’ own first, then by votes, players and how far they were played.')} <a onClick={() => data.goTab('profiles')}>{t('Share one of yours from its playset')} ›</a></p>
      <div className="feed-grid playsets">
        {presets.map((p) => {
          const s = subjects.find((x) => x.presets.includes(p))
          const turns = turnsPlayed(p.community?.far)
          const ran = statsOn(data.settings) ? ranOf(data.catalog)(p) : 0
          return (
            // A setup without a character or theme of the start page (a list of its own nobody plays as) opens as a
            // playset in Playsets; the rest on Play's page for the setup.
            <div key={p.id} className="feed-card" onClick={() => openPlace(s ? { tab: 'play', 'play.subject': s.key, 'play.setup': p } : { tab: 'profiles', 'profiles.selected': { kind: 'preset', id: p.id } })}>
              <div className="pic">{s ? <Pic urls={subjectPictures(data, s)} first={subjectPictures(data, s).chosen} letter={p.name.slice(0, 1)} /> : null}</div>
              <div className="tx">
                <div className="kicker">{byMaker(p) ? t('By its maker ✦') : s?.name ?? ''}</div>
                <b>{p.name}</b>
                <small>{[sharedBy(data.catalog, p) ? t('by {name}', { name: sharedBy(data.catalog, p)! }) : '', tn(p.entries.length, '{n} mod', '{n} mods')].filter(Boolean).join(' · ')}</small>
                {/* What speaks for it, where the eye goes: how far its sharer played, players who ran it an hour without a crash. */}
                {(p.community?.far || ran > 0) && (
                  <div className="proof">
                    {p.community?.far && <span title={p.community.far}>⚔ {turns ? (turns >= 200 && !/\d/.test(p.community.far) ? t('Played to the end') : t('Played to turn {n}', { n: turns })) : t('Played: {far}', { far: p.community.far })}</span>}
                    {ran > 0 && <span>✓ {tn(ran, '{n} player: 1 h+ without a crash', '{n} players: 1 h+ without a crash')}</span>}
                  </div>
                )}
              </div>
              <div className="foot"><span>{p.votes ? `▲ ${p.votes.up} · ▼ ${p.votes.down}` : t('new')}</span><span>{p.uses && statsOn(data.settings) ? tn(p.uses, '{n} player uses it', '{n} players use it') : ''}</span></div>
            </div>
          )
        })}
      </div>
    </>
  )
}

/** Small collections players shared: a few mods that belong together, added to any playset in one go. A click shows the list. */
function Collections({ list }: { list: Preset[] }) {
  const data = useData()
  const open = (p: Preset) => openPlace({ tab: 'profiles', 'profiles.selected': { kind: 'preset', id: p.id } })
  return (
    <>
      <h2 className="fd feed-title">{t('Collections')}</h2>
      <p className="muted feed-lead">{t('A few mods that belong together: a campaign with its translation and patches, looks that match. Add one to any playset.')} <a onClick={() => data.goTab('profiles')}>{t('Share one from a playset of yours')} ›</a></p>
      {!list.length && <p className="muted">{t('None yet. Start an empty playset, add the mods that belong together and press Share.')}</p>}
      <div className="feed-grid collections">
        {list.map((p) => {
          const by = sharedBy(data.catalog, p)
          const names = [...new Set(p.entries.map((e) => (e.target && 'mod' in e.target ? data.index.mods.get(e.target.mod)?.name ?? e.pack : e.pack)))]
          return (
            <div key={p.id} className="feed-card" onClick={() => open(p)} title={names.join('\n')}>
              <div className="pic"><Pic urls={bigImages(playsetMods(data.index.mods, p))} letter={p.name.slice(0, 1)} /></div>
              <div className="tx">
                {byMaker(p) && <div className="kicker">{t('By its maker ✦')}</div>}
                <b>{p.name}</b>
                <small>{[by ? t('by {name}', { name: by }) : '', tn(names.length, '{n} mod', '{n} mods')].filter(Boolean).join(' · ')}</small>
                <p className="notes">{p.description ?? names.slice(0, 4).join(', ')}</p>
              </div>
              <div className="foot"><span>{p.votes ? `▲ ${p.votes.up} · ▼ ${p.votes.down}` : t('new')}</span><span>{p.community?.reviewed === false ? t('not reviewed yet') : p.uses && statsOn(data.settings) ? tn(p.uses, '{n} player uses it', '{n} players use it') : ''}</span></div>
            </div>
          )
        })}
      </div>
    </>
  )
}

/** `collections`: of what the player shared, the small collections instead of the setups. */
function Activity({ show, collections }: { show: ActivityAt[]; collections?: boolean }) {
  const data = useData()
  const [sent, setSent] = useState<Contribution[]>([])
  const [shared, setShared] = useState<SharedRecord[]>([])
  const [statuses, setStatuses] = useState<Record<string, ContributionStatus>>({})
  const [flagged, setFlagged] = useState<{ rule: string; at: string }[]>([])
  const [editing, setEditing] = useState<SharedRecord | null>(null)
  useEffect(() => {
    window.api.listContributions().then((list) => {
      setSent(list)
      const urls = list.flatMap((c) => (c.url ? [c.url] : []))
      if (urls.length) window.api.contributionStatus(urls).then(setStatuses, () => {})
    })
    window.api.listShared().then(setShared, () => {})
    // Rules flagged from any profile (one entry per rule, the first time it was flagged).
    window.api.listProfiles().then((ps) => {
      const all = new Map<string, string>()
      for (const p of ps) for (const [rule, at] of Object.entries(p.flagged ?? {})) if (!all.has(rule) || at < all.get(rule)!) all.set(rule, at)
      setFlagged([...all].map(([rule, at]) => ({ rule, at })))
    }, () => {})
  }, [])
  const mineHere = (s: SharedRecord) => (s.kind === 'collection') === !!collections
  const statusText = (c: Contribution) => {
    const st = c.url ? statuses[c.url] : undefined
    if (!st) return c.sentAs === 'relay' ? t('sent') : c.sentAs === 'issue' ? t('GitHub issue') : t('copied')
    if (c.type === 'bug') return st.state === 'added' ? (st.reason ? t('fixed: {reason}', { reason: st.reason }) : t('fixed')) : st.state === 'not-added' ? (st.reason ? t('closed: {reason}', { reason: st.reason }) : t('closed')) : t('waiting for a maintainer')
    return st.state === 'added' ? t('in the catalog now') : st.state === 'not-added' ? (st.reason ? t('not added: {reason}', { reason: st.reason }) : t('not added')) : t('waiting for a maintainer')
  }
  const flagText = (rule: string) => {
    const f = data.catalog.ruleFlags?.[rule]
    if (f?.decision === 'retired') return f.by === 'players' ? t('rule retired: enough players agreed') : t('rule retired after the flags')
    if (f?.decision === 'changed') return f.answer ? t('rule changed: {answer}', { answer: f.answer }) : t('rule changed')
    if (f?.decision === 'kept') {
      const stays = f.by === 'author' ? t('checked by its author, the rule stays') : t('checked, the rule stays')
      return f.answer ? `${stays}: ${f.answer}` : stays
    }
    return f?.flags ? tn(f.flags, 'waiting, {n} player flagged it', 'waiting, {n} players flagged it') : t('waiting')
  }

  return (
    <div className="activity">
        {show.includes('setups') && shared.some(mineHere) && (
          <section id="your-setups" className="shared-by-you">
            <h2 className="fd feed-title">{t('Shared by you')}</h2>
            <p className="muted feed-lead">{t('What players say about the lists you shared. Nobody sees who voted.')}</p>
            {(
              shared.filter(mineHere).reverse().map((sr) => {
                const pr = templateOf(data.catalog, `community-${sr.id}`)
                const v = pr?.votes
                return (
                  <div key={sr.id} className="issue">
                    <div className="h">
                      <b>{pr?.name ?? sr.name}</b>
                      <span className="votes-mini">{v ? `▲ ${v.up} · ▼ ${v.down}` : t('no votes yet')}</span>
                    </div>
                    <div className="why">{sharedState(sr, pr)}</div>
                    {pr && <p>{sharedStats(pr, statsOn(data.settings))}</p>}
                    <div className="row-links">
                      <a onClick={() => setEditing(sr)}>{t('Edit your notes')}</a>
                      {pr && <a onClick={() => data.openProfile({ preset: pr.id })}>{t('Open in the editor')}</a>}
                    </div>
                  </div>
                )
              })
            )}
          </section>
        )}
        {show.includes('sent') && (
          <section id="your-contributions">
            <h2 className="fd feed-title">{t('Sent contributions')}</h2>
            <p className="muted feed-lead">{t('Mods you suggested, feedback, corrections, fixes, bug reports and the rules you flagged – and what became of them.')}</p>
            {sent.length + flagged.length === 0 && <p className="muted">{t('None yet. Open a mod for feedback, rules and corrections.')}</p>}
            {[...sent].reverse().map((c) => (
              <div key={c.id} className="sent-row">
                <span className="kind">{t(CONTRIBUTION_LABEL[c.type])}</span>
                <span className="title">{c.title}</span>
                <span className="when">{c.createdAt.slice(0, 10)}</span>
                <span className="state">{statusText(c)}</span>
              </div>
            ))}
            {flagged.map((f) => (
              <div key={f.rule} className="sent-row">
                <span className="kind">{t('Flag')}</span>
                <span className="title">{ruleTitle(f.rule, data)}</span>
                <span className="when">{f.at.slice(0, 10)}</span>
                <span className="state">{flagText(f.rule)}</span>
              </div>
            ))}
          </section>
        )}
        {show.includes('rules') && (
          <section>
            <h2 className="fd feed-title contrib-sec">{t('Your own rules')}</h2>
            <p className="muted feed-lead">{t('They apply in this app at once: playsets and load orders follow them.')}</p>
            {data.rules.length === 0 ? <p className="muted">{t('None yet. Open a mod and use “Suggest a rule”.')}</p> : data.rules.map((r) => (
              <div key={r.id} className="sent-row">
                <span className="title"><a onClick={() => data.openMod(r.modId)}>{data.index.mods.get(r.modId)?.name ?? r.modId}</a> {RULE_TEXT[r.kind] ? t(RULE_TEXT[r.kind]) : r.kind} {nameOf(data.catalog, data.index, r.other)}{r.note && <span className="muted"> · {r.note}</span>}</span>
                <span className="state"><a onClick={() => data.saveRules(data.rules.filter((x) => x.id !== r.id))}>{t('Remove')}</a></span>
              </div>
            ))}
          </section>
        )}
      {editing && <EditSetupDialog setup={editing} onClose={() => setEditing(null)} onSaved={(sr) => {
        const next = shared.map((x) => (x.id === sr.id ? sr : x))
        setShared(next)
        void window.api.saveShared(next)
      }} />}
    </div>
  )
}

/** "Shared 2026-11-17 · shown in Play · not reviewed yet" */
function sharedState(s: SharedRecord, p?: Preset): string {
  const days = (Date.now() - Date.parse(s.at)) / 86400000
  return [
    t('Shared {date}', { date: s.at.slice(0, 10) }),
    p ? (s.kind === 'collection' ? t('shown here') : t('shown on the start page')) : days < 3 ? (s.kind === 'collection' ? t('shows up here within a day') : t('shows up on the start page within a day')) : t('not shown (taken out by a maintainer, or the daily update has not run)'),
    p?.community?.reviewed === false ? t('not reviewed yet') : '',
    p?.community?.corrected ? t('a maintainer corrected its name or character') : ''
  ].filter(Boolean).join(' · ')
}

/** "▲ 14 worked · ▼ 1 didn't (it did not start) · 23 players use it" */
function sharedStats(p: Preset, on: boolean): string {
  const v = p.votes
  const why = Object.entries(v?.reasons ?? {}).map(([k, n]) => `${n > 1 ? `${n}× ` : ''}${REASON[k] ? t(REASON[k]) : k}`).join(', ')
  return [
    v ? t('▲ {n} worked', { n: v.up }) : t('no votes yet'),
    v?.down ? `${t("▼ {n} didn't", { n: v.down })}${why ? ` (${why})` : ''}` : '',
    p.uses && on ? tn(p.uses, '{n} player uses it', '{n} players use it') : ''
  ].filter(Boolean).join(' · ')
}

/** A flagged rule in words: "conflict|mod:a|mod:b" → "A and B do not go together" (names from the catalog). */
function ruleTitle(rule: string, data: ReturnType<typeof useData>): string {
  const [kind, ...keys] = rule.split('|')
  const name = (k: string) => (k.startsWith('mod:') ? data.index.mods.get(k.slice(4))?.name ?? k.slice(4) : k)
  if (kind === 'conflict') return t('{a} and {b} do not go together', { a: name(keys[0]), b: name(keys[1]) })
  if (kind === 'requires') return t('{a} needs {b}', { a: name(keys[0]), b: name(keys[1]) })
  if (kind === 'load') return t('{a} loads above {b}', { a: name(keys[0]), b: name(keys[1]) })
  if (kind === 'outdated') return t('{a} is replaced by {b}', { a: name(keys[0]), b: name(keys[1]) })
  if (kind === 'stops') return t('{a} does not start', { a: name(keys[0]) })
  if (kind === 'old') return t('{a} is older than the last big game update', { a: name(keys[0]) })
  if (kind === 'looks') return t("{a} changes {who}'s look by stage", { a: name(keys[0]), who: keys[1] })
  if (kind === 'avoid') return t('{a} is avoided in a setup', { a: name(keys[1]) })
  return rule
}

/** Changes the words of a setup this install shared; the relay accepts it only from this install. */
function EditSetupDialog({ setup, onClose, onSaved }: { setup: SharedRecord; onClose(): void; onSaved(s: SharedRecord): void }) {
  useEscape(onClose)
  const [name, setName] = useState(setup.name)
  const [shownAs, setShownAs] = useState(setup.shownAs ?? '')
  const [far, setFar] = useState(setup.far ?? '')
  const [notes, setNotes] = useState(setup.notes ?? '')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const save = async () => {
    setBusy(true)
    const s = { ...setup, name: name.trim(), shownAs: shownAs.trim() || undefined, far: far.trim() || undefined, notes: notes.trim() || undefined }
    const r = await window.api.editSetup({ id: s.id, name: s.name, shownAs: s.shownAs, far: s.far, notes: s.notes })
    setBusy(false)
    setDone(r.message)
    if (r.ok) onSaved(s)
  }
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal share" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose}>×</button>
        <h2>{setup.kind === 'collection' ? t('Edit your collection') : t('Edit your shared setup')}</h2>
        {done ? (
          <>
            <p>{done}</p>
            <div className="form-actions"><button className="primary" onClick={onClose}>{t('Close')}</button></div>
          </>
        ) : (
          <div className="form">
            <p className="small muted">{t('The mod list stays as shared. To change it, share it again.')}</p>
            <label>{t('Name')}<input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></label>
            <label>{t('Your name')}<input value={shownAs} maxLength={40} placeholder={t('e.g. your Discord or LoversLab name')} onChange={(e) => setShownAs(e.target.value)} />
              <span className="small muted">{t('Shown as “by …” with the playset. Leave it empty to share anonymously.')}</span>
            </label>
            {setup.kind !== 'collection' && <label>{t('How far did you play?')}<input value={far} maxLength={120} placeholder={t('e.g. turn 160, corruption stage 7')} onChange={(e) => setFar(e.target.value)} /></label>}
            <label>{t('Notes for players')}<textarea rows={4} value={notes} maxLength={1000} placeholder={t('What it is good for, what you changed and why (no links)')} onChange={(e) => setNotes(e.target.value)} /></label>
            <div className="form-actions">
              <button className="primary" disabled={!name.trim() || busy} onClick={() => void save()}>{busy ? t('Saving…') : t('Save')}</button>
              <button onClick={onClose}>{t('Cancel')}</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
