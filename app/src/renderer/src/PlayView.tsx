import { CompareDialog } from './Compare'
import { useEffect, useMemo, useState } from 'react'
import Markdown from 'react-markdown'
import type { Mod, Preset } from '@catalog/schema'
import { lastMajorUpdate } from '@shared/health'
import { installSourceFor, missingPacks } from '@shared/install'
import { matchInstalled, parseTargetKey, targetKey } from '@shared/match'
import { playWith, subjectFacts } from '@shared/playwith'
import { baseKeys, conflictsIn, onlyPart, resolveProfile, type Profile } from '@shared/profile'
import {
  byMaker, communityOf, favouriteOf, ranOf, guidedProfile, triedAlternative, triedTier, lateListOf, listAuthor, offeredTiers, setupDiff, stepsFor, subjectsOf, suggestedFor, voteLine,
  storyStep, type Step, type Subject, type Tier, profileName } from '@shared/setups'
import { FACTIONS, containedIn, hiddenBy, lookGiver, lookedAt, type PickOne, type Suggestion } from '@shared/suggest'
import { storyFor, withStory } from '@shared/story'
import { useData } from './data'
import { StoryBy } from './ModFiles'
import { ModCover } from './ModCover'
import { DEPTH_ONE, DEPTH_TITLE, Pic, StartPage, SubjectGrid, subjectPictures } from './Start'
import { guideFor } from './ProfilesView'
import { ShareDialog } from './ShareDialog'
import { MadeBy, worksOf } from './Creators'
import { FeaturedSetup, ManagedBy } from './Author'
import { Locked } from './Stats'
import { setupPlayers, statsOn, subjectPlayers, tierPlayers } from '@shared/stats'
import { FlagDialog, FlagLink } from './FlagDialog'
import { keepStagesLabel, untilLabel } from './Suggestions'
import { lookPoint, withFlag, type CheckPoint } from '@shared/check'
import { dlcLine, ModSearch, PlayWithPage, type Pin } from './PlayWith'
import { useNavState } from './nav'
import { SubscribeButton } from './Scene'
import { characterSub, factionSub } from '@shared/feed'
import { useLook } from './look'
import { t, tn, mark } from './i18n'

/** Where a mod comes from, as the player meets it (the order the installer uses: Steam > LoversLab > Discord > Nexus). */
function sourceLabel(m: Mod): string {
  if (m.sources.steam?.length) return t('Steam Workshop · one click')
  if (m.sources.loverslab) return t('LoversLab · account needed')
  if (m.sources.discord) return t('Discord · download by hand')
  if (m.sources.nexus) return t('Nexus Mods · account needed')
  return t('Download by hand')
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
  // The factions or the game's own lords as a grid of their own (from the start page's wall).
  const [group, setGroup] = useNavState<'faction' | 'looks' | null>('play.group', null)
  // Without a choice the start page shows.
  const subject = subjects.find((s) => s.key === subjectKey)
  // The search's words go with the start page: an empty field after coming back shows every tile.
  const home = () => { setTier(null); setSetup(null); setSubjectKey(null); setPin(null); setWithMod(null); setCommunity(false); setGroup(null); setQuery('') }
  const start = (key: string, p?: Pin) => { setPin(p ?? null); setSubjectKey(key); setSetup(null); setWithMod(null); setCommunity(false); setQuery('') }
  const choose = (key: string) => { setSubjectKey(key); setSetup(null); setWithMod(null); setCommunity(false); setPin(null); setQuery('') }
  // A mod that belongs to one setup only (her campaign) goes straight to its sizes; otherwise its page asks.
  const openMod = (id: string) => {
    setQuery('')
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
  if (subject && setup) return <div className="cpage-wide"><SetupPage subject={subject} setup={setup} onBack={() => setSetup(null)} onHome={home} onContinue={setTier} /></div>
  if (withMod && facts && !pin) return <div className="cpage-wide"><PlayWithPage modId={withMod} facts={facts} onBack={home} onStart={start} onOpen={openMod} /></div>
  if (subject && community) return <div className="cpage-wide"><CommunitySetups subject={subject} onBack={() => setCommunity(false)} onOpenSetup={setSetup} /></div>
  if (subject) return <SubjectView key={subject.key + (pin?.mod ?? '')} subject={subject} pin={pin} onHome={home} onUnpin={() => setPin(null)} onContinue={setTier} onOpenSetup={setSetup} onCommunity={() => setCommunity(true)} />
  if (group) return (
    <SubjectGrid title={t(DEPTH_TITLE[group])} onBack={home} onSelect={choose}
      subjects={subjects.filter((s) => s.depth === group).sort((a, b) => group === 'looks' ? a.name.localeCompare(b.name) : 0)} />
  )
  return (
    <StartPage subjects={subjects} query={query} onSelect={choose} onGroup={setGroup}
      search={<ModSearch compact facts={facts} onQuery={setQuery} onFocus={() => !factsOn && setTimeout(() => setFactsOn(true), 50)} onPick={openMod} />} />
  )
}

/** A shared setup taken as it is: its own list is the template, nothing switched on yet; the choices come after. */
function setupTier(p: Preset): Tier {
  return { id: p.official ? 'official' : 'full', name: p.name, preset: p, extras: [], size: p.entries.length, lines: [], proof: '', tested: false, recommended: false }
}

/** The official list of the campaign's author, over the app's sizes (mocks/of1): their picture, their words, gold. */
function OfficialSize({ ti, on, recommended, pin, onPick, onOpen }: { ti: Tier; on: boolean; recommended: boolean; pin?: string; onPick?(): void; onOpen(): void }) {
  const data = useData()
  const p = ti.preset
  const a = data.catalog.authors?.find((x) => x.id === p.managedBy?.[0])
  const name = a?.name ?? p.source.author ?? ''
  const unknown = p.community?.own?.length ?? 0
  const ran = statsOn(data.settings) ? setupPlayers(data.catalog.stats, p.id) : null
  return (
    <div className={`size official${on ? ' on' : ''}${onPick ? '' : ' dim'}`} title={p.description} onClick={onPick}>
      <span className="ring" style={a?.picture ? { backgroundImage: `url("${a.picture}")` } : undefined}>{a?.picture ? null : name.slice(0, 1)}</span>
      <div className="tx">
        <div className="k">✦ {t("Official · {name}'s own list", { name })}{recommended && <span className="rec">{t('Recommended')}</span>}</div>
        <div className="top"><b className="fd">{ti.name}</b><span className="num">{tn(ti.size, '{n} mod', '{n} mods')}</span></div>
        <p>{pin ?? ti.lines[0] ?? ''}</p>
        <p className="proof">
          <a onClick={(e) => { e.stopPropagation(); onOpen() }}>{t("What's in it")} ›</a>
          {unknown > 0 && <span>{tn(unknown, '{n} of them is not in the catalog yet', '{n} of them are not in the catalog yet')}</span>}
          {p.votes && <span>▲ {p.votes.up} · ▼ {p.votes.down}</span>}
          {ran && <span className="ran">✓ {tn(ran.players, '{n} player: 1 h+ without a crash', '{n} players: 1 h+ without a crash')}</span>}
        </p>
      </div>
    </div>
  )
}

/**
 * A character's page: the picture with the name, the sizes and Begin in the middle (no scrolling for the main
 * choice); the campaign in a few words and the setups players shared on the right.
 */
function SubjectView({ subject, pin, onHome, onUnpin, onContinue, onOpenSetup, onCommunity }: {
  subject: Subject; pin: Pin | null; onHome(): void; onUnpin(): void; onContinue(ti: Tier): void; onOpenSetup(p: Preset): void; onCommunity(): void
}) {
  const data = useData()
  const pinned = pin ? data.index.mods.get(pin.mod) : undefined
  // With a mod to play with: every size includes it (added where it is not part of the list), unless it conflicts.
  // The official list of the campaign's author stands first; recommended when they want it, else the app's own size is.
  const sized = useMemo(() => offeredTiers(data.catalog, data.index, subject).map((ti) => {
    if (!pin) return { ti, has: false, conflicts: [] as string[] }
    const key = `mod:${pin.mod}`
    if (resolveProfile(data.catalog, data.index, ti.preset, { extras: ti.extras, removed: [] }).entries.some((e) => e.key === key && !onlyPart(data.index, e.key, e.packs))) return { ti, has: true, conflicts: [] }
    // (The size has files of it already: with its story, asked about first, all of it comes.)
    const extras = baseKeys(ti.preset).includes(key) ? ti.extras : [...ti.extras, key]
    const r = resolveProfile(data.catalog, data.index, ti.preset, { extras, removed: [] })
    const mine = new Set([key, ...r.entries.filter((e) => e.origin === 'dependency').map((e) => e.key)])
    const conflicts = [...new Set(r.conflicts.filter((c) => mine.has(c.a) !== mine.has(c.b)).map((c) => r.entries.find((e) => e.key === (mine.has(c.a) ? c.b : c.a))?.name ?? ''))]
    return { ti: { ...ti, extras, size: r.entries.length }, has: false, conflicts }
  }), [data.catalog, data.index, subject, pin])
  const tiers = sized.filter((x) => !x.conflicts.length).map((x) => x.ti)
  const own = tiers.filter((ti) => ti.id !== 'official') // the app's sizes: what the page says about the campaign comes from them
  const theirs = tiers.find((ti) => ti.id === 'official' && ti.recommended)
  // Tried by players (mocks/ut1–ut2): played or launch-tested as it is, or run an hour without a crash. A size nobody tried is marked and recommended no more:
  // the largest tried size of the app's own takes its place.
  // The game's own lords' lists are looks and add-ons, no campaign to break: they are not marked (the maintainer, 2027-01-01).
  const tried = (ti: Tier) => !!subject.vanilla || triedTier(ti, tierPlayers(data.catalog.stats, subject, ti.id)?.players ?? 0)
  const ownRec = own.find((ti) => ti.recommended)
  const recOwn = ownRec && !tried(ownRec) ? [...own].filter(tried).sort((a, b) => b.size - a.size)[0] ?? ownRec : ownRec
  const isRecommended = (ti: Tier) => (theirs ? ti === theirs : ti === recOwn)
  const shared = communityOf(subject, ranOf(data.catalog))
  const favourite = pin ? undefined : favouriteOf(shared)
  // A list players tried, next to sizes nobody tried yet (none while the community favourite already stands as a size).
  const setupRan = (x: Preset) => setupPlayers(data.catalog.stats, x.id)?.players ?? 0
  const untried = sized.some((x) => x.ti.id !== 'official' && !x.conflicts.length && !tried(x.ti))
  const alt = untried && !favourite ? triedAlternative(shared, setupRan) : undefined
  // The community favourite stands next to the sizes and is chosen like one; Begin takes it as it was shared.
  const favTier = useMemo<Tier | undefined>(() => (favourite ? { ...setupTier(favourite), id: 'community' } : undefined), [favourite])
  const [chosen, setChosen] = useState<Tier | undefined>(() => (pin ? sized.filter((x) => x.has).map((x) => x.ti).sort((a, b) => a.size - b.size)[0] : undefined) ?? tiers.find(isRecommended) ?? own[0] ?? tiers[0])
  const [more, setMore] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [comparing, setComparing] = useState(false)
  const main = own.find((ti) => ti.recommended) ?? own[0] ?? tiers[0]
  const guide = main && guideFor(data.catalog.campaignGuides, main.preset)
  const late = lateListOf(subject)
  const desc = main?.preset.description ?? ''
  const first = desc.split(/\n\s*\n/)[0]
  // The pictures: the character's mods' pictures, never shown larger than they are (Start.tsx).
  const pics = subjectPictures(data, subject)
  const most = [...subject.presets].filter((x) => x.votes && x.votes.up + x.votes.down >= 3).sort((x, y) => (y.votes!.up + y.votes!.down) - (x.votes!.up + x.votes!.down))[0]
  const best = most ? Math.round((100 * most.votes!.up) / (most.votes!.up + most.votes!.down)) : null
  const tested = subject.presets.some((x) => x.launchTest?.result === 'main menu')
  // Players who had its core mod running an hour or more without a crash (anonymous statistics).
  const played = useMemo(() => subjectPlayers(data.catalog.stats, data.catalog, data.index, subject), [data.catalog, data.index, subject])
  const kicker = [t(DEPTH_ONE[subject.depth]), ...(subject.kind === 'theme' ? [] : subject.factions ?? [])].join(' · ')
  // Setups mod authors shared stand first, in a box of their own; the rest by votes below.
  const fromMakers = shared.filter(byMaker).slice(0, 2)
  const topShared = shared.filter((x) => x !== favourite && !byMaker(x)).slice(0, Math.max(2, 5 - 2 * fromMakers.length))
  // ★ Subscribe: a character's page subscribes to the character; a theme to its one faction, else to the first character
  // it plays (a theme's own name matches no mod, so it would never bring news).
  const subjectSub = subject.kind === 'character' ? characterSub(subject.name)
    : subject.factions?.length === 1 ? factionSub(Object.keys(FACTIONS).find((k) => FACTIONS[k] === subject.factions![0]) ?? subject.factions[0])
    : subject.characters?.[0] ? characterSub(subject.characters[0]) : null
  return (
    <div className="cpage">
      <aside className="cpage-pics">
        <div className="crumb"><a onClick={onHome}>← {t('Start')}</a></div>
        <Pic className="portrait" urls={pics} first={pics.chosen} letter={subject.name.slice(0, 1)} />
        {pics.length > 2 && (
          <div className="thumbs">
            {[...new Set(pics.filter((_, i) => i % 2 === 0))].slice(1, 5).map((u) => <Pic key={u} urls={[u]} />)}
          </div>
        )}
        {pics.length > 2 && <div className="muted small">{t('Pictures from the mods in this campaign')}</div>}
      </aside>
      <div className="cpage-main">
        {pinned && (
          <div className="pin-note">
            <span className="ph"><ModCover mods={[pinned]} /></span>
            <span>{t('With {mod}', { mod: pinned.name })}{pin?.fix ? ' ' + t('and the community fix') : ''}</span>
            <a onClick={onUnpin}>{t('Remove')}</a>
          </div>
        )}
        {kicker && <div className="kicker">{kicker}</div>}
        <h1 className="fd">{subject.name} {subjectSub && <SubscribeButton sub={subjectSub} />}</h1>
        <div className="markdown lead"><Markdown>{more ? desc : first}</Markdown></div>
        {desc !== first && <a className="more" onClick={() => setMore(!more)}>{more ? t('Less') : t('More about this campaign')}</a>}
        <div className="line">
          {!subject.vanilla && <span>{tn(subject.presets.length, '{n} playset', '{n} playsets')}</span>}
          {best !== null && <span className="ok-text">{t('{p}% of players: it worked', { p: best })}</span>}
          {tested && <span>{t('Launch-tested')}</span>}
          {played && (statsOn(data.settings)
            ? <span className="ok-text">✓ {t('{n} players: 1 h+ without a crash (game {v})', { n: played.players, v: played.game })}</span>
            : <Locked />)}
          {subject.alsoAs && <span>{t('Also as {names}', { names: subject.alsoAs.join(', ') })}</span>}
          {main?.preset.managedBy?.length ? <span className="managed"><ManagedBy preset={main.preset} /></span> : null}
        </div>
        <div className="kicker sizes-kicker">{t('How much do you want?')}{tiers.length + (favTier ? 1 : 0) + shared.length > 1 && <button className="link cmp-btn" onClick={() => setComparing(true)}>⇄ {t('Compare')}</button>}</div>
        {comparing && <CompareDialog tiers={[...tiers, ...(favTier ? [favTier] : [])]} shared={shared.filter((x) => x !== favourite)} presetIds={subject.presets.map((x) => x.id)} first={chosen} onClose={() => setComparing(false)} />}
        <div className="sizes">
          {sized.filter((x) => x.ti.id === 'official').map(({ ti, has, conflicts }) => (
            <OfficialSize key={ti.preset.id} ti={ti} on={chosen?.preset === ti.preset} recommended={isRecommended(ti)} onPick={conflicts.length ? undefined : () => setChosen(ti)} onOpen={() => onOpenSetup(ti.preset)}
              pin={pinned && (conflicts.length ? t('Not with {names}', { names: conflicts.slice(0, 2).join(', ') }) : has ? t('Includes {mod}', { mod: pinned.name }) : t('Adds {mod}', { mod: pinned.name }))} />
          ))}
          {sized.filter((x) => x.ti.id !== 'official').map(({ ti, has, conflicts }) => (
            <div key={ti.id} className={`size${chosen?.id === ti.id ? ' on' : ''}${conflicts.length ? ' dim' : ''}${tried(ti) ? '' : ' untested'}`} title={ti.lines.join('\n')} onClick={() => !conflicts.length && setChosen(ti)}>
              <div className="top"><b className="fd">{ti.name}</b><span className="num">{tn(ti.size, '{n} mod', '{n} mods')}</span></div>
              {(isRecommended(ti) || listAuthor(data.catalog, ti)) && (
                <div className="marks">
                  {isRecommended(ti) && <span className="rec">{t('Recommended')}</span>}
                  {listAuthor(data.catalog, ti) && <span className="by">✦ {t("{name}'s list", { name: listAuthor(data.catalog, ti)! })}</span>}
                </div>
              )}
              <p>{pinned ? (conflicts.length ? t('Not with {names}', { names: conflicts.slice(0, 2).join(', ') }) : has ? t('Includes {mod}', { mod: pinned.name }) : t('Adds {mod}', { mod: pinned.name })) : ti.lines[0] ?? ''}</p>
              <p className="proof">{tried(ti) ? ti.proof : ti.proof.split(' · ')[0]}{!ti.extras.length && ti.preset.votes ? ` · ▲ ${ti.preset.votes.up} · ▼ ${ti.preset.votes.down}` : ''}</p>
              {!tried(ti) && <span className="untried">{t('Not tried by players yet')}</span>}
              {(() => {
                const n = tierPlayers(data.catalog.stats, subject, ti.id)
                if (!n) return null
                return statsOn(data.settings)
                  ? <span className="ran">✓ {tn(n.players, '{n} player: 1 h+ without a crash', '{n} players: 1 h+ without a crash')}</span>
                  : <span className="locked">🔒 {t('players without a crash')}</span>
              })()}
            </div>
          ))}
          {favourite && favTier && (
            <div className={`size${chosen?.id === 'community' ? ' on' : ''}`} onClick={() => setChosen(favTier)}>
              <div className="top"><b className="fd">{favourite.name}</b><span className="num">{tn(favourite.entries.length, '{n} mod', '{n} mods')}</span></div>
              <div className="rec">{t('Community favourite')}</div>
              <p className="proof"><SetupFacts p={favourite} /> · ▲ {favourite.votes!.up} · ▼ {favourite.votes!.down}</p>
            </div>
          )}
        </div>
        {alt && (
          <div className="tried-alt">
            <span className="k">{t('Tried by players')}</span>
            <span><b>{alt.name}</b> <span className="f">· {tn(alt.entries.length, '{n} mod', '{n} mods')}{alt.votes ? ` · ▲ ${alt.votes.up} · ▼ ${alt.votes.down}` : ''}</span>
              {setupRan(alt) > 0 && statsOn(data.settings) && <> · <span className="ok-text">✓ {tn(setupRan(alt), '{n} player: 1 h+ without a crash', '{n} players: 1 h+ without a crash')}</span></>}</span>
            <button onClick={() => onOpenSetup(alt)}>{t('Look at it')}</button>
          </div>
        )}
        <div className="go">
          {chosen && <button className="btn primary big play" onClick={() => onContinue(chosen)}>{t('Begin: {size}', { size: chosen.name })}</button>}
          <span className="muted">{chosen?.id === 'official' && chosen.preset.asIs ? t('Next: a look at the list, then install.') : t('Next: a few choices with pictures, then install.')}</span>
          {(chosen ?? main) && <a onClick={() => data.openProfile({ preset: (chosen ?? main)!.preset.id })}>{t('Open in the editor')}</a>}
        </div>
      </div>
      <aside className="cpage-side">
        <div className="comm-head">
          <h3 className="fd">{t('From the community')}</h3>
          <a onClick={() => setSharing(true)}>{t('Share yours')}</a>
        </div>
        {fromMakers.map((x) => <FeaturedSetup key={x.id} p={x} onOpen={() => onOpenSetup(x)} />)}
        {topShared.length ? topShared.map((x) => (
          <div key={x.id} className="comm-row" onClick={() => onOpenSetup(x)}>
            <div className="tx">
              <b>{x.name}</b>
              <small>{tn(x.entries.length, '{n} mod', '{n} mods')}{x.uses && statsOn(data.settings) ? ' · ' + tn(x.uses, '{n} player uses it', '{n} players use it') : ''}{x.community?.far ? ' · ' + t('played to {far}', { far: x.community.far }) : ''}{x.launchTest?.result === 'main menu' ? ' · ' + t('launch-tested') : ''}{x.community?.reviewed === false ? ' · ' + t('not reviewed') : ''}</small>
            </div>
            <span className="v">{x.votes ? `▲ ${x.votes.up} · ▼ ${x.votes.down}` : t('new')}</span>
          </div>
        )) : !fromMakers.length && <p className="hint">{t('No shared setups yet.')}</p>}
        {shared.length > topShared.length + fromMakers.length && <a className="all" onClick={onCommunity}>{t('All {n} setups', { n: shared.length })} ›</a>}
        {main?.preset.tips?.length ? <Tips tips={main.preset.tips} /> : null}
        <div className="facts">
          {guide && guide.dlc?.length > 0 && <><span>{t('DLC')}</span><span>{guide.dlc.map((d) => d.name.replace(/^Total War: WARHAMMER (II|III)? ?- ?/, '')).join(', ')}</span></>}
          {main?.preset.origin === 'vanilla' && <><span>{t('DLC')}</span><span>{dlcLine(main.preset.dlc).replace(/^DLC: /, '') || t('Base game')}</span></>}
          {main?.preset.avoid?.length ? <><span>{t('Not with')}</span><span>{main.preset.avoid.map((a) => ('mod' in a.target ? data.index.mods.get(a.target.mod)?.name : '') || '').filter(Boolean).join(', ')}</span></> : null}
          {late && <><span>{t('Late game')}</span><span><a onClick={() => data.openProfile({ preset: late.id })}>{late.name}</a></span></>}
        </div>
      </aside>
      {sharing && <ShareDialog presetIds={subject.presets.map((x) => x.id)} onClose={() => setSharing(false)} />}
    </div>
  )
}

/** "Setups from the community": every list players shared for this subject, what speaks most for it first. */
function CommunitySetups({ subject, onBack, onOpenSetup }: { subject: Subject; onBack(): void; onOpenSetup(p: Preset): void }) {
  const data = useData()
  const shared = communityOf(subject, ranOf(data.catalog))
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
                  <b>{p.name}</b>{byMaker(p) && <span className="feat-mark"> ✦ {t("Shared by a mod's maker")}</span>}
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
  if (!v) return <span className="small muted">{t('No votes yet')}</span>
  const n = v.up + v.down
  return (
    <span className="play-votes">{t("▲ {up} worked · ▼ {down} didn't", { up: v.up, down: v.down })}<span className="bar"><i style={{ width: `${Math.round((100 * v.up) / n)}%` }} /></span></span>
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
      {tn(p.entries.length, '{n} mod', '{n} mods')}{p.community?.far ? ' · ' + t('played to {far}', { far: p.community.far }) : ''}{p.community?.game ? ' · ' + t('game {v}', { v: p.community.game }) : ''}
      {' · ' + t('shared by {name}', { name: p.source.author ?? t('anonymous') })}{p.source.date ? ` · ${p.source.date}` : ''}
      {p.community?.reviewed === false ? ' · ' + t('not reviewed') : ''}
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
      <li>{t('Shared by {name}', { name: p.source.author ?? t('anonymous') })}{p.community?.far ? ' · ' + t('played to {far}', { far: p.community.far }) : ''}</li>
      {base && <li>{base.name}{d.added.length ? ` + ${d.added.length}` : ''}{d.dropped.length ? ` − ${d.dropped.length}` : ''}</li>}
      {p.community?.game && <li>{t('Game {v}', { v: p.community.game })}</li>}
      {p.community?.reviewed === false && <li>{t('Not reviewed yet')}</li>}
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
      {old && <div className="play-warn small">{t('Shared before the last big game update ({update}). It may not start.', { update: major!.title })}</div>}
      {bad && <div className="play-warn small">{t('Most players say it did not work.')}</div>}
    </>
  )
}

function SetupPage({ subject, setup, onBack, onHome, onContinue }: { subject: Subject; setup: Preset; onBack(): void; onHome(): void; onContinue(ti: Tier): void }) {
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
      <div className="play-crumbs"><a onClick={onHome}>{t('Start')}</a> › <a onClick={onBack}>{subject.name}</a> › {setup.official ? t('Official list') : t('Shared setup')}</div>
      <div className="play-head"><h2>{setup.name}</h2><Votes p={setup} /></div>
      <p className="small muted"><SetupFacts p={setup} /></p>
      {setup.community?.reviewed === false && <p className="small muted">{t('Not reviewed yet. It has mods the catalog does not know.')}</p>}
      <SetupWarnings p={setup} />
      {setup.description && <p className="play-lead">“{setup.description}”</p>}
      <div className="play-diff">
        {base
          ? <div><h4>{t('Added to {name}', { name: base.name })} · {d.added.length}</h4><div className="play-chips">{d.added.map(chip)}</div></div>
          : <div><h4>{t('Its mods – a list of its own')} · {d.added.length}</h4><div className="play-chips">{d.added.map(chip)}</div></div>}
        <div>
          {base && <><h4>{t('Left out')} · {d.dropped.length}</h4><div className="play-chips">{d.dropped.map(chip)}</div></>}
          <h4 style={{ marginTop: 14 }}>{t('Own mods, not in the catalog')} · {setup.community?.own?.length ?? 0}</h4>
          {setup.community?.own?.length
            ? <p className="small muted">{setup.community.own.join(', ')}. {setup.community.reviewed === false ? t('Not checked yet. You need these files yourself.') : t('Checked by a maintainer. You need these files yourself.')}</p>
            : <p className="small muted">{t('None. Everything comes from the catalog.')}</p>}
        </div>
      </div>
      <p className="callout small">{t('Load order as the player had it. Their picks are already in; the next step shows the rest.')}</p>
      <div className="play-foot">
        <button className="primary" onClick={() => onContinue(setupTier(setup))}>{t('Use this setup')} →</button>
        <a className="play-advanced" onClick={() => data.openProfile({ preset: setup.id })}>{t('Open in the editor')}</a>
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
    <div className={`play-opt${selected ? ' sel' : ''}${hidden ? ' off' : ''}${off && !selected ? ' clash' : ''}`} onClick={hidden ? undefined : onClick} title={hidden ? t('Not visible with {mod}', { mod: hidden.name }) : undefined}>
      {multi && !hidden && <div className="tick">{selected ? '✓' : ''}</div>}
      <div className="ph"><ModCover mods={[s.mod]} placeholder={s.mod.name} /></div>
      <div className="body">
        {preselected && <div className="tag">{s.recommended ? t('Recommended') : t('Most players')}</div>}
        {s.until && <div className="until">{untilLabel(s.until)}</div>}
        <div className="t">{s.mod.name}</div>
        {s.replaces && <div className="rep">{t('Replaces {names}', { names: s.replaces.join(', ') })}</div>}
        {hidden && <div className="rep">{t('Not visible with {mod}, which has its own models for her', { mod: hidden.name })}</div>}
        {off && !selected && !hidden && <div className="rep">{off}</div>}
        <div className="why">{(s.replaces ? s.reasons.slice(1) : s.reasons).join(' · ')}</div>
        <div className="src">{sourceLabel(s.mod)} · <a onClick={(e) => { e.stopPropagation(); data.openMod(s.mod.id) }}>{t('details')}</a></div>
      </div>
    </div>
  )
}

/** "Good to know": what a mod the setup recommends does in it (a lady you play yourself counting as won over). */
function Tips({ tips }: { tips: NonNullable<Preset['tips']> }) {
  const data = useData()
  return (
    <div className="callout small">
      <b>{t('Good to know')}</b>
      {tips.map((tip, i) => {
        const m = 'mod' in tip.target ? data.index.mods.get(tip.target.mod) : undefined
        return <p key={i} style={{ margin: '6px 0 0' }}>{tip.text}{m ? <> <a onClick={() => data.openMod(m.id)}>{t('details')}</a></> : null}</p>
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
        <div className="tag">{t('Recommended')}</div>
        <div className="t">{keepStagesLabel(stage)}</div>
        <div className="why">{stage.stages
          ? t('{by} gives her a new model at each of {n} corruption stages. Nothing to install.', { by: stage.by, n: stage.stages })
          : t('{by} gives her a new model at each corruption stage. Nothing to install.', { by: stage.by })}</div>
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
      <div className="body"><div className="t">{label}</div><div className="why">{why ?? t('Nothing extra to download')}</div></div>
    </div>
  )
}

const NONE = 'none'
const NOTHING: Record<string, string[]> = {}
const KEPT = new Set<string>()

function Guide({ subject, tier, pin, onBack, onHome }: { subject: Subject; tier: Tier; pin: Pin | null; onBack(): void; onHome(): void }) {
  const data = useData()
  const pinned = pin ? data.index.mods.get(pin.mod) : undefined
  // The choices are worked out once for the chosen size; picking an option does not reshuffle the questions. The mod
  // the player came for is decided already: no choice offers to replace it.
  const told = useMemo(() => storyFor(data.index, tier.preset), [data.index, tier])
  const [storyOn, setStoryOn] = useNavState('play.story', () => !!told && (told.mod === pinned || told.of === pinned))
  const picks = useMemo(() => suggestedFor(data.catalog, data.index, tier.preset, { extras: [...tier.extras, ...(told && storyOn && !told.listed ? [told.pack] : [])], removed: [] }).picks
    .filter((g) => !pinned || !g.pick.some((s) => s.key === `mod:${pinned.id}` || s.replaces?.includes(pinned.name))), [data.catalog, data.index, tier, pinned, told, storyOn])
  const base = useMemo(() => resolveProfile(data.catalog, data.index, tier.preset, { extras: tier.extras, removed: [] }), [data.catalog, data.index, tier])
  const qol = useMemo(() => base.entries.flatMap((e) => {
    const m = e.key.startsWith('mod:') ? data.index.mods.get(e.key.slice(4)) : undefined
    return m?.tags.includes('general') ? [{ key: e.key, mod: m }] : []
  }), [base, data.index])
  // Another character's story the size has only files of (ATB for Miao Ying): with the patch and the campaign, or without. Who came for the patch has it.
  const story = useMemo(() => {
    const s = told
    return s && !s.rest.every((f) => base.entries.find((e) => e.key === s.target)?.packs?.includes(f)) ? s : null
  }, [told, base])
  const steps = useMemo(() => [...(story && story.mod !== pinned && story.of !== pinned ? [storyStep(story)] : []), ...stepsFor(subject, picks, qol.length > 0, !!subject.vanilla && tier.id === 'essentials')], [story, pinned, subject, picks, qol, tier])
  // The official list is played as its author shared it: straight to the review, the choices stay one click away.
  const [at, setAt] = useNavState('play.step', () => (tier.id === 'official' && tier.preset.asIs ? steps.length - 1 : 0))
  // What is picked per choice: one key, or several where options go together (`PickOne.multi`).
  // (Part of the place, so they are still there after a look at another page and back.)
  const [chosen, setChosenNav] = useNavState<Record<string, string[]>>('play.chosen', NOTHING)
  const setChosen = (v: (c: Record<string, string[]>) => Record<string, string[]>) => setChosenNav(v, { replace: true })
  const [dropped, setDroppedNav] = useNavState<Set<string>>('play.dropped', KEPT)
  const setDropped = (v: (d: Set<string>) => Set<string>) => setDroppedNav(v, { replace: true })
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
      <h3 className="play-section">{g.pick.every((s) => s.until) ? t('Or a different start look') : t('Or a different look')}</h3>
      <p className="play-lead">
        {g.pick.every((s) => s.until) ? t('These change her look and portrait until her first corruption stage.') : t('Those marked “until her first stage” change her look and portrait only until then.')}
        {' '}{g.stage.campaign ? t("Then the campaign's models take over. The Variant Selector can switch back.") : t("Then your list's models take over. The Variant Selector can switch back.")}
        {g.pick.every((s) => s.until) ? '' : ' ' + t('The others change more; see their pages.')}
      </p>
      <div className="play-opts">
        {g.pick.slice(0, 11).map((s) => <OptionCard key={s.key} s={s} selected={choice(g) === s.key} onClick={() => pick(g, s.key)} />)}
      </div>
    </>
  ) : (
    <>
    {g.multi && <p className="play-lead">{t('Pick as many as you like. Greyed-out ones clash with a pick; click one to swap.')}{lookedAt(g) || g.army ? ' ' + t("With none picked, the game's look stays.") : ''}</p>}
    <div className="play-opts">
      {!g.multi && (() => {
        const by = giverOf(g)
        return <NoneCard label={by ? t('Keep the look from {mod}', { mod: by.name }) : keep} why={by ? t('{mod} has its own look for {who}', { mod: by.name, who: lookedAt(g) ?? '' }) : undefined} by={by} selected={choice(g) === NONE} onClick={() => pick(g, NONE)} />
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
  const keepLabel = (st: Step) => (st.keep === 'list' ? t("Keep the list's look") : st.keep === 'game' ? t("Keep the game's look") : t('None of these'))

  // What the player has picked so far, one line per step (right column).
  const pickedLabel = (st: Step): string => {
    if (st.kind === 'story') return storyOn ? t('With {mod}', { mod: story!.mod.story!.short }) : t('None')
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
          <div className="crumbs"><a onClick={onHome}>{t('Start')}</a> › <a onClick={onBack}>{subject.name}</a> › {tier.name}</div>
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
            {step.kind === 'story' && story && (
              <div className="play-opts story-opts">
                <div className={`play-opt none${storyOn ? '' : ' sel'}`} onClick={() => setStoryOn(false, { replace: true })}>
                  <div className="ph"><span className="placeholder">{story.plays}</span></div>
                  <div className="body"><div className="tag">{t('Recommended')}</div><div className="t">{t("{name}'s story only", { name: story.plays })}</div><div className="why">{t('Nothing extra to download')}</div></div>
                </div>
                <div className={`play-opt${storyOn ? ' sel' : ''}`} onClick={() => setStoryOn(true, { replace: true })}>
                  <div className="ph"><ModCover mods={[story.of]} placeholder={story.character} /></div>
                  <div className="body">
                    <div className="t">{t('With {mod}', { mod: `${story.of.name} (${story.mod.story!.short})` })}</div>
                    <StoryBy story={story} />
                    <div className="why">{story.mod.story!.text}</div>
                    {story.mod.story!.warn && <div className="why">{story.mod.story!.warn}</div>}
                    <div className="src" onClick={(e) => e.stopPropagation()}><a onClick={() => data.openMod(story.of.id)}>{t('Campaign')} ›</a> · <a onClick={() => data.openMod(story.mod.id)}>{t('Patch')} ›</a></div>
                  </div>
                </div>
              </div>
            )}
            {step.kind === 'others' && (
              <>
                <p className="play-lead">{t('Optional. Each changes how one character looks.')}</p>
                {step.groups.map((g) => (
                  <div key={g.pick[0].key}>
                    <h3 className="play-section">{g.stage?.character ?? g.look ?? g.note}</h3>
                    {group(g, t("Keep the game's look"))}
                  </div>
                ))}
              </>
            )}
            {step.kind === 'qol' && (
              <>
                <p className="play-lead">{t("These come with the list and add no lewd content. Untick what you don't want.")}</p>
                <div className="play-toggles">
                  {qol.map(({ key, mod }) => (
                    <label key={key} className="play-toggle">
                      <input type="checkbox" checked={!dropped.has(key)} onChange={(e) => setDropped((d) => { const n = new Set(d); if (e.target.checked) n.delete(key); else n.add(key); return n })} />
                      {/* The picture and "details" open the mod's page (the tick box and the rest of the card tick it). */}
                      <div className="ph" title={t('Details')} onClick={(e) => { e.preventDefault(); data.openMod(mod.id) }}><ModCover mods={[mod]} /></div>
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
    const p = guidedProfile({ ...tier, extras: kept }, effective, picks, dropped, profileName(subject.name, tier.en ?? tier.name, pinned?.name), data.index)
    const told = story && storyOn ? withStory(p, story, true) : p
    const withFlags = Object.keys(flagged).length ? { ...told, flagged } : told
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
      [mark('Story and corruption'), (m) => ['campaign', 'progression', 'framework'].includes(m.kind)],
      [mark('Characters, units and buildings'), (m) => ['units', 'submod'].includes(m.kind)],
      [mark('Looks'), (m) => ['reskin', 'assets'].includes(m.kind)],
      [mark('Fixes and translations'), (m) => ['patch', 'translation', 'utility'].includes(m.kind)]
    ]
    const lewd = mods.filter(({ m }) => !m.tags.includes('general'))
    const general = mods.filter(({ m }) => m.tags.includes('general'))
    // Counted as the install step counts them: per Workshop item, tools like MCT included, and a mod that is here only in part is not installed.
    const here = new Set(r.entries.filter((e) => installed.has(e.key) && !missingPacks(e.key.startsWith('mod:') ? data.index.mods.get(e.key.slice(4)) : undefined, e.packs ?? e.pack, installed.get(e.key) ?? [], [...(e.exact ?? []), ...(e.picked ?? [])], e.asListed).length).map((e) => e.key))
    const sources = r.entries.filter((e) => !here.has(e.key)).map((e) => installSourceFor(data.catalog, data.index, e))
    const steam = new Set(sources.flatMap((s) => (s.kind === 'steam' ? [s.id] : []))).size
    const ll = sources.filter((s) => s.kind === 'loverslab').length
    const other = sources.filter((s) => s.kind !== 'steam' && s.kind !== 'loverslab').length
    const missing = sources
    const n = (k: number) => `${k} mod${k === 1 ? '' : 's'}`
    const where = (m: Mod) => (here.has(`mod:${m.id}`) ? t('Installed') : m.sources.steam?.length ? 'Steam Workshop' : m.sources.loverslab ? 'LoversLab' : m.sources.nexus ? 'Nexus Mods' : m.sources.discord ? 'Discord' : '')
    const chip = ({ m }: { m: Mod }) => (
      <div key={m.id} className="get-tile" onClick={() => data.openMod(m.id)}>
        <span className="ph"><ModCover mods={[m]} placeholder={m.name.slice(0, 1)} /></span>
        <span className="tx"><b>{m.name}</b><small className={here.has(`mod:${m.id}`) ? 'ok-text' : ''}>{where(m)}</small></span>
      </div>
    )
    const used = new Set<string>()
    const group = (title: string, ms: { m: Mod }[]) => ms.length ? (
      <section key={title} className="get-group"><h3>{title}<span>{ms.length}</span></h3><div className="get-grid">{ms.map(chip)}</div></section>
    ) : null
    return (
      <>
        <h1 className="question">{t('What you get')}</h1>
        <div className="get-stats">
          <div><b>{r.entries.length}</b><span>{t('mods in all')}</span></div>
          <div><b>{steam}</b><span>{t('from the Steam Workshop')}</span></div>
          <div><b>{ll}</b><span>{t('from LoversLab')}</span></div>
          {other > 0 && <div><b>{other}</b><span>{t('from Discord or Nexus')}</span></div>}
          <div><b>{r.entries.length - missing.length}</b><span>{t('already installed')}</span></div>
        </div>
        {(() => {
          // The hints about mods this profile has.
          const keys = new Set(r.entries.map((e) => e.key))
          const tips = (tier.preset.tips ?? []).filter((tp) => keys.has(targetKey(tp.target)))
          return tips.length ? <Tips tips={tips} /> : null
        })()}
        {picks.filter((g) => g.stage && choice(g) !== NONE).map((g) => {
          const sg = g.pick.find((x) => x.key === choice(g))
          return sg && (
            <p key={g.pick[0].key} className="callout small">
              <strong>{t("{name}'s look:", { name: g.stage!.character })}</strong>{' '}
              {t(sg.until?.partly ? '{mod} mostly until her first corruption stage, then {looks}.' : '{mod} until her first corruption stage, then {looks}.',
                { mod: sg.mod.name, looks: g.stage!.campaign ? t("the campaign's stage looks") : t("your list's stage looks") })}
              {' '}{t('The Variant Selector in the campaign can switch back.')}
            </p>
          )
        })}
        {GROUPS.map(([title, f]) => {
          const ms = lewd.filter(({ m }) => !used.has(m.id) && f(m))
          ms.forEach(({ m }) => used.add(m.id))
          return group(t(title), ms)
        })}
        {group(t('More'), lewd.filter(({ m }) => !used.has(m.id)))}
        {group(t('Quality of life'), general)}
        <MadeBy preset={tier.preset} works={worksOf(data, r.entries.map((e) => parseTargetKey(e.key)))} />
      </>
    )
  }
}
