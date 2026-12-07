import { useEffect, useMemo, useState } from 'react'
import Markdown from 'react-markdown'
import type { Mod, Preset } from '@catalog/schema'
import { lastMajorUpdate } from '@shared/health'
import { installSourceFor } from '@shared/install'
import { matchInstalled, parseTargetKey, targetKey } from '@shared/match'
import { playWith, subjectFacts } from '@shared/playwith'
import { conflictsIn, resolveProfile, type Profile } from '@shared/profile'
import {
  communityOf, favouriteOf, guidedProfile, lateListOf, setupDiff, stepsFor, subjectsOf, suggestedFor, tiersFor, voteLine,
  type Step, type Subject, type Tier, profileName } from '@shared/setups'
import { containedIn, hiddenBy, lookGiver, lookedAt, type PickOne, type Suggestion } from '@shared/suggest'
import { useData } from './data'
import { ModCover } from './ModCover'
import { ImportDialog } from './ImportDialog'
import { guideFor } from './ProfilesView'
import { ShareDialog } from './ShareDialog'
import { MadeBy, worksOf } from './Creators'
import { ManagedBy } from './Author'
import { FlagDialog, FlagLink } from './FlagDialog'
import { OtherApps } from './OtherApps'
import { keepStagesLabel, untilLabel } from './Suggestions'
import { lookPoint, withFlag, type CheckPoint } from '@shared/check'
import { dlcLine, ModSearch, PlayWithPage, type Pin } from './PlayWith'
import { useNavState } from './nav'
import { useLook } from './look'
import { t, tn } from './i18n'

/** Where a mod comes from, as the player meets it (the order the installer uses: Steam > LoversLab > Discord > Nexus). */
function sourceLabel(m: Mod): string {
  if (m.sources.steam?.length) return 'Steam Workshop · one click'
  if (m.sources.loverslab) return 'LoversLab · account needed'
  if (m.sources.discord) return 'Discord · download by hand'
  if (m.sources.nexus) return 'Nexus Mods · account needed'
  return 'Download by hand'
}

/**
 * "Play": the guided way to a profile. Pick a character or a theme, how much content, then the choices with pictures;
 * the result is an ordinary profile that installs and starts from the Profiles tab. Every page links to the full editor.
 */
export function PlayView() {
  const data = useData()
  const subjects = useMemo(() => subjectsOf(data.catalog, data.index), [data.catalog, data.index])
  // Each of these is a place the mouse's back button returns to (nav.ts).
  const [subjectKey, setSubjectKey] = useNavState<string | null>('play.subject', null)
  const [tier, setTier] = useNavState<Tier | null>('play.tier', null)
  const [setup, setSetup] = useNavState<Preset | null>('play.setup', null)
  const [community, setCommunity] = useNavState<boolean>('play.community', false)
  // "Play with a mod…": the mod's page, and the mod the chosen setup has to include.
  const [withMod, setWithMod] = useNavState<string | null>('play.withMod', null)
  const [pin, setPin] = useNavState<Pin | null>('play.pin', null)
  // What every setup loads and offers, worked out once when the player starts searching.
  const [factsOn, setFactsOn] = useState(false)
  // A mod page the back button returns to needs them too.
  const facts = useMemo(() => (factsOn || withMod ? subjectFacts(data.catalog, data.index, subjects) : null), [factsOn, withMod, data.catalog, data.index, subjects])
  const [query, setQuery] = useState('')
  // Without a choice the first character is shown: the page is never empty.
  const subject = subjects.find((s) => s.key === subjectKey) ?? subjects.find((s) => s.kind === 'character' && !s.vanilla) ?? subjects[0]
  const home = () => { setTier(null); setSetup(null); setSubjectKey(null); setPin(null); setWithMod(null); setCommunity(false) }
  const start = (key: string, p?: Pin) => { setPin(p ?? null); setSubjectKey(key); setWithMod(null); setCommunity(false) }
  const choose = (key: string) => { setSubjectKey(key); setSetup(null); setWithMod(null); setCommunity(false); setPin(null) }
  // A mod that belongs to one setup only (her campaign) goes straight to its sizes; otherwise its page asks.
  const openMod = (id: string) => {
    setFactsOn(true)
    setWithMod(id)
    const all = facts ?? subjectFacts(data.catalog, data.index, subjects)
    const pw = playWith(data.catalog, data.index, all, data.index.mods.get(id)!)
    const usable = pw.options.filter((o) => !o.conflicts.length)
    const own = usable.filter((o) => o.own)
    const only = !pw.blocked && (own.length === 1 && own[0].how !== 'add' ? own[0] : usable.length === 1 ? usable[0] : undefined)
    if (only) start(only.subject.key, { mod: id })
  }

  if (subject && tier) return <Guide subject={subject} tier={tier} pin={pin} onBack={() => setTier(null)} onHome={home} />
  const roster = (
    <Roster subjects={subjects} selected={withMod && !pin ? null : subject?.key ?? null} query={query} onSelect={choose}
      search={<ModSearch compact facts={facts} onQuery={setQuery} onFocus={() => !factsOn && setTimeout(() => setFactsOn(true), 50)} onPick={openMod} />} />
  )
  let main: React.ReactNode
  if (subject && setup) main = <div className="camp-wide"><SetupPage subject={subject} setup={setup} onBack={() => setSetup(null)} onHome={home} onContinue={setTier} /></div>
  else if (withMod && facts && !pin) main = <div className="camp-wide"><PlayWithPage modId={withMod} facts={facts} onBack={home} onStart={start} onOpen={openMod} /></div>
  else if (subject && community) main = <div className="camp-wide"><CommunitySetups subject={subject} onBack={() => setCommunity(false)} onOpenSetup={setSetup} /></div>
  else if (subject) main = (
    <>
      <Stage subject={subject} />
      <SubjectPanel key={subject.key + (pin?.mod ?? '')} subject={subject} pin={pin} onUnpin={() => setPin(null)} onContinue={setTier} onOpenSetup={setSetup} onCommunity={() => setCommunity(true)} />
    </>
  )
  return <div className={`camp${main && (setup || community || (withMod && !pin)) ? ' wide' : ''}`}>{roster}{main}</div>
}

/** Left: every character and theme, the search on top (it filters the list and finds mods to play with). */
function Roster({ subjects, selected, query, search, onSelect }: { subjects: Subject[]; selected: string | null; query: string; search: React.ReactNode; onSelect(key: string): void }) {
  const data = useData()
  const slaanesh = useLook() === 'slaanesh'
  const [importing, setImporting] = useState(false)
  const q = query.trim().toLowerCase()
  const hit = (s: Subject) => !q || s.name.toLowerCase().includes(q) || s.characters.some((c) => c.toLowerCase().includes(q)) || (s.alsoAs ?? []).some((c) => c.toLowerCase().includes(q))
  const groups: [string, Subject[]][] = [
    [slaanesh ? t('Indulge as') : t('Play as'), subjects.filter((s) => s.kind === 'character' && !s.vanilla)],
    [t('Themes'), subjects.filter((s) => s.kind === 'theme')],
    [t("In the game's own campaign"), subjects.filter((s) => s.vanilla).sort((a, b) => a.name.localeCompare(b.name))]
  ]
  return (
    <aside className="roster">
      <div className="roster-head">
        <h2>{slaanesh ? t('Who will you indulge as?') : t('Who will you play?')}</h2>
        {search}
      </div>
      <div className="roster-list">
        {groups.map(([title, list]) => {
          const shown = list.filter(hit)
          return shown.length ? (
            <div key={title}>
              <div className="kicker roster-group">{title}</div>
              {shown.map((s) => (
                <div key={s.key} className={`roster-item${s.key === selected ? ' on' : ''}`} onClick={() => onSelect(s.key)}>
                  <span className="ph"><ModCover mods={s.coverMods.map((id) => data.index.mods.get(id))} placeholder={s.name.slice(0, 1)} /></span>
                  <span className="tx">
                    <b>{s.name}</b>
                    <small>{s.vanilla ? (s.factions ?? []).join(', ') : s.kind === 'theme' ? s.characters.slice(0, 3).join(', ') + (s.characters.length > 3 ? ' …' : '') : tn(s.presets.length, '{n} playset', '{n} playsets')}</small>
                  </span>
                </div>
              ))}
            </div>
          ) : null
        })}
        <div className="roster-foot">
          <a onClick={() => setImporting(true)}>{t('Import a list from another launcher')}</a>
          <OtherApps />
        </div>
      </div>
      {importing && (
        <ImportDialog
          onClose={() => setImporting(false)}
          onCreate={(p) => {
            setImporting(false)
            void window.api.saveProfile(p).then(() => data.openProfile({ profile: p.id }, 'install'))
          }}
        />
      )}
    </aside>
  )
}

/** The big pictures of a subject's mods: full images first (the cover's thumbnail only as a fallback). */
function bigImages(mods: (Mod | undefined)[]): string[] {
  return [...new Set(mods.flatMap((m) => [...(m?.images ?? [])].filter((i) => i.kind !== 'loadorder')
    .sort((a, b) => Number(b.kind === 'cover') - Number(a.kind === 'cover')).flatMap((i) => [i.url, i.thumb]).filter((u): u is string => !!u)))]
}

/** Middle: the character's picture with the name plate. */
function Stage({ subject }: { subject: Subject }) {
  const data = useData()
  const urls = bigImages(subject.coverMods.map((id) => data.index.mods.get(id)))
  const [i, setI] = useState(0)
  // The playset most players voted on speaks for the character (not the best of a few votes).
  const most = [...subject.presets].filter((p) => p.votes && p.votes.up + p.votes.down >= 3).sort((a, b) => (b.votes!.up + b.votes!.down) - (a.votes!.up + a.votes!.down))[0]
  const best = most ? Math.round((100 * most.votes!.up) / (most.votes!.up + most.votes!.down)) : null
  const tested = subject.presets.some((p) => p.launchTest?.result === 'main menu')
  const kicker = subject.vanilla ? (subject.factions ?? []).join(' · ') : subject.kind === 'theme' ? t('Theme') : subject.factions?.join(' · ') ?? ''
  return (
    <main className="stage">
      {i < urls.length && <img key={urls[i]} className="art" src={urls[i]} referrerPolicy="no-referrer" onError={() => setI(i + 1)} />}
      <div className="plate">
        {kicker && <div className="kicker">{kicker}</div>}
        <h1>{subject.name}</h1>
        <div className="line">
          {!subject.vanilla && <span>{tn(subject.presets.length, '{n} playset', '{n} playsets')}</span>}
          {best !== null && <span>{t('{p}% of players: it worked', { p: best })}</span>}
          {tested && <span>{t('Launch-tested')}</span>}
          {subject.alsoAs && <span>{t('Also as {names}', { names: subject.alsoAs.join(', ') })}</span>}
        </div>
      </div>
    </main>
  )
}

/** A shared setup taken as it is: its own list is the template, nothing switched on yet; the choices come after. */
function setupTier(p: Preset): Tier {
  return { id: 'full', name: p.name, preset: p, extras: [], size: p.entries.length, lines: [], proof: '', tested: false, recommended: false }
}

/** Right: the campaign in a few words, the sizes and Begin. */
function SubjectPanel({ subject, pin, onUnpin, onContinue, onOpenSetup, onCommunity }: {
  subject: Subject; pin: Pin | null; onUnpin(): void; onContinue(ti: Tier): void; onOpenSetup(p: Preset): void; onCommunity(): void
}) {
  const data = useData()
  const pinned = pin ? data.index.mods.get(pin.mod) : undefined
  // With a mod to play with: every size includes it (added where it is not part of the list), unless it conflicts.
  const sized = useMemo(() => tiersFor(data.catalog, data.index, subject).map((ti) => {
    if (!pin) return { ti, has: false, conflicts: [] as string[] }
    const key = `mod:${pin.mod}`
    if (resolveProfile(data.catalog, data.index, ti.preset, { extras: ti.extras, removed: [] }).entries.some((e) => e.key === key)) return { ti, has: true, conflicts: [] }
    const extras = [...ti.extras, key]
    const r = resolveProfile(data.catalog, data.index, ti.preset, { extras, removed: [] })
    const mine = new Set([key, ...r.entries.filter((e) => e.origin === 'dependency').map((e) => e.key)])
    const conflicts = [...new Set(r.conflicts.filter((c) => mine.has(c.a) !== mine.has(c.b)).map((c) => r.entries.find((e) => e.key === (mine.has(c.a) ? c.b : c.a))?.name ?? ''))]
    return { ti: { ...ti, extras, size: r.entries.length }, has: false, conflicts }
  }), [data.catalog, data.index, subject, pin])
  const tiers = sized.filter((x) => !x.conflicts.length).map((x) => x.ti)
  const shared = communityOf(subject)
  const favourite = pin ? undefined : favouriteOf(shared)
  // The community favourite stands next to the sizes and is chosen like one; Begin takes it as it was shared.
  const favTier = useMemo<Tier | undefined>(() => (favourite ? { ...setupTier(favourite), id: 'community' } : undefined), [favourite])
  const [chosen, setChosen] = useState<Tier | undefined>(() => (pin ? sized.find((x) => x.has)?.ti : undefined) ?? tiers.find((ti) => ti.recommended) ?? tiers[0])
  const [more, setMore] = useState(false)
  const main = tiers.find((ti) => ti.recommended) ?? tiers[0]
  const guide = main && guideFor(data.catalog.campaignGuides, main.preset)
  const late = lateListOf(subject)
  const desc = main?.preset.description ?? ''
  const first = desc.split(/\n\s*\n/)[0]
  return (
    <aside className="side camp-panel">
      <div className="pad">
        {pinned && (
          <div className="pin-note">
            <span className="ph"><ModCover mods={[pinned]} /></span>
            <span>{t('With {mod}', { mod: pinned.name })}{pin?.fix ? ' ' + t('and the community fix') : ''}</span>
            <a onClick={onUnpin}>{t('Remove')}</a>
          </div>
        )}
        {main?.preset.managedBy?.length ? <div className="managed"><ManagedBy preset={main.preset} /></div> : null}
        <div className="markdown lead"><Markdown>{more ? desc : first}</Markdown></div>
        {desc !== first && <a className="more" onClick={() => setMore(!more)}>{more ? t('Less') : t('More about this campaign')}</a>}
        <div className="facts">
          {guide && guide.dlc?.length > 0 && <><span>{t('DLC')}</span><span>{guide.dlc.map((d) => d.name.replace(/^Total War: WARHAMMER (II|III)? ?- ?/, '')).join(', ')}</span></>}
          {main?.preset.origin === 'vanilla' && <><span>{t('DLC')}</span><span>{dlcLine(main.preset.dlc) || t('Base game')}</span></>}
          {main?.preset.avoid?.length ? <><span>{t('Not with')}</span><span>{main.preset.avoid.map((a) => ('mod' in a.target ? data.index.mods.get(a.target.mod)?.name : '') || '').filter(Boolean).join(', ')}</span></> : null}
        </div>
        {main?.preset.tips?.length ? <Tips tips={main.preset.tips} /> : null}
        <div className="kicker sizes-head">{t('How much do you want?')}</div>
        {sized.map(({ ti, has, conflicts }) => (
          <div key={ti.id} className={`size${chosen?.id === ti.id ? ' on' : ''}${conflicts.length ? ' dim' : ''}`} title={ti.lines.join('\n')} onClick={() => !conflicts.length && setChosen(ti)}>
            <b>{ti.name}{ti.recommended && <span className="rec">{t('Recommended')}</span>}</b>
            <span className="num">{tn(ti.size, '{n} mod', '{n} mods')}</span>
            <span className="d">
              {pinned ? (conflicts.length ? t('Does not work with {names}', { names: conflicts.slice(0, 2).join(', ') }) : has ? t('Includes {mod}', { mod: pinned.name }) : t('Adds {mod}', { mod: pinned.name }))
                : [ti.lines[0], !ti.extras.length && voteLine(ti.preset.votes) ? t('{v} said it worked', { v: voteLine(ti.preset.votes)! }) : ''].filter(Boolean).join(' · ')}
            </span>
          </div>
        ))}
        {favourite && favTier && (
          <div className={`size${chosen?.id === 'community' ? ' on' : ''}`} onClick={() => setChosen(favTier)}>
            <b>{favourite.name}<span className="rec">{t('Community favourite')}</span></b>
            <span className="num">{tn(favourite.entries.length, '{n} mod', '{n} mods')}</span>
            <span className="d">▲ {favourite.votes!.up} · ▼ {favourite.votes!.down} · <a onClick={(e) => { e.stopPropagation(); onOpenSetup(favourite) }}>{t('Look inside')}</a></span>
          </div>
        )}
        {late && <div className="late">{t('Later corruption stages: {name}', { name: late.name })} · <a onClick={() => data.openProfile({ preset: late.id })}>{t('Open')}</a></div>}
      </div>
      <div className="go">
        {chosen && <button className="btn primary big play" onClick={() => onContinue(chosen)}>{t('Begin')}</button>}
        <div className="go-links">
          <a onClick={onCommunity}>{tn(shared.length, '{n} setup from the community', '{n} setups from the community')}</a>
          {main && <a onClick={() => data.openProfile({ preset: main.preset.id })}>{t('Open in the editor')}</a>}
        </div>
      </div>
    </aside>
  )
}

/** "Setups from the community": every list players shared for this subject, best rated first. */
function CommunitySetups({ subject, onBack, onOpenSetup }: { subject: Subject; onBack(): void; onOpenSetup(p: Preset): void }) {
  const shared = communityOf(subject)
  const [sharing, setSharing] = useState(false)
  return (
    <div className="content play">
      <div className="play-crumbs"><a onClick={onBack}>{subject.name}</a> › {t('Setups from the community')}</div>
      <div className="play-head"><h2>{t('Setups from the community')}</h2><button className="btn" onClick={() => setSharing(true)}>{t('Share your setup')}</button></div>
      {shared.length ? (
        <table className="play-comm">
          <tbody>
            {shared.map((p) => (
              <tr key={p.id} onClick={() => onOpenSetup(p)}>
                <td>
                  <b>{p.name}</b>
                  <div className="small muted"><SetupFacts p={p} /></div>
                  <SetupWarnings p={p} />
                </td>
                <td className="votes"><Votes p={p} /><div><a>{t('Look inside')}</a></div></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="muted">{t('No shared setups yet.')}</p>}
      {sharing && <ShareDialog presetIds={subject.presets.map((p) => p.id)} onClose={() => setSharing(false)} />}
    </div>
  )
}

function Votes({ p }: { p: Preset }) {
  const v = p.votes
  if (!v) return <span className="small muted">no votes yet</span>
  const n = v.up + v.down
  return (
    <span className="play-votes">▲ {v.up} worked · ▼ {v.down} didn't<span className="bar"><i style={{ width: `${Math.round((100 * v.up) / n)}%` }} /></span></span>
  )
}

/** "Full campaign + 14 − 2 · 68 mods · played to turn 160 · game 9.0.4 · shared by Velvet · 2026-10-21" */
function SetupFacts({ p }: { p: Preset }) {
  const data = useData()
  const base = data.catalog.presets.find((x) => x.id === p.community?.base)
  const d = setupDiff(p, base)
  return (
    <>
      {base ? `${base.name}${d.added.length ? ` + ${d.added.length}` : ''}${d.dropped.length ? ` − ${d.dropped.length}` : ''} · ` : ''}
      {p.entries.length} mods{p.community?.far ? ` · played to ${p.community.far}` : ''}{p.community?.game ? ` · game ${p.community.game}` : ''}
      {` · shared by ${p.source.author ?? 'anonymous'}`}{p.source.date ? ` · ${p.source.date}` : ''}
      {p.community?.reviewed === false ? ' · not reviewed' : ''}
    </>
  )
}

/** The community favourite's card: who shared it and how far they played, what it changes in its template, the game. */
function FavouriteLines({ p }: { p: Preset }) {
  const data = useData()
  const base = data.catalog.presets.find((x) => x.id === p.community?.base)
  const d = setupDiff(p, base)
  return (
    <>
      <li>Shared by {p.source.author ?? 'anonymous'}{p.community?.far ? ` · played to ${p.community.far}` : ''}</li>
      {base && <li>{base.name}{d.added.length ? ` + ${d.added.length}` : ''}{d.dropped.length ? ` − ${d.dropped.length}` : ''}</li>}
      {p.community?.game && <li>Game {p.community.game}</li>}
      {p.community?.reviewed === false && <li>Not reviewed yet</li>}
    </>
  )
}

/** Played before the last big game update, or more players saying it did not work. */
function SetupWarnings({ p }: { p: Preset }) {
  const data = useData()
  const major = lastMajorUpdate(data.catalog.gameUpdates)
  const old = !!major && !!p.source.date && Date.parse(p.source.date) < major.date
  const bad = !!p.votes && p.votes.down > p.votes.up
  return (
    <>
      {old && <div className="play-warn small">Shared before the last big game update ({major!.title}); it may not start.</div>}
      {bad && <div className="play-warn small">More players say it did not work than that it did.</div>}
    </>
  )
}

function SetupPage({ subject, setup, onBack, onHome, onContinue }: { subject: Subject; setup: Preset; onBack(): void; onHome(): void; onContinue(t: Tier): void }) {
  const data = useData()
  const base = data.catalog.presets.find((x) => x.id === setup.community?.base)
  const d = setupDiff(setup, base)
  const chip = (key: string) => {
    const m = key.startsWith('mod:') ? data.index.mods.get(key.slice(4)) : undefined
    const name = m?.name ?? data.catalog.external.find((e) => `external:${e.id}` === key)?.name ?? key.slice(key.indexOf(':') + 1)
    return <div key={key} className="play-chip" onClick={() => m && data.openMod(m.id)}><div className="ph">{m && <ModCover mods={[m]} />}</div><span>{name}</span></div>
  }
  return (
    <div className="content play">
      <div className="play-crumbs"><a onClick={onHome}>Play</a> › <a onClick={onBack}>{subject.name}</a> › Shared setup</div>
      <div className="play-head"><h2>{setup.name}</h2><Votes p={setup} /></div>
      <p className="small muted"><SetupFacts p={setup} /></p>
      {setup.community?.reviewed === false && <p className="small muted">Not reviewed yet: it has mods the catalog does not know. The votes show how it played for others.</p>}
      <SetupWarnings p={setup} />
      {setup.description && <p className="play-lead">“{setup.description}”</p>}
      <div className="play-diff">
        <div><h4>Added to {base?.name ?? 'the template'} · {d.added.length}</h4><div className="play-chips">{d.added.map(chip)}</div></div>
        <div>
          <h4>Left out · {d.dropped.length}</h4><div className="play-chips">{d.dropped.map(chip)}</div>
          <h4 style={{ marginTop: 14 }}>Own mods (not in the catalog) · {setup.community?.own?.length ?? 0}</h4>
          {setup.community?.own?.length
            ? <p className="small muted">{setup.community.own.join(', ')} – {setup.community.reviewed === false ? 'not checked yet' : 'checked by a maintainer'}; you need these files yourself.</p>
            : <p className="small muted">None – everything comes from the catalog.</p>}
        </div>
      </div>
      <p className="callout small">Load order: as the player had it. The next step shows the remaining choices with pictures; what the player chose is already in the list.</p>
      <div className="play-foot">
        <button className="primary" onClick={() => onContinue(setupTier(setup))}>Use this setup →</button>
        <a className="play-advanced" onClick={() => data.openProfile({ preset: setup.id })}>Advanced: open it in the full editor</a>
      </div>
    </div>
  )
}

function OptionCard({ s, selected, onClick, preselected, hidden, off, multi }: {
  s: Suggestion | null; selected: boolean; onClick(): void; preselected?: boolean; hidden?: Mod
  /** Why it cannot be picked with what is picked; clicking it swaps. */
  off?: string
  /** One of several options that can be picked together: a tick box shows it. */
  multi?: boolean
}) {
  const data = useData()
  if (!s) return null
  return (
    <div className={`play-opt${selected ? ' sel' : ''}${hidden ? ' off' : ''}${off && !selected ? ' clash' : ''}`} onClick={hidden ? undefined : onClick} title={hidden ? `Not visible with ${hidden.name}` : undefined}>
      {multi && !hidden && <div className="tick">{selected ? '✓' : ''}</div>}
      <div className="ph"><ModCover mods={[s.mod]} placeholder={s.mod.name} /></div>
      <div className="body">
        {preselected && <div className="tag">{s.reasons.some((r) => r.startsWith('Recommended for this setup')) ? 'Recommended' : 'Most players'}</div>}
        {s.until && <div className="until">{untilLabel(s.until)}</div>}
        <div className="t">{s.mod.name}</div>
        {s.replaces && <div className="rep">Replaces {s.replaces.join(', ')}</div>}
        {hidden && <div className="rep">Not visible with {hidden.name}: it gives her its own models</div>}
        {off && !selected && !hidden && <div className="rep">{off}</div>}
        <div className="why">{s.reasons.filter((r) => !r.startsWith('Replaces')).join(' · ')}</div>
        <div className="src">{sourceLabel(s.mod)} · <a onClick={(e) => { e.stopPropagation(); data.openMod(s.mod.id) }}>details</a></div>
      </div>
    </div>
  )
}

/** "Good to know": what a mod the setup recommends does in it (a lady you play yourself counting as won over). */
function Tips({ tips }: { tips: NonNullable<Preset['tips']> }) {
  const data = useData()
  return (
    <div className="callout small">
      <b>Good to know</b>
      {tips.map((t, i) => {
        const m = 'mod' in t.target ? data.index.mods.get(t.target.mod) : undefined
        return <p key={i} style={{ margin: '6px 0 0' }}>{t.text}{m ? <> <a onClick={() => data.openMod(m.id)}>details</a></> : null}</p>
      })}
    </div>
  )
}

/** A mod in the list already changes the character's look by stage: that is the first, recommended choice. */
function KeepStagesCard({ stage, selected, onClick, flagged, onFlag, onUnflag }: {
  stage: NonNullable<PickOne['stage']>; selected: boolean; onClick(): void; flagged: Record<string, string>; onFlag(p: CheckPoint): void; onUnflag(rule: string): void
}) {
  const data = useData()
  const plain = lookPoint(stage)
  const point = withFlag(plain, data.catalog.ruleFlags) ?? plain
  const owner = data.index.mods.get(stage.key.slice(4))
  return (
    <div className={`play-keep${selected ? ' sel' : ''}`} onClick={onClick}>
      <div className="ph">{stage.image ? <img src={stage.image} referrerPolicy="no-referrer" /> : <ModCover mods={[owner]} placeholder={stage.by} />}</div>
      <div className="body">
        <div className="tag">Recommended</div>
        <div className="t">{keepStagesLabel(stage)}</div>
        <div className="why">{stage.by} has her own model for {stage.stages ? `each of ${stage.stages} corruption stages` : 'her corruption stages'} and swaps it as she falls. Nothing to install.</div>
        {point.status && <div className="why">{point.status}</div>}
        <div className="src" onClick={(e) => e.stopPropagation()}>{point.source} · <FlagLink rule={point.rule} flagged={flagged} onFlag={() => onFlag(point)} onUnflag={() => onUnflag(point.rule)} /></div>
      </div>
    </div>
  )
}

function NoneCard({ label, why, by, selected, onClick }: { label: string; why?: string; by?: Mod; selected: boolean; onClick(): void }) {
  return (
    <div className={`play-opt none${selected ? ' sel' : ''}`} onClick={onClick}>
      <div className="ph">{by ? <ModCover mods={[by]} /> : <span className="placeholder">{label}</span>}</div>
      <div className="body"><div className="t">{label}</div><div className="why">{why ?? 'Nothing extra to download'}</div></div>
    </div>
  )
}

const NONE = 'none'

function Guide({ subject, tier, pin, onBack, onHome }: { subject: Subject; tier: Tier; pin: Pin | null; onBack(): void; onHome(): void }) {
  const data = useData()
  const pinned = pin ? data.index.mods.get(pin.mod) : undefined
  // The choices are worked out once for the chosen size; picking an option does not reshuffle the questions. The mod
  // the player came for is decided already: no choice offers to replace it.
  const picks = useMemo(() => suggestedFor(data.catalog, data.index, tier.preset, { extras: tier.extras, removed: [] }).picks
    .filter((g) => !pinned || !g.pick.some((s) => s.key === `mod:${pinned.id}` || s.replaces?.includes(pinned.name))), [data.catalog, data.index, tier, pinned])
  const base = useMemo(() => resolveProfile(data.catalog, data.index, tier.preset, { extras: tier.extras, removed: [] }), [data.catalog, data.index, tier])
  const qol = useMemo(() => base.entries.flatMap((e) => {
    const m = e.key.startsWith('mod:') ? data.index.mods.get(e.key.slice(4)) : undefined
    return m?.tags.includes('general') ? [{ key: e.key, mod: m }] : []
  }), [base, data.index])
  const steps = useMemo(() => stepsFor(subject, picks, qol.length > 0, !!subject.vanilla && tier.id === 'essentials'), [subject, picks, qol, tier])
  const [at, setAt] = useNavState('play.step', 0)
  // What is picked per choice: one key, or several where options go together (`PickOne.multi`).
  const [chosen, setChosen] = useState<Record<string, string[]>>({})
  const [dropped, setDropped] = useState<Set<string>>(new Set())
  const step = steps[Math.min(at, steps.length - 1)]
  const sel = (g: PickOne) => chosen[g.pick[0].key] ?? g.preselects ?? (g.preselect ? [g.preselect] : [])
  const choice = (g: PickOne) => sel(g)[0] ?? NONE
  // Picking an option drops the picked ones it does not work with; picking a picked one again (several allowed) drops it.
  const pick = (g: PickOne, key: string) => setChosen((c) => {
    const id = g.pick[0].key
    if (key === NONE) return { ...c, [id]: [] }
    if (!g.multi) return { ...c, [id]: [key] }
    const now = c[id] ?? sel(g)
    if (now.includes(key)) return { ...c, [id]: now.filter((k) => k !== key) }
    return { ...c, [id]: [...now.filter((k) => !g.clash?.[key]?.[k] && !g.clash?.[k]?.[key]), key] }
  })
  // The reason shown on an option that cannot go with the picks: one about the same units or look before "holds it already".
  const offOf = (g: PickOne, key: string) => {
    const why = sel(g).map((k) => g.clash?.[key]?.[k]).filter((x): x is string => !!x)
    return why.find((w) => !w.startsWith('Holds ')) ?? why[0]
  }
  const [flagging, setFlagging] = useState<CheckPoint | null>(null)
  const [flagged, setFlagged] = useState<Record<string, string>>({})
  const unflag = async (rule: string) => {
    const r = await window.api.sendFlag({ rule, withdraw: true })
    data.notify({ kind: r.ok ? 'done' : 'error', text: r.message })
    if (r.ok) setFlagged((f) => { const n = { ...f }; delete n[rule]; return n })
  }

  // An army pack can dress the lord too (Endo's Wood Elves has its own Sisters of Twilight): with it in the list or
  // chosen in another step, picking no look keeps that pack's look, not the game's.
  const othersOf = (g: PickOne) => [...base.entries.map((e) => e.key), ...picks.filter((x) => x !== g).flatMap(sel)]
    .flatMap((k) => (k.startsWith('mod:') ? data.index.mods.get(k.slice(4)) ?? [] : []))
  const giverOf = (g: PickOne) => lookGiver(othersOf(g), lookedAt(g))
  const group = (g: PickOne, keep: string) => g.stage ? (
    <>
      <KeepStagesCard stage={g.stage} selected={choice(g) === NONE} onClick={() => pick(g, NONE)} flagged={flagged} onFlag={setFlagging} onUnflag={(r) => void unflag(r)} />
      <h3 className="play-section">{g.pick.every((s) => s.until) ? 'Or a different start look' : 'Or a different look'}</h3>
      <p className="play-lead">{g.pick.every((s) => s.until) ? 'These only replace' : 'Those marked “until her first stage” only replace'} how she looks before her first corruption stage, and her portrait in that time. From stage 1 {g.stage.campaign ? "the campaign's" : "your list's"} models take over; the Variant Selector can switch back to your start look.{g.pick.every((s) => s.until) ? '' : ' The others change more than that; their pages say what.'}</p>
      <div className="play-opts">
        {g.pick.slice(0, 11).map((s) => <OptionCard key={s.key} s={s} selected={choice(g) === s.key} onClick={() => pick(g, s.key)} />)}
      </div>
    </>
  ) : (
    <>
    {g.multi && <p className="play-lead">Pick as many as you like. What does not work with your picks is greyed out and says why; click it to swap.{lookedAt(g) || /army looks$/.test(g.note) ? " With none picked, the game's look stays." : ''}</p>}
    <div className="play-opts">
      {!g.multi && (() => {
        const by = giverOf(g)
        return <NoneCard label={by ? `Keep the look from ${by.name}` : keep} why={by ? `${by.name} has its own look for ${lookedAt(g)}` : undefined} by={by} selected={choice(g) === NONE} onClick={() => pick(g, NONE)} />
      })()}
      {(() => {
        // An option the army pack already holds is that pack's look (the first card); one made of the game's own models
        // does not show next to it.
        const others = othersOf(g)
        return g.pick.filter((s) => !containedIn(others, s.mod)).slice(0, 11).map((s) => (
          <OptionCard key={s.key} s={s} preselected={(g.preselects ?? [g.preselect]).includes(s.key)} selected={sel(g).includes(s.key)} hidden={hiddenBy(others, s.mod)}
            off={g.multi ? offOf(g, s.key) : undefined} multi={g.multi} onClick={() => pick(g, s.key)} />
        ))
      })()}
    </div>
    </>
  )
  const keepLabel = (st: Step) => (st.subtitle === 'Already in your list' ? "Keep the list's look" : st.title.endsWith("'s look") ? "Keep the game's look" : 'None of these')

  // What the player has picked so far, one line per step (right column).
  const pickedLabel = (st: Step): string => {
    if (st.kind === 'pick') {
      const g = st.groups[0]
      const keys = sel(g)
      if (!keys.length) return g.stage ? t("The campaign's own looks") : keepLabel(st)
      return keys.map((k) => g.pick.find((s) => s.key === k)?.mod.name ?? '').filter(Boolean).join(', ')
    }
    if (st.kind === 'others') { const n = st.groups.filter((g) => sel(g).length).length; return n ? tn(n, '{n} picked', '{n} picked') : t('None') }
    if (st.kind === 'qol') return t('{n} kept', { n: qol.length - dropped.size })
    return ''
  }
  const last = at >= steps.length - 1
  return (
    <div className="camp guide">
      {flagging && <FlagDialog point={flagging} order={[]} onClose={() => setFlagging(null)} onSent={(rule) => { setFlagging(null); setFlagged((f) => ({ ...f, [rule]: new Date().toISOString().slice(0, 10) })) }} />}
      <aside className="roster">
        <div className="roster-head">
          <div className="crumbs"><a onClick={onHome}>{t('Campaigns')}</a> › <a onClick={onBack}>{subject.name}</a> › {tier.name}</div>
          <h2>{t('Your choices')}</h2>
        </div>
        <div className="roster-list">
          {steps.map((s, i) => (
            <div key={s.id} className={`step-item${i === at ? ' on' : i < at ? ' done' : ''}`} onClick={() => setAt(i)}>
              <span className="dot">{i < at ? '✓' : i + 1}</span>
              <span className="tx"><b>{s.title}</b>{s.subtitle && <small>{s.subtitle}</small>}</span>
            </div>
          ))}
          <div className="roster-foot"><a onClick={() => save('choices')}>{t('Open in the editor instead')}</a></div>
        </div>
      </aside>
      <div className="content play guide-main">
        {step.kind === 'review' ? <Review /> : (
          <>
            <div className="crumbs">{t('Step {a} of {b}', { a: at + 1, b: steps.length })}</div>
            <h1 className="question">{step.question}</h1>
            {step.kind === 'pick' && step.groups[0].stage && <p className="play-lead">{step.groups[0].stage.campaign ? t('Her campaign brings its own look for every stage.') : t('Your list brings its own look for every stage.')}</p>}
            {step.kind === 'pick' && group(step.groups[0], keepLabel(step))}
            {step.kind === 'others' && (
              <>
                <p className="play-lead">{t('Optional. Each changes how one character looks.')}</p>
                {step.groups.map((g) => (
                  <div key={g.pick[0].key}>
                    <h3 className="play-section">{g.stage?.character ?? /^(?:They all change|It changes) how (.+) looks$/.exec(g.note)?.[1] ?? g.note}</h3>
                    {group(g, "Keep the game's look")}
                  </div>
                ))}
              </>
            )}
            {step.kind === 'qol' && (
              <>
                <p className="play-lead">{t('They come with the list and change no lewd content. Untick what you don\'t want.')}</p>
                <div className="play-toggles">
                  {qol.map(({ key, mod }) => (
                    <label key={key} className="play-toggle">
                      <input type="checkbox" checked={!dropped.has(key)} onChange={(e) => setDropped((d) => { const n = new Set(d); if (e.target.checked) n.delete(key); else n.add(key); return n })} />
                      {/* The picture and "details" open the mod's page (the tick box and the rest of the card tick it). */}
                      <div className="ph" title="Details" onClick={(e) => { e.preventDefault(); data.openMod(mod.id) }}><ModCover mods={[mod]} /></div>
                      <div>
                        <b>{mod.name}</b><div className="small muted">{mod.summary}</div>
                        <a className="small" onClick={(e) => { e.preventDefault(); e.stopPropagation(); data.openMod(mod.id) }}>{t('details')}</a>
                      </div>
                    </label>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>
      <aside className="side guide-side">
        <div className="pad">
          <div className="kicker">{t('Your playset so far')}</div>
          <h3 className="fd so-far">{subject.name} · {tier.name}</h3>
          <div className="so-far-rows">
            <div><span>{t('Base')}</span><span>{tn(tier.size, '{n} mod', '{n} mods')}</span></div>
            {steps.filter((s) => s.kind !== 'review').map((s) => (
              <div key={s.id} className={steps.indexOf(s) === at ? 'on' : ''}><span>{s.title}</span><span>{pickedLabel(s)}</span></div>
            ))}
          </div>
        </div>
        <div className="go">
          {last
            ? <button className="btn primary big" onClick={() => save('install')}>{t('Save and install')}</button>
            : <button className="btn primary big" onClick={() => setAt(at + 1)}>{t('Next')} →</button>}
          {!last && <div className="next-name">{steps[at + 1]?.title}</div>}
          <div className="go-links">
            <a className={at === 0 ? 'off' : ''} onClick={() => at > 0 && setAt(at - 1)}>← {t('Back')}</a>
            {!last && <a onClick={() => setAt(steps.length - 1)}>{t('Use the recommended for the rest')}</a>}
          </div>
        </div>
      </aside>
    </div>
  )

  function profile(): Profile {
    // A look picked before the army's look that then holds it, or hides it, is not added.
    const effective = Object.fromEntries(picks.map((g) => [g.pick[0].key, sel(g).filter((v) => {
      const m = v.startsWith('mod:') ? data.index.mods.get(v.slice(4)) : undefined
      return !m || !(containedIn(othersOf(g), m) || hiddenBy(othersOf(g), m))
    })]))
    // An add-on of the size that a picked pack holds whole (Endo's Spellsingers in the Combined pack) adds nothing.
    const picked = Object.values(effective).flat().flatMap((k) => (k.startsWith('mod:') ? data.index.mods.get(k.slice(4)) ?? [] : []))
    // So does one that does not work with a pick (Female Auxiliaries next to the Combined pack): the pick wins.
    const clash = new Set(conflictsIn(data.index, [...picked.map((m) => `mod:${m.id}`), ...tier.extras])
      .flatMap((c) => [c.a, c.b]).filter((k) => tier.extras.includes(k) && !picked.some((m) => `mod:${m.id}` === k)))
    const kept = tier.extras.filter((k) => { const m = k.startsWith('mod:') ? data.index.mods.get(k.slice(4)) : undefined; return !clash.has(k) && (!m || !containedIn(picked, m)) })
    const p = guidedProfile({ ...tier, extras: kept }, effective, picks, dropped, profileName(subject.name, tier.name, pinned?.name), data.index)
    const withFlags = Object.keys(flagged).length ? { ...p, flagged } : p
    return pin?.fix ? { ...withFlags, fixes: { [pin.mod]: pin.fix } } : withFlags
  }

  function save(view: 'choices' | 'install') {
    const p = profile()
    // A profile made from a shared setup counts for "N players use it" (once per install; nothing else is sent).
    if (tier.preset.origin === 'community' && data.relayUrl) void window.api.sendUse(tier.preset.id).catch(() => {})
    void window.api.saveProfile(p).then(() => data.openProfile({ profile: p.id }, view))
  }

  function Review() {
    const p = profile()
    const r = resolveProfile(data.catalog, data.index, tier.preset, p)
    const installed = data.scan ? matchInstalled(data.index, data.scan.packs).known : new Map()
    const mods = r.entries.flatMap((e) => (e.key.startsWith('mod:') && data.index.mods.get(e.key.slice(4)) ? [{ e, m: data.index.mods.get(e.key.slice(4))! }] : []))
    const GROUPS: [string, (m: Mod) => boolean][] = [
      ['Story and corruption', (m) => ['campaign', 'progression', 'framework'].includes(m.kind)],
      ['Characters, units and buildings', (m) => ['units', 'submod'].includes(m.kind)],
      ['Looks', (m) => ['reskin', 'assets'].includes(m.kind)],
      ['Fixes and translations', (m) => ['patch', 'translation', 'utility'].includes(m.kind)]
    ]
    const lewd = mods.filter(({ m }) => !m.tags.includes('general'))
    const general = mods.filter(({ m }) => m.tags.includes('general'))
    // Counted as the install step counts them: per Workshop item, and tools like MCT included.
    const sources = r.entries.filter((e) => !installed.has(e.key)).map((e) => installSourceFor(data.catalog, data.index, e))
    const steam = new Set(sources.flatMap((s) => (s.kind === 'steam' ? [s.id] : []))).size
    const ll = sources.filter((s) => s.kind === 'loverslab').length
    const other = sources.filter((s) => s.kind !== 'steam' && s.kind !== 'loverslab').length
    const missing = sources
    const n = (k: number) => `${k} mod${k === 1 ? '' : 's'}`
    const chip = ({ m }: { m: Mod }) => <div key={m.id} className="play-chip" onClick={() => data.openMod(m.id)}><div className="ph"><ModCover mods={[m]} /></div><span>{m.name}</span></div>
    const used = new Set<string>()
    return (
      <>
        <h2>What you get</h2>
        <p className="play-lead">{r.entries.length} mods for {subject.name} – {tier.name}. Nothing is installed until you start it below.</p>
        {(() => {
          // The hints about mods this profile has.
          const keys = new Set(r.entries.map((e) => e.key))
          const tips = (tier.preset.tips ?? []).filter((t) => keys.has(targetKey(t.target)))
          return tips.length ? <Tips tips={tips} /> : null
        })()}
        {picks.filter((g) => g.stage && choice(g) !== NONE).map((g) => {
          const s = g.pick.find((x) => x.key === choice(g))
          return s && (
            <p key={g.pick[0].key} className="callout small">
              <strong>{g.stage!.character}'s look:</strong> {s.mod.name} {s.until?.partly ? 'mostly ' : ''}until her first corruption stage, then {g.stage!.campaign ? "the campaign's" : "your list's"} {g.stage!.stages ?? ''} stage looks.
              To keep your start look longer, switch back with the Variant Selector in the campaign.
            </p>
          )
        })}
        <div className="play-review">
          <div>
            {GROUPS.map(([title, f]) => {
              const ms = lewd.filter(({ m }) => !used.has(m.id) && f(m))
              ms.forEach(({ m }) => used.add(m.id))
              return ms.length ? <div key={title} className="play-group"><h4>{title} · {ms.length}</h4><div className="play-chips">{ms.map(chip)}</div></div> : null
            })}
            {(() => { const rest = lewd.filter(({ m }) => !used.has(m.id)); return rest.length ? <div className="play-group"><h4>More · {rest.length}</h4><div className="play-chips">{rest.map(chip)}</div></div> : null })()}
            {general.length > 0 && <div className="play-group"><h4>Quality of life · {general.length}</h4><div className="play-chips">{general.map(chip)}</div></div>}
            <MadeBy preset={tier.preset} works={worksOf(data, r.entries.map((e) => parseTargetKey(e.key)))} />
          </div>
          <div>
            <div className="play-box">
              <h3>Download</h3>
              <div className="line"><span>Steam Workshop</span><span>{n(steam)} · one click, Steam downloads them</span></div>
              <div className="line"><span>LoversLab</span><span>{n(ll)} · one window, your LoversLab account</span></div>
              {other > 0 && <div className="line"><span>Other sources</span><span>{n(other)} · Discord / Nexus, the app shows the files</span></div>}
              {r.entries.length - missing.length > 0 && <div className="line"><span>Already installed</span><span>{r.entries.length - missing.length}</span></div>}
              <button className="primary wide-button" onClick={() => save('install')}>Save as profile and install</button>
              <p className="small muted">Saved as your profile “{subject.name} – {tier.name}”. The next page installs the missing mods in the list's load order; ▶ Play starts the game.</p>
            </div>
            <p className="callout small">Want to change the load order, add your own mods or browse everything that fits? <a onClick={() => save('choices')}>Open it in the full editor</a> – your choices stay.</p>
          </div>
        </div>
      </>
    )
  }
}
