import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Mod, Preset } from '@catalog/schema'
import type { InstalledPack } from '@shared/api'
import { matchInstalled, parseTargetKey, staleFor, staleDataPacks } from '@shared/match'
import { activeProfile, baseKeys, candidates, defaultPacksOf, dependentsOf, EMPTY_ID, everythingOn, isLoose, nameOf, neededButOff, putModsBack, resolveProfile, switched, takeModsOut, wholePlayed, withNeeds, type Candidate, type CandidateGroup, type Profile } from '@shared/profile'
import { checkProfile, conflictPoint, moveAbove, oldPoint, onlyForPoint, requiresPoint, withFlag, type CheckAction, type CheckPoint } from '@shared/check'
import { checkOwnMod, isOwnKey, ownKeyOf, placeOwnMods, type FactsReport, type OrderedEntry } from '@shared/own'
import { apartOf, filesAbove, listedFiles, placeApart } from '@shared/apart'
import { applyMoves, freezeMoves, indexForPlace, movedKeys, moveTarget, placesWithout } from '@shared/moves'
import { KIND_LABEL, useData } from './data'
import { BigArt, ModCover, withParents } from './ModCover'
import { useEscape } from './escape'
import { t as tr, tn } from './i18n'
import { SAVE_ERROR } from './Continue'
import { playNow, PLAY_NOW_EVENT } from './playnow'
import { ConflictList } from './ConflictList'
import { InstallPanel, type UsedFix } from './InstallPanel'
import { GameSettingsBox } from './Hints'
import { CommunityFixNote, RepairDialog } from './Repair'
import { UnitsDialog, type UnitTrouble } from './UnitsDialog'
import { fitInProfile } from '@shared/fit'
import { keyOfPack, RuleDialog, ruleLine, ruleSays } from './ModRules'
import { communityLine } from './Recipes'
import { oldMods, type OldMod } from '@shared/repair'
import { choiceOf, loadedMods as modsForRules, rulesFor, ruleState, type CommunityRule, type ModRule, type MyRule, type RuleTake } from '@shared/modrules'
import { AddOwnMod, CheckLines, INSTALLED_EVENT, installedFiles, keysForInstalled, ownName, OwnRow, type InstalledDetail } from './OwnMods'
import { editionsLeftOut, pickVariants, planLaunch, variantGroups, variantLabels } from '@shared/launch'
import { missingPacks } from '@shared/install'
import { asksForFiles, cleanFiles, fileClash, filesHere, hasFileChoices, leftOutUnpicked, withPick, type FilePick } from '@shared/modfiles'
import { FilesDialog, shortName, SideFiles, SideStory, SideWhole } from './ModFiles'
import { findMods, matchedPack, matchScore } from '@shared/findmod'
import { MadeBy, MakersLine, worksOf } from './Creators'
import { PlaysetChanged } from './Author'
import { lastMajorUpdate, olderThanGame } from '@shared/health'
import { buildReport, errorSignature, type LaunchSnapshot } from '@shared/report'
import { dbStopLine, tableLabel } from '@shared/dbstop'
import { clearDbStop, saveDbStop, useDbStop, saveLastStart } from './dbstopStore'
import { ideaGroups, isPickOne, suggestForProfile, type Suggestion } from '@shared/suggest'
import { AddMods } from './AddMods'
import { DecideChoices, SuggestedMods } from './Suggestions'
import { ShareDialog } from './ShareDialog'
import { ProfileCheck, ProfileIdeas } from './ProfileCheck'
import { FlagDialog, FlagLink } from './FlagDialog'
import { useNavState } from './nav'
import { goneNeeds, goneText, goneWhy, unobtainable } from '@shared/gone'
import { replacementFor, replaceMod } from '@shared/replaced'
import { askWhom, onlyForIssues, playsetCharacters } from '@shared/onlyfor'
import { hasStory, storyFor, withStory, withStoryOf } from '@shared/story'
import { subjectsOf } from '@shared/setups'
import { compareCopies, friendCandidates, friendList, importedMods } from '@shared/friends'
import { keyForImported } from '@shared/importlist'
import { CopyList, keepCopies, useLocalCopies } from './LocalCopies'
import { CoopAfter, CoopDialog, coopCode } from './Coop'
import { steamWords } from '@shared/workshop'
import { FriendNeeds, FriendPlay, HostDialog, useFriendStatus, useHostSync, usePackHashes } from './Friends'

const groupTitle = (g: CandidateGroup): string => ({
  recommended: tr('Recommended by mods in this playset'),
  character: tr('For your character'),
  translation: tr('Translations'),
  other: tr('More lewd mods'),
  general: tr('General mods (gameplay, UI, visuals)')
})[g]

const NO_FACTS: FactsReport = { packs: {}, overlaps: [] }

function OptionCard({ c, on, toggle }: { c: Candidate; on: boolean; toggle(): void }) {
  const data = useData()
  return (
    <article className={`option ${on ? 'on' : ''} ${c.conflicts.length ? 'has-conflict' : ''}`}>
      <div className="thumb" onClick={() => c.mod && data.openMod(c.mod.id)}>
        <ModCover mods={c.mod ? withParents(data.index.mods, c.mod) : []} placeholder={c.mod ? tr(KIND_LABEL[c.mod.kind]) : tr('External')} />
      </div>
      <div className="body">
        <label className="option-head">
          <input type="checkbox" checked={on} onChange={toggle} />
          <strong>{c.name}</strong>
        </label>
        <div className="badges">
          {c.mod && <span className="badge">{tr(KIND_LABEL[c.mod.kind])}</span>}
          {c.superseded && <span className="badge status-superseded">{tr('outdated')}</span>}
          {c.mod?.curation.confidence === 'low' && <span className="badge warn">{tr('unverified')}</span>}
        </div>
        <p className="small">{c.mod?.recommendedFor ?? c.mod?.summary}</p>
        {c.reasons.slice(0, 2).map((r) => <p key={r} className="small muted">{r}</p>)}
        {c.alternativeTo.length > 0 && (
          <p className="small warn-text">{tr('Alternative to {names}. Use only one.', { names: c.alternativeTo.map((k) => nameOf(data.catalog, data.index, k)).join(', ') })}</p>
        )}
        {c.conflicts.length > 0 && (
          <p className="small danger">{tr('Conflicts with: {names}', { names: c.conflicts.map((k) => nameOf(data.catalog, data.index, k)).join(', ') })}</p>
        )}
        {c.addsDependencies.length > 0 && (
          <p className="small muted">{tr('Also adds: {names}', { names: c.addsDependencies.map((k) => nameOf(data.catalog, data.index, k)).join(', ') })}</p>
        )}
        {c.mod && <a className="small" onClick={() => data.openMod(c.mod!.id)}>{tr('Details')}</a>}
      </div>
    </article>
  )
}

/** One hit of a name typed into "Add a mod of your own". */
interface Found { key: string; name: string; packs: string[]; status: string; action?: { label: string; run(): void }; cover: ReactNode; text?: (string | undefined)[]; open?(): void }

const WORKSHOP_SEARCH = (q: string) => `https://steamcommunity.com/workshop/browse/?appid=1142710&searchtext=${encodeURIComponent(q)}`

/** What a typed name finds: in this profile, among the player's installed mods, in the catalog (a few each, all on request). */
function FindResults({ query, groups }: { query: string; groups: { title: string; items: Found[] }[] }) {
  const [all, setAll] = useState(false)
  const total = groups.reduce((n, g) => n + g.items.length, 0)
  const shown = groups.map((g) => ({ ...g, items: all ? g.items : g.items.slice(0, g.title === tr('In the catalog') ? 4 : 3) }))
  const hidden = total - shown.reduce((n, g) => n + g.items.length, 0)
  return (
    <div className="find-results">
      {total === 0 && <p className="small muted find-none">{tr('No mod called “{query}” in this playset, your mods or the catalog.', { query })}</p>}
      {shown.filter((g) => g.items.length).map((g) => (
        <div key={g.title}>
          <div className="find-head small muted">{g.title} ({groups.find((x) => x.title === g.title)!.items.length})</div>
          {g.items.map((f) => (
            <div key={f.key} className="find-row">
              <div className={`find-thumb${f.open ? ' open' : ''}`} title={f.open ? tr('Details') : undefined} onClick={f.open}>{f.cover}</div>
              <div className="find-name">
                <div>{f.open ? <a onClick={f.open}>{f.name}</a> : f.name}</div>
                <div className="small muted">{f.status}</div>
                {matchedPack(query, f) && <div className="small">{tr('Has')} <strong>{matchedPack(query, f)}</strong>{f.packs.length > 1 ? ` (${tr('one of its {n} packs', { n: f.packs.length })})` : ''}</div>}
              </div>
              {f.action ? <button onClick={f.action.run}>{f.action.label}</button> : <span className="small ok-text">{tr('in this playset')}</span>}
            </div>
          ))}
        </div>
      ))}
      <div className="find-foot small">
        {hidden > 0 && <><a onClick={() => setAll(true)}>{tr('Show all {n} matches', { n: total })}</a> · </>}
        {tr('Not there?')} <a onClick={() => window.api.openExternal(WORKSHOP_SEARCH(query))}>{tr('Search the Steam Workshop for “{query}”', { query })} ↗</a> {tr('and paste its link here.')}
      </div>
    </div>
  )
}

/**
 * The profile's name. Typing stays in this field; the profile is saved a moment after the last key, on Enter or when the
 * field loses focus – saving on every key re-drew the whole editor and made typing lag.
 */
function ProfileName({ name, onSave }: { name: string; onSave(name: string): void }) {
  const [text, setText] = useState(name)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const latest = useRef({ text, name, onSave })
  latest.current = { text, name, onSave }
  const commit = () => {
    clearTimeout(timer.current)
    const { text: t, name: n, onSave: save } = latest.current
    if (t.trim() && t !== n) save(t)
    else if (!t.trim()) setText(n)
  }
  useEffect(() => { setText(name) }, [name])
  useEffect(() => () => commit(), [])
  return (
    <input className="profile-name" size={Math.min(64, Math.max(24, text.length + 2))} value={text}
      onChange={(e) => { setText(e.target.value); clearTimeout(timer.current); timer.current = setTimeout(commit, 600) }}
      onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
  )
}

export function ProfileEditor({ profile, preset, cover = [], onChange, onDelete }: {
  profile: Profile; preset: Preset; onChange(p: Profile): void; onDelete(): void
  /** The playset's mods with pictures, for the picture behind its title. */
  cover?: (Mod | undefined)[]
}) {
  const data = useData()
  // Steps: 1 choices, 2 install, 3 load order & play; "credits" is the Made by list. Without a choice the
  // profile opens where there is something to do: install while mods are missing, else load order & play.
  // An imported list also has Check (what the catalog would warn about) and Ideas (what fits it).
  type View = 'choices' | 'install' | 'order' | 'credits' | 'check' | 'ideas'
  // The row picked in the load order: its details stand on the right.
  const [picked, setPicked] = useState<string | null>(null)
  const [chosenView, setView] = useNavState<View | null>('profile.view', () => {
    const m = location.hash.match(/-(choices|options|install|order|credits|check|ideas)$/)
    return m ? (m[1] === 'options' ? 'choices' : (m[1] as View)) : null
  })
  const [browsing, setBrowsing] = useState(false)
  // The player's own mods: folded at first, as the player left them after that.
  const [ownOpen, setOwnOpenNow] = useState(() => localStorage.getItem('ownModsOpen') === '1')
  const setOwnOpen = (v: boolean) => { localStorage.setItem('ownModsOpen', v ? '1' : '0'); setOwnOpenNow(v) }
  const [sharing, setSharing] = useState(false)
  // Play with friends: the host's code dialog, and a friend's check before the game starts.
  const [hostOpen, setHostOpen] = useState(false)
  const [friendPlaying, setFriendPlaying] = useState(false)
  // A co-op test: what to do comes first, its ▶ then starts the game (coopGo).
  const coop = coopCode(profile)
  const [coopOpen, setCoopOpen] = useState<'ready' | 'after' | null>(null)
  const coopGo = useRef(false)
  const coopFetch = useRef(false) // only what is missing is fetched; then the dialog comes back instead of the game
  const locked = !!profile.friend
  // A playset for no character (started empty or from a small collection): the first step adds mods instead of choosing looks.
  const loose = isLoose(preset) && !locked
  const [flagging, setFlagging] = useState<CheckPoint | null>(null)
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState<Set<CandidateGroup>>(new Set())
  const [hideConflicts, setHideConflicts] = useState(true)

  const options = useMemo(() => candidates(data.catalog, data.index, preset, profile), [data.catalog, data.index, preset, profile])
  // What is loaded (mods switched off in the load order left out), and the whole list the load order view shows.
  const active = useMemo(() => activeProfile(profile), [profile])
  const resolved = useMemo(() => resolveProfile(data.catalog, data.index, preset, active), [data.catalog, data.index, preset, active])
  // Catalog mods the profile loads (for the game settings they need).
  const loadedMods = useMemo(() => resolved.entries.flatMap((e) => (e.key.startsWith('mod:') ? [data.index.mods.get(e.key.slice(4))!].filter(Boolean) : [])), [resolved, data.index])
  const resolvedAll = useMemo(() => resolveProfile(data.catalog, data.index, preset, everythingOn(profile)), [data.catalog, data.index, preset, profile])
  const suggestions = useMemo(() => suggestForProfile(data.catalog, data.index, preset, profile, options, { decided: true }), [data.catalog, data.index, preset, profile, options])
  // Choices the player turned down stay away; pick-one choices go to "Decide", single suggestions to "Add more".
  const declined = new Set([...(profile.declined ?? []), ...(profile.takenOut ?? [])])
  const entries = [...suggestions.lewd, ...suggestions.general]
  const picks = entries.filter(isPickOne).filter((p) => !p.pick.some((s) => declined.has(s.key)))
  // A look choice where the list already changes the look by stage has its answer selected: nothing to decide.
  const toDecide = picks.filter((p) => !p.stage)
  const singles = (list: typeof suggestions.lewd) => list.filter((e): e is Suggestion => !isPickOne(e) && !declined.has(e.key))

  // Installed packs by profile key: catalog mods, and the player's own mods (packs the catalog does not know).
  const matched = useMemo(
    () => (data.scan ? matchInstalled(data.index, data.scan.packs) : { known: new Map<string, InstalledPack[]>(), unknown: [] as InstalledPack[] }),
    [data.scan, data.index]
  )
  const ownGroups = useMemo(() => {
    const m = new Map<string, InstalledPack[]>()
    for (const p of matched.unknown) m.set(ownKeyOf(p), [...(m.get(ownKeyOf(p)) ?? []), p])
    return m
  }, [matched])
  const installed = useMemo(() => {
    const m = new Map([...matched.known, ...ownGroups])
    // A picked file can be a mod of its own in the catalog as well: what is on this PC of it is this mod's, too.
    for (const [key, files] of Object.entries(profile.files ?? {})) {
      const mod = key.startsWith('mod:') ? data.index.mods.get(key.slice(4)) : undefined
      const have = m.get(key) ?? []
      const more = filesHere(mod, data.scan?.packs ?? []).filter((p) => files.some((f) => f.toLowerCase() === p.file.toLowerCase()) && !have.some((x) => x.file.toLowerCase() === p.file.toLowerCase()))
      if (more.length) m.set(key, [...have, ...more])
    }
    return m
  }, [matched, ownGroups, profile.files, data.index, data.scan])
  const onPc = (mod: Mod) => filesHere(mod, data.scan?.packs ?? []).map((p) => p.file)
  // Not installed, or installed only in part: the first missing pack decides what to fetch (its Workshop item); every
  // other Workshop item the mod still lacks is fetched in the same go (a mod made of four items needs no four rounds).
  // A mod nobody can get any more (its Workshop item and pages are gone) is not something to install.
  const modAt = (key: string) => { const t = parseTargetKey(key); return 'mod' in t ? data.index.mods.get(t.mod) : undefined }
  const goneMod = (key: string) => {
    const t = parseTargetKey(key)
    const m = 'mod' in t ? data.index.mods.get(t.mod) : undefined
    return m && unobtainable(m) ? m : undefined
  }
  // A friend's playset loads exactly its host's files (by name and Workshop item), whatever the catalog would match them to,
  // so both start the same packs; what is missing is what of those is not on this PC.
  // Copies are compared by their hashes (read once per file, kept by the app).
  const friendHashes = usePackHashes(profile.friend && data.scan ? friendCandidates(profile.friend.list, data.scan.packs) : [])
  const friendChecks = useMemo(
    () => (profile.friend && data.scan ? compareCopies(profile.friend.list, data.scan.packs, data.scan.workshopVersions ?? {}, friendHashes.hashes) : null),
    [profile.friend, data.scan, friendHashes.hashes]
  )
  const friendMissing = useMemo(
    () => (friendChecks ? new Set(importedMods(friendChecks.filter((c) => c.state === 'missing').map((c) => c.entry)).map((m) => keyForImported(data.index, m))) : null),
    [friendChecks, data.index]
  )
  const missingAll = resolved.entries.flatMap((e) => {
    if (goneMod(e.key)) return []
    const t = parseTargetKey(e.key)
    const lack = missingPacks('mod' in t ? data.index.mods.get(t.mod) : undefined, e.packs ?? e.pack, installed.get(e.key) ?? [], [...(e.exact ?? []), ...(e.picked ?? [])], e.asListed)
    const downloads = lack.filter((p) => !(p.from === 'steam' && p.steamId)).map((p) => p.file)
    const first = !installed.has(e.key) ? { ...e, need: downloads }
      : lack.length ? { ...e, pack: lack[0].file, steamId: lack[0].steamId ?? (lack[0].from === 'steam' ? e.steamId : undefined), from: lack[0].from, need: downloads }
      : null
    if (!first) return []
    const items = [...new Set(lack.filter((p) => p.from === 'steam' && p.steamId && p.steamId !== first.steamId).map((p) => p.steamId!))]
    return [first, ...items.map((id) => ({ ...e, pack: lack.find((p) => p.steamId === id)!.file, steamId: id, from: 'steam' as const }))]
  })
  const missingEntries = friendMissing ? missingAll.filter((e) => friendMissing.has(e.key)) : missingAll
  const incomplete = new Set(missingEntries.map((e) => e.key))
  // Community fixes the profile uses (Play with a mod that does not start as published).
  const usedFixes: UsedFix[] = Object.entries(profile.fixes ?? {}).flatMap(([modId, fixId]) => {
    const mod = data.index.mods.get(modId)
    const fix = mod?.fixes?.find((f) => f.id === fixId)
    return mod && fix ? [{ mod, fix, installed: (installed.get(`mod:${modId}`) ?? []).some((p) => p.fix === fixId) }] : []
  })
  // A fresh profile (nothing installed yet) starts with its choices, since they change what gets installed.
  const fresh = incomplete.size === resolved.entries.length
  const goTo = (v: View) => {
    setView(v)
    document.querySelector('.content')?.scrollTo({ top: 0 })
  }
  const installedKeys = useMemo(() => {
    const m = new Map<string, string>()
    for (const [k, packs] of installed) for (const p of packs) m.set(p.file.toLowerCase(), k)
    return m
  }, [installed])

  // What the packs contain (dependencies, shared files), read by the main process and cached there.
  const [facts, setFacts] = useState<FactsReport | null>(null)
  const factKey = useMemo(
    () => [...new Set([...resolved.entries.flatMap((e) => installed.get(e.key) ?? []), ...matched.unknown].map((p) => p.path))].sort().join('\n'),
    [resolved, installed, matched]
  )
  useEffect(() => {
    let live = true
    window.api.packFacts(factKey ? factKey.split('\n') : []).then((f) => live && setFacts(f), () => {})
    return () => { live = false }
  }, [factKey])

  const ownAll = useMemo(
    () => profile.extras.filter(isOwnKey).map((k) => ({ key: k, name: ownName(data, k, installed.get(k) ?? []), paths: (installed.get(k) ?? []).map((p) => p.path) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [profile.extras, installed, data.workshopDetails]
  )
  const ownOn = useMemo(() => ownAll.filter((o) => !profile.off?.includes(o.key)), [ownAll, profile.off])
  const orderOf = (r: typeof resolved, own: typeof ownAll, reference: string[] = []): OrderedEntry[] => placeOwnMods(
    r.entries.map((e) => ({ key: e.key, name: e.name, paths: (installed.get(e.key) ?? []).filter((p) => !e.only || e.packs?.some((f) => f.toLowerCase() === p.file.toLowerCase())).map((p) => p.path) })), own, facts ?? NO_FACTS, profile.pins ?? {}, reference)
  // The order the app recommends (everything on), and the order as the player has it: mods they dragged elsewhere
  // stand where they put them (Profile.moved).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const recommendedAll = useMemo(() => orderOf(resolvedAll, ownAll), [resolvedAll, ownAll, installed, facts, profile.pins])
  const orderAll = useMemo(() => applyMoves(recommendedAll, profile.moved), [recommendedAll, profile.moved])
  const order = useMemo(
    () => applyMoves(orderOf(resolved, ownOn, recommendedAll.map((o) => o.key)), profile.moved, orderAll.map((o) => o.key)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [resolved, ownOn, installed, facts, profile.pins, profile.moved, recommendedAll, orderAll]
  )
  const movedNow = useMemo(() => movedKeys(orderAll.map((o) => o.key), recommendedAll.map((o) => o.key), profile.moved), [orderAll, recommendedAll, profile.moved])
  const byKey = new Map(resolved.entries.map((e) => [e.key, e]))
  // Packs of one mod that stand apart in the list load at their own places (apart.ts); the row stands where the first one does.
  const listed = useMemo(() => listedFiles(preset, profile), [preset, profile.imported])
  const apart = useMemo(
    () => apartOf(order.flatMap((o) => { const e = byKey.get(o.key); return (e?.packs ?? (e?.pack ? [e.pack] : (installed.get(o.key) ?? []).map((p) => p.file))).map((file) => ({ key: o.key, file })) }), listed, profile.moved),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [order, resolved, installed, listed, profile.moved]
  )
  const byKeyAll = new Map(resolvedAll.entries.map((e) => [e.key, e]))

  // An imported list: what the catalog would warn about, in the list's own order.
  // A friend's playset is an imported list too, but it follows its host: nothing to check or add here.
  const imported = !!profile.imported && !locked
  const orderKeys = order.map((o) => o.key)
  const kept = profile.keptPoints ?? []
  const points = useMemo(
    () => (imported ? checkProfile(data.catalog, data.index, preset, active, resolved, orderKeys, (k) => byKey.get(k)?.packs, new Map([...apart].map(([k, l]) => [k, l[l.length - 1].above]))) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [imported, data.catalog, data.index, preset, active, profile.fixes, resolved, apart, orderKeys.join('\n')]
  )
  const openPoints = points.filter((p) => !kept.includes(p.rule) && !profile.flagged?.[p.rule])
  // Ideas: the wider suggestions for a list of the player's own (imported or started empty), its own mods as the template.
  const ideas = imported || loose
  const ideaCount = ideas ? ideaGroups(entries, declined).reduce((n, g) => n + g.ideas.length, 0) : 0
  const view: View = (locked && chosenView && ['choices', 'check', 'ideas'].includes(chosenView) ? null : chosenView) ?? (locked
    ? (missingEntries.length ? 'install' : 'order')
    : imported
    ? (openPoints.length ? 'check' : missingEntries.length ? 'install' : 'order')
    : loose ? 'choices'
    : toDecide.length && fresh ? 'choices' : missingEntries.length ? 'install' : 'order')
  // Rows that go with a change, and the change with the places of mods that stood next to them: those keep their place.
  const leaving = (next: Profile) => {
    const all = orderAll.map((o) => o.key)
    const stays = new Set([...resolveProfile(data.catalog, data.index, preset, everythingOn(next)).entries.map((e) => e.key), ...next.extras])
    return { all, leaves: all.filter((k) => !stays.has(k)) }
  }
  const withoutPlaces = (next: Profile): Profile => {
    const { all, leaves } = leaving(next)
    return { ...next, ...(next.filesOnly ? { filesOnly: next.filesOnly.filter((k) => !leaves.includes(k)) } : {}), ...(next.moved ? { moved: placesWithout(next.moved, all, leaves) } : {}), ...(next.pins ? { pins: placesWithout(next.pins, recommendedAll.map((o) => o.key), leaves) } : {}) }
  }
  const doAction = (a: CheckAction) => {
    if (a.type === 'fix') return data.contribute({ type: 'fix', modId: a.key.replace(/^mod:/, '') })
    if (a.type === 'add') return addExtras([a.key])
    if (a.type === 'move' && a.above && profile.imported) {
      const moved = { ...profile.moved }
      delete moved[a.key] // the list's own order decides again
      const { files, packs } = profile.imported
      return onChange({ ...profile, moved, imported: { ...profile.imported, order: moveAbove(orderKeys, a.key, a.above), ...(files ? { files: filesAbove(files, packs[a.key] ?? [], packs[a.above] ?? []) } : {}) } })
    }
    if (a.type === 'remove') onChange(withoutPlaces(takeModsOut(profile, new Set(baseKeys(preset)), [a.key])))
  }
  const flagSent = (rule: string) => {
    setFlagging(null)
    onChange({ ...profile, flagged: { ...profile.flagged, [rule]: new Date().toISOString().slice(0, 10) } })
  }
  const unflag = async (rule: string) => {
    const r = await window.api.sendFlag({ rule, withdraw: true })
    data.notify({ kind: r.ok ? 'done' : 'error', text: r.message })
    if (!r.ok) return
    const flagged = { ...profile.flagged }
    delete flagged[rule]
    onChange({ ...profile, flagged })
  }
  const flagLink = (p: CheckPoint) => <FlagLink rule={p.rule} flagged={profile.flagged} onFlag={() => setFlagging(p)} onUnflag={() => void unflag(p.rule)} />

  // Last update of a mod. Steam mods: the Workshop date, else (unlisted items have none) the time Steam
  // last wrote the installed pack, which is never earlier than the update. LoversLab dates only count
  // for mods that live on LoversLab alone (moved mods keep an old page). Packs in data: their file date
  // (archives keep the author's date).
  const updatedOf = (o: OrderedEntry): number | undefined => {
    const t = parseTargetKey(o.key)
    const mod = 'mod' in t ? data.index.mods.get(t.mod) : undefined
    const packs = installed.get(o.key) ?? []
    const steamDates = (mod?.sources.steam ?? []).map((s) => s.updated).filter(Boolean).map((d) => Date.parse(d!))
    if (steamDates.length) return Math.max(...steamDates)
    if ('steamId' in t && data.workshopDetails[t.steamId]) return data.workshopDetails[t.steamId].updated * 1000
    const workshop = packs.filter((p) => p.source === 'workshop')
    if (workshop.length) return Math.max(...workshop.map((p) => p.mtime))
    if (mod?.sources.steam?.length) return undefined
    if (mod?.sources.loverslab?.updated) return Date.parse(mod.sources.loverslab.updated)
    return packs.length ? Math.max(...packs.map((p) => p.mtime)) : undefined
  }
  const changesData = (o: OrderedEntry) => o.paths.some((p) => (facts?.packs[p]?.tables.length ?? 0) > 0)
  // Compared with the last major game update (not hotfixes) the player has installed.
  const major = lastMajorUpdate(data.catalog.gameUpdates, data.scan?.gameUpdated)
  // A launch test that reached the main menu with the mod since that update counts like an update (as in the suggestions).
  const checkedOf = (o: OrderedEntry): number | undefined => {
    const t = parseTargetKey(o.key)
    const confirmed = 'mod' in t ? data.index.mods.get(t.mod)?.confirmed : undefined
    const updated = updatedOf(o)
    return confirmed ? Math.max(updated ?? 0, Date.parse(confirmed)) : updated
  }
  const stale = new Set(orderAll.filter((o) => olderThanGame(checkedOf(o), major?.date, changesData(o))).map((o) => o.key))
  const gameDate = major ? `${new Date(major.date).toISOString().slice(0, 10)} (“${major.title}”)` : ''

  // Switch on what was just installed (dropped files, file picker, Workshop link).
  const latest = useRef(profile)
  latest.current = profile
  useEffect(() => {
    const onInstalled = (e: Event) => {
      const p = latest.current
      const detail = (e as CustomEvent<InstalledDetail>).detail
      // (One picked for a mod of the playset is that mod's, not one more to add.)
      const there = new Map(resolveProfile(data.catalog, data.index, preset, p).entries.map((x) => [x.key, x.packs]))
      const picked = new Set(Object.entries(p.files ?? {}).filter(([k]) => there.has(k)).flatMap(([, l]) => l).map((f) => f.toLowerCase()))
      const add = keysForInstalled(data.index, { ...detail, packs: detail.packs?.filter((f) => !picked.has(f.toLowerCase())) }).filter((k) => !p.extras.includes(k))
      const next = add.length ? withStoryOf(data.index, preset, putModsBack(p, new Set(baseKeys(preset)), add), add) : p
      // An optional file of a mod whose files the player picked: they just put it in, so it is picked too.
      const withFiles = installedFiles(data.index, next, detail, (k) => there.get(k))
      if (withFiles !== p) onChange(withFiles)
    }
    window.addEventListener(INSTALLED_EVENT, onInstalled)
    return () => window.removeEventListener(INSTALLED_EVENT, onInstalled)
  }, [data.index, preset, onChange])

  const extras = new Set(profile.extras)
  // A mod that comes in versions asks which one before it is added (ModFiles.tsx).
  const [filesFor, setFilesFor] = useState<Mod | null>(null)
  const askFiles = (key: string): boolean => {
    const mod = modAt(key)
    // (A mod of the list itself, put back after it was taken out, comes with the files the list names.)
    if (!mod || extras.has(key) || baseKeys(preset).includes(key) || resolved.entries.some((e) => e.key === key) || !asksForFiles(mod)) return false
    setFilesFor(mod)
    return true
  }
  // Every way a mod comes in goes through this one: a play-as patch brings the campaign it needs (story.ts).
  const added = (p: Profile, keys: string[]) => withStoryOf(data.index, preset, putModsBack(p, new Set(baseKeys(preset)), keys), keys.filter((k) => !p.extras.includes(k)))
  const toggleExtra = (key: string) => {
    if (extras.has(key)) return onChange(withoutPlaces(takeModsOut(profile, new Set(), [key])))
    if (!askFiles(key)) onChange(added(profile, [key]))
  }
  const addExtra = (key: string) => !extras.has(key) && !askFiles(key) && onChange(added(profile, [key]))
  const addExtras = (keys: string[]) => {
    const add = keys.filter((k) => !extras.has(k))
    if (add.length === 1 && askFiles(add[0])) return
    if (add.length) onChange(added(profile, add))
  }
  const toggleBase = (key: string) =>
    onChange({ ...profile, removed: profile.removed.includes(key) ? profile.removed.filter((k) => k !== key) : [...profile.removed, key], takenOut: profile.takenOut?.filter((k) => k !== key) })

  // Switches in the load order: a template mod switched off goes to `removed`, an added or own mod to `off`; a mod that
  // only comes along as a requirement is switched with the mods that need it. Switching off what others need asks first.
  const loadedKeys = order.map((o) => o.key)
  // Play-as overwrites for another character than this playset plays (Mod.onlyFor: MrDustV's Miao Ying and Pulvis packs).
  const onlyForWrong = new Map(onlyForIssues(data.index, playsetCharacters(data.index, preset, profile, loadedKeys), loadedKeys).map((i) => [i.key, i]))
  const skipOnlyFor = useRef(false)
  // A list of the player's own names whom it plays only when the player says so ("Plays as"); until then its play-as packs ask.
  const asked = locked ? new Map<string, string>() : askWhom(data.index, preset, profile, loadedKeys)
  const playsAsRef = useRef<HTMLSelectElement>(null)
  const characterChoices = useMemo(() => [...new Set(subjectsOf(data.catalog, data.index).filter((x) => x.kind === 'character').flatMap((x) => [x.name, ...(x.alsoAs ?? [])]))].sort((a, b) => a.localeCompare(b)), [data.catalog, data.index])
  const setPlaysAs = (c: string) => {
    // "Not set" takes the character away as well: it was the player's word, not a guess any more.
    const { playAsChosen: _, playAs: __, ...rest } = profile
    onChange(c ? { ...rest, playAs: [c], playAsChosen: true } : rest)
  }
  // What needs a mod, also only through one of its packs (`whenPack`: Lazy's Miao progression and its reskins) – the same rule that would
  // bring the mod straight back.
  const packsOf = defaultPacksOf(data.index, preset.playAs, new Map(resolvedAll.entries.flatMap((e) => (e.packs?.length ? [[e.key, e.packs] as const] : []))))
  // A mod that is only here for some of its files (ATB for Azazel's Realm): all of it or only those is the player's to say, unless the
  // playset plays someone its story is for.
  const partOf = (key: string) => {
    const e = resolved.entries.find((x) => x.key === key)
    if (!e?.needed || e.origin !== 'dependency' || locked) return null
    // As the suggestions see it: who the mods play that only came along (the story itself) is nobody's choice.
    const removed = new Set(profile.removed)
    const character = wholePlayed(data.index, loadedKeys, key, playsetCharacters(data.index, preset, profile, [...baseKeys(preset).filter((k) => !removed.has(k)), ...active.extras]))
    // A list of the player's own plays anyone its campaigns can until they say whom.
    const said = !isLoose(preset) || !!(profile.playAsChosen && profile.playAs?.length)
    const short = (l: string[]) => l.map((k) => { const m = modAt(k); return m ? shortName(m) : nameOf(data.catalog, data.index, k) })
    return character && said && !e.only ? null : { only: !!e.only, wants: !!profile.filesOnly?.includes(key), character: said ? character : undefined, ask: !!character && !said && !e.only, by: short(e.needed.by), whole: short(e.needed.whole) }
  }
  // Another character's story the template has only the files of (ATB in Miao Ying's lists): with its patch, or not at all.
  const story = useMemo(() => (locked ? null : storyFor(data.index, preset, profile)), [locked, data.index, preset, profile.imported, profile.playAs])
  const storyAt = (key: string) => {
    if (!story || (key !== story.target && key !== story.pack) || !loadedKeys.includes(story.target)) return null
    const now = hasStory(story, profile, loadedKeys) ? 'with' as const : loadedKeys.includes(story.pack) ? 'patch' as const : 'without' as const
    // Something else of the list needs the whole campaign: there is nothing to choose.
    return now !== 'with' && story.rest.every((f) => byKey.get(story.target)?.packs?.includes(f)) ? null : now
  }
  const loadOnly = (key: string, only: boolean) => onChange({ ...profile, filesOnly: [...(profile.filesOnly ?? []).filter((k) => k !== key), ...(only ? [key] : [])] })
  const toSide = (key: string) => { setPicked(key); setTimeout(() => document.querySelector<HTMLElement>('.order-side .side-files select')?.focus(), 50) }
  const askPlaysAs = () => { const el = playsAsRef.current; el?.scrollIntoView({ block: 'center' }); el?.focus(); try { el?.showPicker() } catch { /* not every select can open by itself */ } }
  const needersOf = (loaded: string[], key: string) => dependentsOf(data.index, loaded, key, packsOf)
  const isOn = (key: string) => loadedKeys.includes(key)
  const [asking, setAsking] = useState<{ key: string; dependents: string[]; remove?: boolean } | null>(null)
  // "Switch off anyway" keeps a mod off that loaded mods need (Profile.forcedOff): the catalog can be wrong about it.
  const switchKeys = (keys: string[], on: boolean, anyway = false) => {
    setAsking(null)
    const all = on ? withNeeds(data.index, keys, loadedKeys, orderAll.map((o) => o.key).filter((k) => !isOn(k)), profile.forcedOff, packsOf) : keys
    onChange(switched(profile, new Set(baseKeys(preset)), all, on, anyway))
  }
  const switchOne = (key: string) => {
    if (isOn(key)) {
      const dependents = needersOf(loadedKeys, key)
      if (dependents.length) return setAsking({ key, dependents })
      return switchKeys([key], false)
    }
    // A requirement switched off together with what needs it comes back with that mod (not one switched off anyway).
    if (byKeyAll.get(key)?.origin === 'dependency' && !profile.forcedOff?.includes(key)) {
      const all = orderAll.map((o) => o.key)
      const needers = needersOf(all, key).filter((k) => !isOn(k))
      return switchKeys(needers.length ? needers : [key], true)
    }
    switchKeys([key], true)
  }
  // "Add mods": an added mod leaves the playset (what another mod still needs comes back as its requirement); a mod of the
  // collection it started from is switched off, with the mods that need it when the player agrees.
  // Asked first when loaded mods need it: take them out too, or take it out anyway (Profile.forcedOff). The load order's "remove"
  // does the same for every mod, the template's included; "Put back…" above the list brings them back (Profile.takenOut).
  const takeOut = (key: string, how: 'with' | 'anyway' = 'with') => {
    setAsking(null)
    const base = new Set(baseKeys(preset))
    const all = orderAll.map((o) => o.key)
    const gone = how === 'with' ? [key, ...needersOf(loadedKeys, key)] : [key]
    // What a switched-off mod still needs would stay in the list on its account: it stays out all the same.
    const held = how === 'anyway' ? gone : gone.filter((g) => needersOf(all, g).some((k) => !gone.includes(k)))
    const plain = takeModsOut(profile, base, gone)
    const next = held.length ? takeModsOut(plain, base, held, true) : plain
    const { all: before, leaves } = leaving(next)
    if (picked && leaves.includes(picked)) setPicked(before.slice(before.indexOf(picked) + 1).find((k) => !leaves.includes(k)) ?? null)
    onChange(withoutPlaces(next))
  }
  const askTakeOut = (key: string) => {
    const dependents = needersOf(loadedKeys, key)
    if (!dependents.length) return takeOut(key)
    setPicked(key)
    setAsking({ key, dependents, remove: true })
  }
  // What the player took out; one that is in the list again (added anew, or needed by a mod added since) is not out.
  const takenOut = locked ? [] : (profile.takenOut ?? []).filter((k) => !orderAll.some((o) => o.key === k))
  const bringBack = (keys: string[]) => onChange(putModsBack(profile, new Set(baseKeys(preset)), withNeeds(data.index, keys, loadedKeys, [...takenOut, ...orderAll.map((o) => o.key).filter((k) => !isOn(k))], profile.forcedOff, packsOf)))
  // A friend's playset shows what its host loads; the template's other mods are no switches there.
  const offCount = locked ? 0 : orderAll.filter((o) => !isOn(o.key)).length
  // Mods switched off anyway that loaded mods still need, and for each loaded mod what of that it needs.
  const offNeeded = useMemo(() => locked ? new Map<string, string[]>() : neededButOff(data.index, loadedKeys, profile.forcedOff), [data.index, loadedKeys.join('|'), profile.forcedOff, locked])
  const offListed = [...offNeeded.keys()].filter((k) => !takenOut.includes(k))
  const needsOff = new Map<string, string[]>()
  for (const [k, by] of offNeeded) for (const b of by) needsOff.set(b, [...(needsOff.get(b) ?? []), k])
  const names = (keys: string[]) => keys.map((k) => nameOf(data.catalog, data.index, k)).join(', ')
  const flagRequires = (by: string, key: string) => {
    const p = withFlag(requiresPoint(data.catalog, data.index, by, key), data.catalog.ruleFlags)
    return p && flagLink(p)
  }

  // Dragging a row keeps it directly above its new lower neighbour (Profile.moved); "Put back" and "Back to the
  // recommended order" drop those places again. An own mod's earlier pin ("auto") stays its own thing.
  const [dragging, setDragging] = useState<string | null>(null)
  const [dropAt, setDropAt] = useState<{ key: string; after: boolean } | null>(null)
  // Dragging follows the pointer itself (no HTML drag and drop: in a table that starts selecting text instead): the grip
  // captures the pointer, the row under it shows where the mod lands, the list scrolls near its edges.
  const dropRef = useRef<{ key: string; after: boolean } | null>(null)
  const dragMove = (ev: React.PointerEvent<HTMLElement>) => {
    if (!dragging) return
    const row = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest<HTMLElement>('tr[data-key]')
    let box: HTMLElement | null = ev.currentTarget.parentElement
    while (box && !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement
    if (box) {
      const r = box.getBoundingClientRect()
      if (ev.clientY < r.top + 50) box.scrollTop -= 14
      else if (ev.clientY > r.bottom - 50) box.scrollTop += 14
    }
    if (!row?.dataset.key) return
    const r = row.getBoundingClientRect()
    const at = { key: row.dataset.key, after: ev.clientY > r.top + r.height / 2 }
    if (dropRef.current?.key !== at.key || dropRef.current.after !== at.after) { dropRef.current = at; setDropAt(at) }
  }
  const dragEnd = (drop: boolean) => {
    const at = dropRef.current
    if (drop && dragging && at && at.key !== dragging) dropTo(dragging, orderAll.findIndex((x) => x.key === at.key) + (at.after ? 1 : 0))
    dropRef.current = null
    setDragging(null)
    setDropAt(null)
  }
  // After each change every moved mod keeps the place it has on screen (freezeMoves), and a mod that now stands where the
  // app would put it anyway is no move to remember.
  const settleMoves = (list: string[], keys: string[]) => {
    const moved = freezeMoves(list, keys)
    const still = movedKeys(applyMoves(recommendedAll, moved).map((o) => o.key), recommendedAll.map((o) => o.key), moved)
    return Object.fromEntries(Object.entries(moved).filter(([k]) => still.includes(k)))
  }
  const dropTo = (key: string, to: number) => {
    const keys = orderAll.map((o) => o.key)
    const target = moveTarget(keys, key, to)
    const list = keys.filter((k) => k !== key)
    list.splice(target === null ? list.length : list.indexOf(target), 0, key)
    onChange({ ...profile, moved: settleMoves(list, [...new Set([...movedNow, key])]) })
  }
  // A click on a mod's number makes it a field: the typed place counts like a drag, and the list goes along with the mod.
  const [placing, setPlacing] = useState<string | null>(null)
  const goAlong = useRef<string | null>(null)
  const placeAt = (key: string, typed: string | null) => {
    setPlacing(null)
    goAlong.current = key
    const to = typed?.trim() ? indexForPlace(orderAll.map((o) => o.key), loadedKeys, key, Number(typed)) : null
    if (to !== null) dropTo(key, to)
  }
  useEffect(() => {
    const key = goAlong.current
    if (!key || placing) return
    goAlong.current = null
    const row = document.querySelector<HTMLElement>(`.order-layout tr[data-key="${CSS.escape(key)}"]`)
    const box = row?.getBoundingClientRect()
    if (box && (box.top < 90 || box.bottom > window.innerHeight - 110)) row!.scrollIntoView({ block: 'center' })
    row?.querySelector<HTMLElement>('.place')?.focus({ preventScroll: true })
  }, [placing, orderAll])
  const putBack = (key: string) => {
    const others = movedNow.filter((k) => k !== key)
    // Its place in the recommended order, everyone else where they stand now.
    const list = applyMoves(recommendedAll, freezeMoves(orderAll.map((o) => o.key).filter((k) => k !== key), others)).map((o) => o.key)
    onChange({ ...profile, moved: settleMoves(list, others) })
  }
  const recommendedPlace = (key: string) => {
    const i = recommendedAll.findIndex((o) => o.key === key)
    return i < 0 ? null : { n: i + 1, above: recommendedAll[i - 1]?.name }
  }
  // "Share this order…": the place of a moved catalog mod as a load-order rule against the neighbour it passed.
  const shareMove = (key: string) => {
    const o = orderAll.find((x) => x.key === key)
    if (!o) return
    if (o.own) return share(o)
    const a = orderAll.findIndex((x) => x.key === key)
    const rec = recommendedPlace(key)
    const up = !!rec && a + 1 < rec.n
    const neighbour = (up ? orderAll.slice(a + 1) : [...orderAll.slice(0, a)].reverse()).find((x) => x.key.startsWith('mod:'))
    data.contribute({
      type: 'rule',
      modId: key.replace(/^mod:/, ''),
      applyLocally: false,
      prefill: {
        ruleKind: up ? 'loadAbove' : 'loadBelow',
        other: neighbour?.key ?? '',
        note: rec ? `In my load order (playset based on ${preset.name}) it stands at ${a + 1} instead of ${rec.n}.` : ''
      }
    })
  }
  const unpin = (key: string) => {
    const pins = { ...profile.pins }
    delete pins[key]
    onChange({ ...profile, pins })
  }
  const share = (o: OrderedEntry) => {
    const check = checkOwnMod(order, o.key, facts ?? NO_FACTS, installedKeys)
    const i = order.findIndex((e) => e.key === o.key)
    const neighbours = [order[i - 1] && `loads below ${order[i - 1].name}`, order[i + 1] && `loads above ${order[i + 1].name}`].filter(Boolean)
    const steamId = o.key.startsWith('steamId:') ? o.key.slice(8) : ''
    data.contribute({
      type: 'new-mod',
      prefill: {
        name: o.name,
        links: steamId ? `https://steamcommunity.com/sharedfiles/filedetails/?id=${steamId}` : '',
        requirements: [
          `Pack: ${(installed.get(o.key) ?? []).map((p) => p.file).join(', ')}`,
          `In my load order it ${neighbours.join(' and ')}.`,
          ...check.overlaps.slice(0, 5).map((v) => (v.wins ? `Overrides ${v.count} files of ${v.name}.` : `${v.name} overrides ${v.count} of its files.`)),
          ...check.missing.map((m) => `Needs ${m}.`)
        ].join('\n')
      }
    })
  }

  // What a typed name can find: the mods of this profile (on or switched off), the player's installed mods that are not
  // in it, and the catalog.
  const coverOf = (k: string) => {
    const t = parseTargetKey(k)
    const mod = 'mod' in t ? data.index.mods.get(t.mod) : undefined
    if (mod) return <ModCover mods={withParents(data.index.mods, mod)} placeholder={loose ? mod.name.slice(0, 1) : ''} />
    return 'steamId' in t ? <img src={`wh3lmm://workshop/${t.steamId}`} alt="" onError={(e) => (e.currentTarget.style.display = 'none')} /> : null
  }
  const findable = () => {
    const packsOf = (k: string) => [...new Set([...(installed.get(k) ?? []).map((p) => p.file), ...(byKeyAll.get(k)?.packs ?? [])])]
    const openOf = (k: string): (() => void) | undefined => {
      const t = parseTargetKey(k)
      if ('mod' in t && data.index.mods.has(t.mod)) return () => data.openMod(t.mod)
      if ('steamId' in t) return () => window.api.openExternal(`https://steamcommunity.com/sharedfiles/filedetails/?id=${t.steamId}`)
      return undefined
    }
    const ORIGIN = { base: tr('from the template'), extra: tr('switched on'), dependency: tr('needed by another mod') }
    const inList: Found[] = orderAll.map((o) => {
      const on = isOn(o.key)
      const origin = isOwnKey(o.key) ? tr('your mod') : ORIGIN[byKeyAll.get(o.key)?.origin ?? 'extra']
      return {
        key: o.key, name: o.name, packs: packsOf(o.key), cover: coverOf(o.key), open: openOf(o.key),
        status: on ? origin : `${origin} · ${tr('switched off')}`,
        action: on ? undefined : { label: tr('Switch on'), run: () => switchOne(o.key) }
      }
    })
    const inProfile = new Set(orderAll.map((o) => o.key))
    const own: Found[] = [...ownGroups.keys()].filter((k) => !inProfile.has(k)).map((k) => ({
      key: k, name: ownName(data, k, installed.get(k) ?? []), packs: packsOf(k), cover: coverOf(k), open: openOf(k),
      status: `${tr('your mod')} · ${(installed.get(k) ?? []).map((p) => p.file).join(', ')}`,
      action: { label: tr('Switch on'), run: () => toggleExtra(k) }
    }))
    const cat: Found[] = options.filter((c) => !extras.has(c.key) && !inProfile.has(c.key)).map((c) => ({
      key: c.key, name: c.name, packs: (c.mod?.packs ?? []).map((p) => p.file), cover: coverOf(c.key), open: openOf(c.key), text: [c.mod?.summary],
      status: [c.mod ? tr(KIND_LABEL[c.mod.kind]) : '', c.conflicts.length ? tr('conflicts with {names}', { names: c.conflicts.map((k) => nameOf(data.catalog, data.index, k)).join(', ') }) : '',
        c.addsDependencies.length ? tr('also adds {names}', { names: c.addsDependencies.map((k) => nameOf(data.catalog, data.index, k)).join(', ') }) : ''].filter(Boolean).join(' · '),
      action: { label: tr('Add'), run: () => addExtras([c.key]) }
    }))
    return { inList, own, cat }
  }
  // A name typed into "Add a mod of your own".
  const findIn = (text: string) => {
    const { inList, own, cat } = findable()
    return (
      <FindResults key={text} query={text} groups={[
        { title: tr('In this playset'), items: findMods(text, inList) },
        { title: tr('Your installed mods'), items: findMods(text, own) },
        { title: tr('In the catalog'), items: findMods(text, cat) }
      ]} />
    )
  }

  const q = query.trim().toLowerCase()
  // The search at the top of the profile: a mod by its name or one of its pack files, in the step that is open.
  const hit = (key: string, name: string) => !q || matchScore(q, {
    key, name, packs: [...(installed.get(key) ?? []).map((p) => p.file), ...(byKeyAll.get(key)?.packs ?? [])]
  }) > 0
  const visible = options.filter(
    (c) =>
      (!hideConflicts || !c.conflicts.length || extras.has(c.key)) &&
      (!q || [c.name, c.mod?.summary, ...c.reasons].some((s) => s?.toLowerCase().includes(q)))
  )
  // Switched-on extras stay visible in their group even though they are now part of the profile.
  const onCards = profile.extras
    .filter((k) => !isOwnKey(k) && !options.some((c) => c.key === k))
    .map((k): Candidate => {
      const t = parseTargetKey(k)
      const mod = 'mod' in t ? data.index.mods.get(t.mod) : undefined
      const superseded = ['superseded', 'abandoned'].includes(mod?.status ?? '')
      return { key: k, mod, name: nameOf(data.catalog, data.index, k), group: 'recommended', reasons: [tr('Switched on')], conflicts: [], alternativeTo: [], addsDependencies: [], needsWhole: [], superseded }
    })
  const ownKeys = [...new Set([...ownGroups.keys(), ...profile.extras.filter(isOwnKey)])]
    .map((k) => ({ k, name: ownName(data, k, installed.get(k) ?? []) }))
    .filter((o) => hit(o.k, o.name))
    .sort((a, b) => Number(extras.has(b.k)) - Number(extras.has(a.k)) || a.name.localeCompare(b.name))
  const findCount = view === 'order' ? tr('{found} of {n} mods', { found: orderAll.filter((o) => hit(o.key, o.name)).length, n: orderAll.length })
    : view === 'install' ? tr('{found} of {n} to install', { found: missingEntries.filter((e) => hit(e.key, e.name)).length, n: missingEntries.length })
    : tr('{found} in this playset · {n} more in the catalog', { found: onCards.filter((c) => hit(c.key, c.name)).length + ownKeys.length, n: visible.length })
  const groups: CandidateGroup[] = ['recommended', 'character', 'translation', 'other', 'general']
  const baseCount = resolved.entries.filter((e) => e.origin === 'base').length
  const groupsOf = (key: string) => {
    const t = parseTargetKey(key)
    return variantGroups('mod' in t ? data.index.mods.get(t.mod) : undefined)
  }
  // A mod that only comes along because others need it does not bring a whole edition of itself (an all-in-one conversion).
  const leftOut = (key: string) => [
    ...(byKeyAll.get(key)?.origin === 'dependency' ? editionsLeftOut(modAt(key), profile.variants?.[key]) : []),
    ...leftOutUnpicked(modAt(key), (installed.get(key) ?? []).map((p) => p.file))
  ]
  const launch = useMemo(
    () => friendChecks ? {
      packs: friendChecks.flatMap((c) => (c.have ? [c.have] : [])),
      missing: friendChecks.filter((c) => !c.have).map((c) => c.entry.pack),
      text: ''
    } : planLaunch(
      order.filter((o) => !goneMod(o.key)).map((o) => ({ key: o.key, name: o.name, pack: byKey.get(o.key)?.pack, packs: byKey.get(o.key)?.packs, exact: byKey.get(o.key)?.exact, groups: groupsOf(o.key), chosen: profile.variants?.[o.key], leaveOut: leftOut(o.key), picked: byKey.get(o.key)?.picked, mod: modAt(o.key) })),
      (k) => installed.get(k) ?? [], listed, profile.moved
    ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [order, installed, profile.variants, friendChecks, listed, profile.moved]
  )
  // Play with friends: the packs this playset starts with, as friends get them (in load order, with their versions).
  const keyOfPath = useMemo(() => new Map([...installed].flatMap(([k, ps]) => ps.map((p) => [p.path, k] as const))), [installed])
  // Rules for mods that do not go together as they are (shared/modrules.ts): the catalog's and the player's own, where their mods are loaded here.
  // A friend's playset has its host's, and nothing to choose: both need the same files in the game.
  const [myRules, setMyRules] = useState<MyRule[]>([])
  useEffect(() => void window.api.myRules().then((l) => setMyRules(l.filter((r) => r.use))).catch(() => {}), [])
  const [ruleShown, setRuleShown] = useState<ModRule | null>(null)
  const rules = useMemo(() => {
    const loaded = modsForRules(launch.packs, (p) => [keyOfPack(data, p as InstalledPack), ...[...installed].flatMap(([k, l]) => (l.some((x) => x.path === (p as InstalledPack).path) ? [k] : []))])
    if (profile.friend) return (profile.friend.rules ?? []).map((rule) => ({ rule, state: 'on' as const }))
    const all: (CommunityRule & { mine?: boolean })[] = [...myRules.map((r) => ({ ...r, mine: true })), ...(data.catalog.rules ?? []).filter((r) => !myRules.some((m) => m.shared && (m.shared === r.id || r.replaced?.includes(m.shared))))]
    return rulesFor(all, loaded).map((rule) => ({ rule: rule as ModRule & { mine?: boolean }, state: ruleState(rule, choiceOf(rule, profile.ruleChoice), !!rule.mine) }))
  }, [launch, installed, data.index, myRules, data.catalog.rules, profile.friend, profile.ruleChoice])
  const rulesOn = rules.filter((r) => r.state === 'on').map((r) => r.rule)
  const startRules = profile.friend ? rulesOn : rulesOn.map((r) => r.id)
  const chooseRule = (id: string, on: boolean) => onChange({ ...profile, ruleChoice: { ...profile.ruleChoice, [id]: on } })
  /** The rules that take something out of this mod's packs. */
  const takenHere = (key: string, x: RuleTake) => launch.packs.some((p) => p.file.toLowerCase() === x.pack.toLowerCase() && !!installed.get(key)?.some((q) => q.path === p.path))
  const rulesAt = (key: string) => rules.filter((r) => r.rule.take.some((x) => takenHere(key, x)))
  // With each pack's hash, read once per file (the list waits for them, so friends compare whole files).
  const hostHashes = usePackHashes(profile.hosting || hostOpen ? launch.packs : [])
  const hostList = useMemo(
    () => (profile.hosting || hostOpen ? friendList(launch.packs, (p) => keyOfPath.get(p.path), data.scan?.workshopVersions ?? {}, hostHashes.hashes) : []),
    [profile.hosting, hostOpen, launch, keyOfPath, data.scan, hostHashes.hashes]
  )
  // What ▶ Play warns about: mods without any installed pack and mods that miss a required one.
  const notReady = [...new Set([...missingEntries.map((e) => e.name), ...launch.missing, ...usedFixes.filter((u) => !u.installed).map((u) => tr('{name} (community fix)', { name: u.mod.name }))])]
  // Installed pick-one variants of one entry (two or more of a group), for the version choice in the load order.
  const variantChoices = (key: string) => {
    const all = installed.get(key) ?? []
    const out = new Set(leftOut(key).map((f) => f.toLowerCase()))
    const loaded = new Set(pickVariants(all.filter((p) => !out.has(p.file.toLowerCase())), groupsOf(key), profile.variants?.[key]).map((p) => p.file))
    const mod = modAt(key)
    return [...groupsOf(key)].flatMap(([group, files]) => {
      // A mod with optional files has its choice in the side column, those that are not installed included.
      if (hasFileChoices(mod)) return []
      const present = files.filter((f) => all.some((p) => p.file.toLowerCase() === f.toLowerCase()))
      // An edition of a mod that only comes along is the player's to switch on; nothing of it loads until then.
      const edition = byKeyAll.get(key)?.origin === 'dependency' && files.every((f) => mod?.packs.some((p) => p.file === f && p.optional))
      if (edition ? !present.length : present.length < 2) return []
      const { caption, label } = variantLabels(mod, files)
      const options = present.map((f) => ({ file: f, label: label(f) }))
      if (edition) return [{ group, caption: tr('Whole edition'), options: [{ file: '', label: tr('none') }, ...options], loaded: present.find((f) => loaded.has(f)) ?? '' }]
      return [{ group, caption, options, loaded: present.find((f) => loaded.has(f)) ?? present[0] }]
    })
  }
  // The files of a mod as they are now: the player's pick, else what of it loads.
  const loadedFiles = (key: string) => launch.packs.filter((p) => installed.get(key)?.some((x) => x.path === p.path)).map((p) => p.file)
  const pickOf = (key: string, mod: Mod): FilePick => {
    const now = [...loadedFiles(key), ...(byKeyAll.get(key)?.packs ?? [])]
    const is = (f: string) => now.some((x) => x.toLowerCase() === f.toLowerCase())
    const mine = byKeyAll.get(key)?.picked ? profile.files?.[key] : undefined
    const variants: Record<string, string> = {}
    for (const p of mod.packs) {
      if (!p.exclusiveGroup || variants[p.exclusiveGroup] || !mod.packs.some((x) => x.exclusiveGroup === p.exclusiveGroup && !x.optional)) continue
      const all = mod.packs.filter((x) => x.exclusiveGroup === p.exclusiveGroup)
      variants[p.exclusiveGroup] = mine && profile.variants?.[key]?.[p.exclusiveGroup] || (all.find((x) => is(x.file)) ?? all.find((x) => !x.optional)!).file
    }
    const exact = byKeyAll.get(key)?.exact?.filter((f) => mod.packs.some((p) => p.optional && p.file.toLowerCase() === f.toLowerCase())) ?? []
    if (exact.length && mine) return { files: [...cleanFiles(mod, mine, variants, exact).filter((f) => !exact.includes(f)), ...exact], variants }
    return { files: mine ?? mod.packs.filter((p) => p.optional && is(p.file)).map((p) => p.file), variants }
  }
  // Files nobody picked that load because they are installed, and break a mod of the playset.
  const strayFiles = locked ? [] : resolved.entries.flatMap((e) => {
    const mod = modAt(e.key)
    if (!mod || e.packs || profile.files?.[e.key] || !hasFileChoices(mod)) return []
    return loadedFiles(e.key).flatMap((f) => {
      const c = mod.packs.some((p) => p.optional && p.file.toLowerCase() === f.toLowerCase()) ? fileClash(data.index, mod, f, loadedKeys) : null
      return c ? [{ key: e.key, name: e.name, file: mod.packs.find((p) => p.file.toLowerCase() === f.toLowerCase())!.label ?? f, mods: c.mods }] : []
    })
  })
  const chooseVariant = (key: string, group: string, file: string) =>
    onChange({ ...profile, variants: { ...profile.variants, [key]: { ...profile.variants?.[key], [group]: file } } })

  // Old copies in the game's data folder of this list's mods (the LoversLab file of a mod now on the Workshop): they load
  // instead of the current one and can stop the game while loading. ▶ Play asks about them first.
  // A copy that is the Workshop's very file, or one the player keeps, is no question (shared/localcopies.ts).
  const copiesHere = useMemo(
    () => (data.scan ? staleFor(data.index, data.scan.packs, order.map((o) => o.key), launch.packs.map((p) => p.file)) : []),
    [data.scan, data.index, order, launch]
  )
  const { open: openCopies, comparing } = useLocalCopies(copiesHere)
  // Those the game stops on, although the Workshop's file is a current one: not a mod to switch off, and nothing to keep.
  const stopCopies = useMemo(() => openCopies.filter((c) => c.stops), [openCopies])
  const staleHere = useMemo(() => openCopies.filter((c) => !c.stops), [openCopies])
  // Mods from before game 9.0 the game stops on (main/repair.ts): ▶ Play asks, the load order shows and repairs them.
  // Who made what is in the list (the header's line and "Made by").
  const makers = useMemo(() => worksOf(data, order.map((o) => parseTargetKey(o.key))), [data, order])
  const keyOfLoaded = useMemo(() => new Map(order.flatMap((o) => o.paths.map((p) => [p, o.key] as const))), [order])
  const oldHere = useMemo(
    () => oldMods(launch.packs.filter((p) => !stopCopies.some((c) => c.pack.path === p.path)), (p) => keyOfLoaded.get(p.path), (k) => order.find((o) => o.key === k)?.name ?? nameOf(data.catalog, data.index, k)),
    [launch, stopCopies, keyOfLoaded, order, data.catalog, data.index]
  )
  const stopCopiesOf = (key: string) => stopCopies.filter((c) => keyOfLoaded.get(c.pack.path) === key)
  const stopCopiesText = tn(stopCopies.length, 'The game stops on {n} old copy in its data folder. The Workshop has a current version.', 'The game stops on {n} old copies in its data folder. The Workshop has current versions.')
  const oldOf = (key: string) => oldHere.find((m) => m.key === key)
  const repairedOf = (key: string) => launch.packs.filter((p) => p.repaired && keyOfLoaded.get(p.path) === key)
  // A community fix among these packs, and the packs of a mod that starts but has one nobody turned on yet.
  const fixAt = (packs: InstalledPack[]) => { const r = packs.find((p) => p.recipe?.by)?.recipe; return r && { id: r.id, by: r.by! } }
  const fixFor = (key: string) => launch.packs.filter((p) => !p.old && !p.repaired && p.recipe?.by && keyOfLoaded.get(p.path) === key)
  const [askOld, setAskOld] = useState(false)
  const skipOld = useRef(false) // this start was asked about already
  const repair = async (packs: InstalledPack[], on: boolean) => {
    await window.api.repairPacks(packs.map((p) => p.path), on)
    data.rescan()
  }
  // Files the app's repair is not made for (OldMod.again): Steam is asked for them once more, then the mod can be repaired.
  const triedAgain = useRef<string | null>(null)
  const [loadingAgain, setLoadingAgain] = useState(false)
  const downloadAgain = async (mods: OldMod[]) => {
    setAskOld(false)
    setLoadingAgain(true)
    data.notify({ id: 'again', kind: 'info', timeout: 0, text: tr('Steam downloads {name} again. This can take a while.', { name: mods.map((m) => m.name).join(', ') }) })
    const r = await window.api.redownloadWorkshop([...new Set(mods.flatMap((m) => m.again ?? []))]).catch(() => ({ ok: false, message: undefined, results: [] }))
    setLoadingAgain(false)
    const failed = r.results.find((x) => x.status !== 'installed')
    if (!r.ok || failed) { data.notify({ id: 'again', kind: 'error', timeout: 0, text: `${tr('Steam did not download it again.')} ${steamWords(r.message ?? failed?.error) ?? ''}` }); data.rescan(); return }
    triedAgain.current = mods[0].key
    data.rescan()
  }
  useEffect(() => {
    const key = triedAgain.current
    if (!key) return
    triedAgain.current = null
    const m = oldOf(key)
    data.notify(m?.again
      ? { id: 'again', kind: 'error', timeout: 0, text: tr('{name} was downloaded again, but its files are still not the ones the app’s repair is for. Close the app, unsubscribe on Steam, wait until the mod’s folder is gone, then subscribe again.', { name: m.name }) }
      : { id: 'again', kind: 'done', text: tr('{name} was downloaded again and can be repaired now.', { name: m?.name ?? '' }) })
  }, [data.scan]) // eslint-disable-line react-hooks/exhaustive-deps
  const repairAndPlay = async () => {
    setAskOld(false)
    await repair(oldHere.filter((m) => m.state === 'repairable').flatMap((m) => m.packs), true)
    offAndStart(oldHere.filter((m) => m.state === 'broken').map((m) => m.key))
  }
  // Switches these off (with what needs them) and starts once the list is without them.
  const offAndStart = (keys: string[]) => {
    setAskOld(false)
    skipOld.current = true
    if (!keys.length) { void play(); return }
    switchKeys([...new Set(keys.flatMap((k) => [k, ...needersOf(loadedKeys, k)]))], false)
    setPlayAfterOff(keys)
  }
  // Units the list names that nobody has (main/units.ts): the game would close without a word while loading.
  const [units, setUnits] = useState<UnitTrouble | null>(null)
  const skipUnits = useRef(false)
  const [playAfterOn, setPlayAfterOn] = useState<string[] | null>(null)
  const unitTrouble = async (): Promise<UnitTrouble | null> => {
    const gaps = await window.api.unitGaps(launch.packs.map((p) => p.path), startRules).catch(() => [])
    if (!gaps.length) return null
    const all = new Map((data.scan?.packs ?? []).map((p) => [p.path, p]))
    const modsOf = (paths: string[], note?: (key: string) => string) => {
      const out = new Map<string, UnitTrouble['mods'][number]>()
      for (const path of paths) {
        const pack = all.get(path)
        const key = keyOfPath.get(path)
        if (!pack || out.has(key ?? path)) continue
        const name = order.find((o) => o.key === key)?.name ?? (!key ? pack.file : isOwnKey(key) ? ownName(data, key, installed.get(key) ?? []) : nameOf(data.catalog, data.index, key))
        out.set(key ?? path, { key: key ?? '', name, pack, note: key && note?.(key) })
      }
      return [...out.values()]
    }
    const fit = (key: string) => (isOwnKey(key) ? null : fitInProfile(data.catalog, data.index, preset, profile, key))
    const mods = modsOf(gaps.map((g) => g.path))
    // They may have only part of it: after adding them ▶ Play looks again.
    const has = modsOf(gaps.flatMap((g) => g.has), (k) => { const f = fit(k); return !f || f.state === 'fits' ? tr('not in this playset') : f.text })
    const canAdd = has.length > 0 && has.every((m) => m.key && !loadedKeys.includes(m.key) && (fit(m.key)?.canAdd ?? true))
    // A pack that declares nothing: what the catalog says its mod needs.
    const needed = new Set(mods.flatMap((m) => modAt(m.key)?.relations ?? []).flatMap((r) => (r.kind === 'requires' && 'mod' in r.target ? [`mod:${r.target.mod}`] : [])))
    const declared = gaps.flatMap((g) => g.old)
    const old = modsOf(declared.length ? declared : launch.packs.filter((p) => p.source === 'data' && needed.has(keyOfPath.get(p.path) ?? '')).map((p) => p.path))
    return { mods, units: [...new Set(gaps.flatMap((g) => g.units))], old, has, left: [...new Set(gaps.flatMap((g) => g.left))], canAdd, lacking: notReady }
  }
  const addAndPlay = (keys: string[]) => {
    setUnits(null)
    onChange(added(profile, keys))
    setPlayAfterOn(keys)
  }
  const moveStale = async (paths: string[], andPlay: boolean) => {
    const r = await window.api.backupPacks(paths)
    data.notify({ kind: r.moved.length ? 'done' : 'error', text: r.moved.length ? `${tn(r.moved.length, 'Moved {n} pack to:', 'Moved {n} packs to:')} ${r.folder}` : tr('Nothing was moved.') })
    // The game's folder is read again; ▶ Play starts once it has been (the effect below).
    if (andPlay && r.moved.length) playNow(profile.id, r.moved, saveToLoad.current)
    data.rescan()
  }
  // A friend's playset is checked against its host's first (FriendPlay), which then starts it with `friendReady`.
  const playCompared = useRef(false) // ▶ Play was pressed while copies were still being compared: it goes on by itself
  useEffect(() => {
    if (comparing || !playCompared.current) return
    playCompared.current = false
    data.notify({ id: 'stale-before-play', kind: 'done', text: tr('Compared.') })
    void play()
  }, [comparing]) // eslint-disable-line react-hooks/exhaustive-deps
  // Another playset or tab was opened meanwhile: nothing starts behind the player's back, and the card says so.
  useEffect(() => () => {
    if (playCompared.current) data.notify({ id: 'stale-before-play', kind: 'info', text: tr('Not started: you left the playset while its files were being compared.') })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // Continue campaign on the start page: the save the game loads right away, kept through what ▶ Play asks first.
  const saveToLoad = useRef<string | undefined>(undefined)
  const play = async (anyway = false, friendReady = false) => {
    if (coop && !coopGo.current && !friendReady) { setCoopOpen('ready'); return }
    if (profile.friend && !friendReady) { setFriendPlaying(true); return }
    if (comparing && !anyway) {
      playCompared.current = true
      data.notify({ id: 'stale-before-play', kind: 'info', timeout: 0, text: tr('Comparing files in the data folder with the Workshop’s. The game starts right after.') })
      return
    }
    if (stopCopies.length) {
      data.notify({
        id: 'stale-before-play', kind: 'error', timeout: 0,
        text: <><b>{stopCopiesText}</b> {tr('The old copy loads first until it is moved away.')}<CopyList copies={stopCopies} /></>,
        actions: [{ label: tr('Move to a backup folder and play'), run: () => void moveStale(stopCopies.map((c) => c.pack.path), true) }]
      })
      return
    }
    if (staleHere.length && !anyway) {
      const move = { label: tr('Move to a backup folder and play'), run: () => void moveStale(staleHere.map((w) => w.pack.path), true) }
      const keep = { label: tr('Keep mine and play'), run: () => { keepCopies(staleHere); void play(true) } }
      data.notify({
        id: 'stale-before-play', kind: 'error', timeout: 0,
        text: <><b>{tn(staleHere.length, '{n} file in the game’s data folder loads instead of its Workshop version.', '{n} files in the game’s data folder load instead of their Workshop versions.')}</b>{' '}
          {tr('Old copies can stop the game while loading. Your own changed ones you can keep: the app asks again only when the Workshop version is updated.')}<CopyList copies={staleHere} /></>,
        // Younger than the Workshop's: rather changed than forgotten.
        actions: staleHere.every((c) => c.newer) ? [keep, move] : [move, keep]
      })
      return
    }
    if (onlyForWrong.size && !friendReady && !skipOnlyFor.current) {
      const wrong = [...onlyForWrong.values()]
      data.notify({
        id: 'onlyfor-before-play', kind: 'error', timeout: 0,
        text: <><b>{tn(wrong.length, 'A play-as pack in this playset is for another campaign:', 'Play-as packs in this playset are for other campaigns:')}</b>{' '}
          {wrong.map((w) => w.played ? tr('{mod} is only for a campaign as {character}; this playset plays {played}.', { mod: w.mod.name, character: w.forWho, played: w.played }) : tr('{mod} is only for a campaign as {character}.', { mod: w.mod.name, character: w.forWho })).join(' ')}{' '}
          {tn(wrong.length, 'It replaces scripts of the story mods.', 'They replace scripts of the story mods, and some of the same files.')}
          {wrong.some((w) => !w.played) && <> {tr('Switch off the ones for characters you do not start as.')}</>}</>,
        actions: [
          ...(wrong.every((w) => w.played) ? [{ label: tr('Switch off and play'), run: () => offAndPlay(wrong.map((w) => w.key)) }] : []),
          { label: tr('Play anyway'), run: () => { skipOnlyFor.current = true; void play(anyway) } }
        ]
      })
      return
    }
    skipOnlyFor.current = false
    if (oldHere.length && !skipOld.current) {
      // A friend plays exactly the host's list, so there is nothing to ask: what can be repaired is.
      if (!friendReady) { setAskOld(true); return }
      await window.api.repairPacks(oldHere.filter((m) => m.state === 'repairable').flatMap((m) => m.packs.map((p) => p.path)), true)
    }
    skipOld.current = false
    if (notReady.length && !friendReady && !skipUnits.current) {
      const list = notReady.slice(0, 15).join('\n')
      const more = notReady.length > 15 ? `\n${tr('…and {n} more', { n: notReady.length - 15 })}` : ''
      if (!confirm(`${tn(notReady.length, '{n} mod of this playset is not fully installed:', '{n} mods of this playset are not fully installed:')}\n\n${list}${more}\n\n${tr('Start the game with the {n} installed packs anyway?', { n: launch.packs.length })}`)) return
    }
    // A friend's list is its host's, compared file by file before.
    const trouble = friendReady || skipUnits.current ? null : await unitTrouble()
    skipUnits.current = false
    if (trouble?.mods.length) { setUnits(trouble); return }
    const started = new Set(launch.packs.map((p) => p.path))
    const baseIndex = new Map(resolved.entries.filter((e) => e.origin === 'base').map((e, i) => [e.key, i]))
    // What is started, kept by the app for problem reports (differences from the template, outdated mods).
    const snapshot: LaunchSnapshot = {
      at: Date.now(),
      profile: { id: profile.id, name: profile.name },
      template: { id: preset.id, name: preset.name, author: preset.source.author },
      game: { version: data.scan?.gameVersion, build: data.scan?.gameBuild, lastMajor: major },
      entries: order.map((o) => ({
        key: o.key,
        name: o.name,
        origin: o.own ? 'own' : byKey.get(o.key)?.origin === 'base' ? 'base' : 'extra',
        source: sourceOf(o.key),
        updated: updatedOf(o),
        changesData: changesData(o),
        stale: stale.has(o.key),
        templateIndex: baseIndex.get(o.key),
        paths: o.paths.filter((p) => started.has(p))
      })),
      removed: profile.removed.map((k) => nameOf(data.catalog, data.index, k))
    }
    const save = coop ? undefined : saveToLoad.current // a co-op save is loaded from the game's lobby
    saveToLoad.current = undefined
    coopGo.current = false
    // Many mods come in several files: the game is told both, so 231 mods do not read as 412 (a player took the files for mods of another playset).
    const modsStarted = order.filter((o) => o.paths.some((p) => started.has(p))).length
    const startedText = (files: number) => modsStarted && modsStarted !== files
      ? tn(modsStarted, 'Started with {n} mod ({files} files).', 'Started with {n} mods ({files} files).', { files })
      : tn(files, 'Started with {n} mod.', 'Started with {n} mods.')
    const r = await window.api.launchGame(launch.packs.map((p) => p.path), snapshot, startRules, save, coop)
    if (r.ok) saveLastStart(profile.id, { at: Date.now() }) // how it went is known once the game closes (App.tsx)
    data.notify({ id: 'launch', kind: r.ok ? 'done' : 'error', text: r.mods ? `${startedText(r.mods)}${save ? ` ${tr('The game loads your save right away.')}` : ''}` : r.message === SAVE_ERROR ? tr('This save is not there any more.') : r.message })
    if (r.ok && r.rulesFailed?.length) data.notify({ id: 'rules-failed', kind: 'info', timeout: 0, text: tr('The game started without a rule: “{what}”. {why}', { what: r.rulesFailed.map((x) => x.what || tr('your rule')).join('”, “'), why: r.rulesFailed[0].why }) })
  }
  // ▶ Play on the start page or in the bottom bar opens this playset and starts it here, once, when the game's folder has
  // been read; the event reaches this editor when it is already open.
  const [playAsked, setPlayAsked] = useState(0)
  useEffect(() => {
    const on = () => setPlayAsked((n) => n + 1)
    window.addEventListener(PLAY_NOW_EVENT, on)
    return () => window.removeEventListener(PLAY_NOW_EVENT, on)
  }, [])
  useEffect(() => {
    if (sessionStorage.getItem('playNow') !== profile.id || !data.scan) return
    // After old copies were moved away, the start waits until the game's folder has been read again without them.
    const moved = JSON.parse(sessionStorage.getItem('playNowMoved') ?? '[]') as string[]
    if (data.scan.packs.some((p) => p.source === 'data' && moved.includes(p.file))) return
    sessionStorage.removeItem('playNowMoved')
    sessionStorage.removeItem('playNow')
    saveToLoad.current = sessionStorage.getItem('playNowSave') ?? undefined
    sessionStorage.removeItem('playNowSave')
    const off = (JSON.parse(sessionStorage.getItem('playNowOff') ?? '[]') as string[]).filter((k) => loadedKeys.includes(k))
    sessionStorage.removeItem('playNowOff')
    if (off.length) {
      const more = [...new Set(off.flatMap((k) => needersOf(loadedKeys, k)))].filter((k) => !off.includes(k))
      if (more.length && !confirm(`${tn(more.length, 'This also switches off {n} mod that needs them:', 'This also switches off {n} mods that need them:')}\n\n${more.slice(0, 15).map((k) => byKey.get(k)?.name ?? k).join('\n')}${more.length > 15 ? `\n${tr('…and {n} more', { n: more.length - 15 })}` : ''}\n\n${tr('A campaign started with them may miss them.')}`)) return
      offAndPlay(off)
    }
    else if (order.length) void play() // nothing in it yet: the start would be the game without mods
    else goTo('choices')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.id, data.scan, playAsked])
  // The last start of this profile stopped while the game loaded its database (App.tsx reads the game's report):
  // a banner over the load order and the mod's row marked while it is still on (mocks/e2_crash_list.png).
  const dbStop = useDbStop(profile.id)
  const stopOn = !!dbStop && (!dbStop.key || isOn(dbStop.key))
  const stopOld = dbStop?.key ? oldOf(dbStop.key) : undefined
  const [playAfterOff, setPlayAfterOff] = useState<string[] | null>(null)
  const [stopReported, setStopReported] = useState(false)
  const offAndPlay = (keys: string[]) => {
    switchKeys([...new Set(keys.flatMap((k) => [k, ...needersOf(loadedKeys, k)]))], false)
    setPlayAfterOff(keys)
  }
  // Plays once the profile without it is in place.
  useEffect(() => {
    if (playAfterOff && !playAfterOff.some((k) => loadedKeys.includes(k))) {
      setPlayAfterOff(null)
      void play()
    }
  }, [playAfterOff, order])
  useEffect(() => {
    if (playAfterOn?.every((k) => loadedKeys.includes(k))) {
      setPlayAfterOn(null)
      void play()
    }
  }, [playAfterOn, order])
  // The message card's "Switch it off and play again" is done here, once.
  useEffect(() => {
    if (dbStop?.act !== 'off-play') return
    saveDbStop({ ...dbStop, act: undefined })
    if (dbStop.key && isOn(dbStop.key)) offAndPlay([dbStop.key])
  }, [dbStop?.act])
  const reportStop = async () => {
    if (!dbStop) return
    const [snap, appVersion] = await Promise.all([window.api.lastLaunch().catch(() => null), window.api.appVersion().catch(() => '')])
    const modName = dbStop.name ?? dbStop.pack ?? 'unknown pack'
    const text = buildReport({
      modName,
      title: 'Game stopped while loading its database',
      errors: [{ line: dbStopLine(dbStop), count: 1 }],
      packs: dbStop.pack ? [dbStop.pack] : [],
      snapshot: snap?.profile.id === profile.id ? snap : null,
      game: { version: data.scan?.gameVersion, build: data.scan?.gameBuild },
      appVersion,
      catalogDate: data.catalog.generatedAt.slice(0, 10),
      overlaps: [],
      options: { versions: true, differences: true, stale: true, overlaps: false, fullOrder: false }
    }, true)
    if (!confirm(`${tr('Send this report to the catalog maintainers?')}

${text}

${tr('Only this text and a random id of this installation are sent. From 3 players on, the catalog shows the stop as a known problem of the mod.')}`)) return
    const key = dbStop.key ?? `pack:${dbStop.pack ?? 'unknown'}`
    const r = await window.api.sendReport({
      app: appVersion,
      game: data.scan?.gameVersion,
      catalog: data.catalog.generatedAt.slice(0, 10),
      modId: key.startsWith('mod:') ? key.slice(4) : undefined,
      modName,
      signature: errorSignature(key, dbStopLine(dbStop)),
      text
    })
    if (r.ok) setStopReported(true)
    data.notify({ kind: r.ok ? 'done' : 'error', text: r.message })
  }
  // The pack the game named is an old copy in the data folder: moving it away is the fix, not switching a mod off.
  const stopWarning = useMemo(
    () => (dbStop?.pack && data.scan ? staleDataPacks(data.index, data.scan.packs).filter((w) => w.pack.file.toLowerCase() === dbStop.pack!.toLowerCase()).slice(0, 1) : []),
    [dbStop?.pack, data.scan, data.index]
  )
  const stopStale = useLocalCopies(stopWarning).all.find((c) => c.state === 'open' || c.state === 'kept') // not when it is the Workshop's very file
  const stopWhen = dbStop ? new Date(dbStop.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''

  const sourceOf = (key: string): string | undefined => {
    const t = parseTargetKey(key)
    if ('steamId' in t) return `Workshop ${t.steamId}`
    if ('pack' in t) return 'data folder'
    const mod = 'mod' in t ? data.index.mods.get(t.mod) : undefined
    if (mod?.sources.steam?.length) return `Workshop ${mod.sources.steam[0].id}`
    if (mod?.sources.loverslab) return `LoversLab ${mod.sources.loverslab.fileId}`
    if (mod?.sources.nexus) return `Nexus ${mod.sources.nexus.modId}`
    return undefined
  }

  // Missing mods of the open profile as a counter on the Profiles tab.
  const missing = notReady.length
  useEffect(() => {
    data.setTabCount('profiles', missing ? { n: missing, title: tn(missing, '{n} mod of this playset not installed', '{n} mods of this playset not installed') } : null)
    return () => data.setTabCount('profiles', null)
  }, [missing, data.setTabCount])
  // Play with friends: a shared playset's changes go to its code; a friend's app tells the host whether it is ready.
  useHostSync(profile, hostList, rulesOn, notReady.length, !!data.scan && facts !== null && !hostHashes.pending, () => latest.current, onChange)
  useFriendStatus(profile, friendHashes.hashes, friendHashes.pending)
  // Leaving a friend's playset or deleting a shared one ends the link on the relay too.
  const remove = () => {
    if (!confirm(profile.friend ? tr('Leave {host}’s playset “{name}”? It is deleted here; {host} keeps it.', { host: profile.friend.host, name: profile.name }) : tr('Delete the playset “{name}”?', { name: profile.name }))) return
    if (profile.friend) void window.api.friends('leave', { code: profile.friend.code })
    if (profile.hosting) void window.api.friends('stop', { code: profile.hosting.code })
    onDelete()
  }
  // A copy of a friend's playset is the player's own: no link, free to change.
  const copyOwn = async () => {
    const now = new Date().toISOString()
    const { friend: _, hosting: __, ...rest } = profile
    const copy: Profile = { ...rest, id: crypto.randomUUID(), name: tr('{name} (copy)', { name: profile.name }), createdAt: now, updatedAt: now }
    await window.api.saveProfile(copy)
    data.openProfile({ profile: copy.id }, 'order')
  }

  return (
    <div className="profile-editor">
      <div className="ps-top">
        <BigArt mods={cover} />
        <div className="ps-title">
          <div className="kicker">{profile.friend ? tr('{host}’s playset · follows {host}', { host: profile.friend.host }) : profile.hosting ? tr('Your playset · shared with friends') : tr('Your playset')}</div>
          <ProfileName name={profile.name} onSave={(name) => onChange({ ...profile, name })} />
          <div className="ps-stats">
            <span>{tn(order.length, '{n} mod', '{n} mods')}</span>
            {!order.length ? null : notReady.length ? <span className="warn-text">{tn(notReady.length, '{n} not installed', '{n} not installed')}</span> : <span className="ok-text">{tr('All installed')}</span>}
            {preset.id !== EMPTY_ID && <span>{tr('Built on {name}', { name: preset.name })}</span>}
            {active.extras.length > 0 && !locked && !loose && <span>{tn(active.extras.length, '{n} of your own', '{n} of your own')}</span>}
            {offCount > 0 && <span>{tn(offCount, '{n} switched off', '{n} switched off')}</span>}
            {loose && (
              <span className="plays-as">{tr('Plays as')}{' '}
                <select ref={playsAsRef} value={profile.playAsChosen ? profile.playAs?.[0] ?? '' : ''} onChange={(e) => setPlaysAs(e.target.value)}>
                  <option value="">{tr('Not set')}</option>
                  {[...new Set([...characterChoices, ...(profile.playAsChosen ? profile.playAs ?? [] : [])])].map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </span>
            )}
            {takenOut.length > 0 && <span>{tn(takenOut.length, '{n} taken out', '{n} taken out')}</span>}
          </div>
          {view !== 'credits' && <MakersLine preset={preset} works={makers} onOpen={() => goTo('credits')} />}
        </div>
        <div className="ps-actions">
          {!profile.friend && <button className={`btn${profile.hosting ? ' on' : ''}`} disabled={!order.length && !profile.hosting} title={tr('Give friends a code: they get exactly this playset, and your changes reach them')} onClick={() => setHostOpen(true)}>⚔ {tr('Play with friends')}</button>}
          {!profile.friend && <button className="btn" disabled={!order.length} title={tr('Other players can install it from the app')} onClick={() => setSharing(true)}>{tr('Share')}</button>}
          {profile.friend && <button className="btn" title={tr('Your own copy to change; it no longer follows {host}', { host: profile.friend.host })} onClick={() => void copyOwn()}>{tr('Make a copy')}</button>}
          <button className="btn" onClick={remove}>{profile.friend ? tr('Leave') : tr('Delete')}</button>
          <button className="btn primary big play" onClick={() => { saveToLoad.current = undefined; void play() }} disabled={!data.scan?.gamePath || !order.length}>▶ {tr('PLAY')}</button>
        </div>
      </div>
      {sharing && <ShareDialog profile={active} onClose={() => setSharing(false)} />}
      {ruleShown && <RuleDialog rule={ruleShown} onClose={() => setRuleShown(null)} />}
      {hostOpen && <HostDialog profile={profile} list={hostList} rules={rulesOn} reading={hostHashes.pending} missing={notReady.length} onChange={onChange} onClose={() => setHostOpen(false)} />}
      {askOld && <RepairDialog mods={oldHere} onRepair={() => void repairAndPlay()} onAgain={(m) => void downloadAgain(m)} onOff={() => offAndStart(oldHere.map((m) => m.key))} onAnyway={() => offAndStart([])} onClose={() => setAskOld(false)} />}
      {units && <UnitsDialog trouble={units} onAdd={() => addAndPlay(units.has.map((m) => m.key))} onInstall={() => { setUnits(null); goTo('install') }} onOff={() => { setUnits(null); offAndStart(units.mods.map((m) => m.key).filter(Boolean)) }}
        onAnyway={() => { setUnits(null); skipUnits.current = true; skipOld.current = true; void play(true) }} onAgain={() => { setUnits(null); data.rescan() }} onClose={() => setUnits(null)} />}
      {friendPlaying && <FriendPlay fetchOnly={coopFetch.current} profile={profile} onChange={onChange} onStart={() => { if (coopFetch.current) { coopFetch.current = false; setCoopOpen('ready') } else void play(true, true) }} onInstall={() => goTo('install')} onClose={() => { coopGo.current = coopFetch.current = false; setFriendPlaying(false) }} />}
      {coop && coopOpen === 'ready' && <CoopDialog profile={profile} paths={launch.packs.map((p) => p.path)} ready={!!launch.packs.length && !notReady.length} mods={order.length}
        onPlay={() => { setCoopOpen(null); coopGo.current = true; void play() }} onFetch={() => { setCoopOpen(null); coopFetch.current = true; setFriendPlaying(true) }} onAfter={() => setCoopOpen('after')} onInstall={() => { setCoopOpen(null); goTo('install') }} onClose={() => setCoopOpen(null)} />}
      {coop && coopOpen === 'after' && <CoopAfter code={coop} onClose={() => setCoopOpen(null)} />}
      {flagging && <FlagDialog point={flagging} order={orderKeys} onClose={() => setFlagging(null)} onSent={flagSent} />}
      {!locked && <PlaysetChanged profile={profile} onChange={onChange} />}
      {profile.imported && !locked && <p className="small muted">{tr('Imported from {source} on {date}, with its load order and packs.', { source: profile.imported.source, date: profile.imported.at.slice(0, 10) })}</p>}
      <nav className="ps-tabs">
        {!locked && <button className={view === 'choices' ? 'on' : ''} onClick={() => goTo('choices')}>
          {loose ? tr('Add mods') : tr('Choices')}{!imported && !loose && toDecide.length > 0 && <small>{tr('{n} open', { n: toDecide.length })}</small>}
        </button>}
        <button className={view === 'install' ? 'on' : ''} disabled={!order.length} onClick={() => goTo('install')}>
          {tr('Install')}{order.length > 0 && <small>{incomplete.size > 0 ? tr('{n} missing', { n: incomplete.size }) : tr('done')}</small>}
        </button>
        <button className={view === 'order' ? 'on' : ''} disabled={!orderAll.length} onClick={() => goTo('order')}>{tr('Load order')}</button>
        {imported && <button className={view === 'check' ? 'on' : ''} onClick={() => goTo('check')}>{tr('Check')}<small>{openPoints.length}</small></button>}
        {ideas && <button className={view === 'ideas' ? 'on' : ''} onClick={() => goTo('ideas')}>{tr('Ideas')}<small>{ideaCount}</small></button>}
        <span className="spacer" />
        <button className={view === 'credits' ? 'on' : ''} disabled={!order.length} onClick={() => goTo('credits')}>{tr('Made by')}</button>
      </nav>
      {((view === 'choices' && !loose) || view === 'install' || view === 'order') && (
        <div className="profile-find">
          <input placeholder={tr('Find a mod or pack file in this playset')} value={query} onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setQuery('')} />
          {q && <span className="small muted">{findCount} · <a onClick={() => setQuery('')}>{tr('Clear')}</a></span>}
        </div>
      )}
      {!imported && preset.phaseNote && <p className="callout">{preset.phaseNote}</p>}
      {!imported && resolved.notes.length > 0 && (
        <details className="callout small">
          <summary>{tn(resolved.notes.length, '{n} special case: the template uses these mods together', '{n} special cases: the template uses these mods together')}</summary>
          <ul>
            {resolved.notes.map((c) => {
              const p = withFlag(conflictPoint(data.catalog, data.index, c, true), data.catalog.ruleFlags)
              return p && <li key={c.a + c.b}>{nameOf(data.catalog, data.index, c.a)} ↔ {nameOf(data.catalog, data.index, c.b)}: {p.why} {flagLink(p)}{p.status && <div className="doubt-status">{p.status}</div>}</li>
            })}
          </ul>
        </details>
      )}
      {filesFor && (
        <FilesDialog playset mod={filesFor} action={tr('Add to playset')} keys={loadedKeys} characters={[...preset.playAs, ...(profile.playAs ?? [])]}
          installed={onPc(filesFor)} onClose={() => setFilesFor(null)}
          onPick={(pick) => { const key = `mod:${filesFor.id}`; setFilesFor(null); onChange(withPick(putModsBack(profile, new Set(baseKeys(preset)), [key]), key, pick)) }} />
      )}
      {strayFiles.length > 0 && (
        <div className="callout warn">
          {strayFiles.map((s) => (
            <p key={s.key + s.file}>{tr('“{file}” of {mod} is installed, so it loads too. It does not go with {names}.', { file: s.file, mod: shortName(modAt(s.key)!), names: s.mods.length > 2 ? tr('{names} and {n} more', { names: s.mods.slice(0, 2).join(', '), n: s.mods.length - 2 }) : s.mods.join(', ') })}{' '}
              <a onClick={() => { const mod = modAt(s.key)!; const now = pickOf(s.key, mod); onChange(withPick(profile, s.key, { ...now, files: cleanFiles(mod, now.files.filter((f) => (mod.packs.find((p) => p.file === f)?.label ?? f) !== s.file), now.variants) })) }}>{tr('Leave it out')}</a></p>
          ))}
        </div>
      )}
      {resolved.entries.filter((e) => e.only && partOf(e.key)?.character).map((e) => (
        <div key={e.key} className="callout warn">
          <p>{tr('Only some files of {mod} load, but its story is for {character}, whom this playset plays.', { mod: e.name, character: partOf(e.key)!.character! })}{' '}
            <a onClick={() => loadOnly(e.key, false)}>{tr('Load the whole mod')}</a></p>
        </div>
      ))}
      {!imported && resolved.conflicts.length > 0 && (
        <div className="callout warn">
          <strong>{tr('Conflicts in this playset')}</strong>
          <ul>
            {resolved.conflicts.map((c) => {
              const p = withFlag(conflictPoint(data.catalog, data.index, c), data.catalog.ruleFlags)
              return p && <li key={c.a + c.b}>{nameOf(data.catalog, data.index, c.a)} ↔ {nameOf(data.catalog, data.index, c.b)}: {p.why} {flagLink(p)}{p.status && <div className="doubt-status">{p.status}</div>}</li>
            })}
          </ul>
        </div>
      )}
      {view === 'check' && (
        <ProfileCheck
          points={points} kept={kept} flagged={profile.flagged} onAction={doAction} onFlag={setFlagging} onUnflag={(r) => void unflag(r)}
          onKeep={(r) => onChange({ ...profile, keptPoints: [...kept, r] })}
          onShowAgain={(r) => onChange({ ...profile, keptPoints: kept.filter((x) => x !== r) })}
        />
      )}
      {view === 'ideas' && <ProfileIdeas entries={entries} declined={declined} onAdd={addExtras} />}
      {view === 'choices' && loose && (() => {
        const { inList, own, cat } = findable()
        return (
          <AddMods profile={profile} preset={preset} entries={resolved.entries} options={options} inList={inList} own={own} catalog={cat} installed={installed} coverOf={coverOf}
            onImport={(p) => { setView(null); onChange({ ...p, id: profile.id, createdAt: profile.createdAt }) }}
            onAdd={(k) => addExtras([k])} onRemove={takeOut} neededBy={(k) => names(needersOf(loadedKeys, k))} onNext={missingEntries.length ? () => goTo('install') : undefined} />
        )
      })()}
      {view === 'choices' && !loose && (
        <>
          {imported && <p className="small muted">{tr('Ideas for this list are under')} <a onClick={() => goTo('ideas')}>{tr('Ideas')}</a>.</p>}
          {!imported && <DecideChoices
            picks={picks}
            flagged={profile.flagged}
            onFlag={setFlagging}
            onUnflag={(r) => void unflag(r)}
            onApply={(add, no) => {
              const keep = add.filter((k) => !extras.has(k))
              onChange({
                ...added(profile, keep),
                declined: [...new Set([...(profile.declined ?? []), ...no])]
              })
            }}
          />}
          {imported ? <p><button onClick={() => setBrowsing(!browsing)}>{browsing ? tr('Hide the full list') : tr('Browse all {n}', { n: options.length })}</button></p> : <SuggestedMods
            lewd={singles(suggestions.lewd)}
            general={singles(suggestions.general)}
            character={suggestions.character}
            total={options.length}
            browsing={browsing}
            onAdd={addExtras}
            onBrowse={() => setBrowsing(!browsing)}
          />}
          {onCards.length > 0 && (
            <section>
              <h3>{tr('Switched on ({n})', { n: onCards.length })}</h3>
              <div className="options">{onCards.filter((c) => hit(c.key, c.name)).map((c) => <OptionCard key={c.key} c={c} on toggle={() => toggleExtra(c.key)} />)}</div>
            </section>
          )}
          <section>
            <h3>{tr('Your mods ({n})', { n: ownKeys.length })}</h3>
            <AddOwnMod find={findIn} />
            {/* Folded at first (Discord, 2027-01-01: many own mods as tiles filled the page); open, a line each. A search always shows them. */}
            {ownKeys.length > 0 && !ownOpen && !q && <button className="link own-toggle" onClick={() => setOwnOpen(true)}>▸ {tn(ownKeys.length, 'Show your {n} mod', 'Show your {n} mods')}</button>}
            {ownKeys.length > 0 && (ownOpen || q) && !q && <button className="link own-toggle" onClick={() => setOwnOpen(false)}>▾ {tr('Hide them')}</button>}
            {ownKeys.length > 0 && (ownOpen || q) && (
              <div className="own-rows">
                {ownKeys.map(({ k }) => {
                  const on = extras.has(k)
                  const packs = installed.get(k) ?? []
                  const preview = on ? order : placeOwnMods(order, [{ key: k, name: ownName(data, k, packs), paths: packs.map((p) => p.path) }], facts ?? NO_FACTS)
                  return (
                    <OwnRow key={k} k={k} packs={packs} on={on} toggle={() => toggleExtra(k)} order={facts ? preview : null}
                      facts={facts} installedKeys={installedKeys} onAdd={addExtra} />
                  )
                })}
              </div>
            )}
          </section>
          {(browsing || q) && (
            <div className="filters inline">
              <label className="toggle"><input type="checkbox" checked={hideConflicts} onChange={(e) => setHideConflicts(e.target.checked)} /> {tr('Hide conflicting')}</label>
            </div>
          )}
          {(browsing || q) && groups.map((g) => {
            const list = visible.filter((c) => c.group === g)
            if (!list.length) return null
            const collapsible = g === 'other' || g === 'translation' || g === 'general'
            const collapsed = collapsible && !expanded.has(g) && !q
            return (
              <section key={g}>
                <h3>
                  {groupTitle(g)} ({list.length})
                  {collapsible && !q && (
                    <button className="link" onClick={() => setExpanded((s) => new Set(s.has(g) ? [...s].filter((x) => x !== g) : [...s, g]))}>
                      {collapsed ? tr('show') : tr('hide')}
                    </button>
                  )}
                </h3>
                {!collapsed && <div className="options">{list.map((c) => <OptionCard key={c.key} c={c} on={extras.has(c.key)} toggle={() => toggleExtra(c.key)} />)}</div>}
              </section>
            )
          })}
          <p className="step-next"><button className="btn" onClick={() => goTo('install')}>{tr('Next: Install')} →</button></p>
        </>
      )}

      {view === 'install' && (
        <section>
          <GameSettingsBox mods={loadedMods} />
          <FriendNeeds profile={profile} />
          <InstallPanel missing={q ? missingEntries.filter((e) => hit(e.key, e.name)) : missingEntries} characters={preset.playAs} fixes={usedFixes} />
          <p className="step-next"><button className="btn" onClick={() => goTo('order')}>{tr('Next: Load order')} →</button></p>
        </section>
      )}

      {view === 'credits' && <MadeBy preset={preset} works={makers} />}

      {view === 'order' && (
        <section>
          <GameSettingsBox mods={loadedMods} onlyProblems />
          {stopOn && dbStop && (
            <div className="stop-box" role="alert">
              <div className="stop-head">✕ {tr('Your last start stopped while the game loaded its database ({when})', { when: stopWhen })}</div>
              {stopStale ? (
                <p>
                  {tr('The game named')} <b>{dbStop.pack}</b>: {stopStale.modId
                    ? tr('an old copy of “{name}” in the game’s data folder.', { name: nameOf(data.catalog, data.index, `mod:${stopStale.modId}`) })
                    : tr('an old copy in the game’s data folder.')}{' '}
                  {tr('It loads instead of the current version. Move it away and start again.')}
                </p>
              ) : (
                <p>
                  {tr('The game named')} <b>{dbStop.pack}</b>{dbStop.name ? <> {tr('from “{name}”', { name: dbStop.name })}</> : <> ({tr('not a mod of this playset')})</>}.
                  {dbStop.added ? ` ${tr('You switched it on after the last start that worked.')}` : ''}{' '}
                  {dbStop.repaired ? tr('The app had repaired it for 9.0, but it has more faults.')
                    : stopOld?.state === 'repairable' ? tr('One of its data tables has the old format. The app can write it again from your own copy.')
                    : tr('Often the pack is broken for this game version, or it needs a mod that is missing or in the wrong place.')}
                </p>
              )}
              <p className="small muted">
                {!!dbStop.rules?.length && <>{tr('A rule changed this table: {what}. You can turn it off at the mod in the load order.', { what: rules.filter((r) => dbStop.rules!.includes(r.rule.id)).map((r) => r.rule.what || tr('your rule')).join(', ') || tr('your rule') })} </>}
                {tr("The game's report:")} {dbStop.table ? tr('table {name}', { name: tableLabel(dbStop.table) ?? '' }) : tr('no table named')}{dbStop.record ? <>, {tr('entry {id}', { id: dbStop.record ?? '' })}</> : null}
              </p>
              <div className="stop-actions">
                {stopStale && <button className="primary" onClick={() => { saveToLoad.current = undefined; clearDbStop(profile.id); void moveStale([stopStale.pack.path], true) }}>{tr('Move it to a backup folder and play')}</button>}
                {!stopStale && stopOld?.state === 'repairable' && !locked && <button className="primary" onClick={() => { saveToLoad.current = undefined; void repair(stopOld.packs, true).then(() => { skipOld.current = true; void play() }) }}>{tr('Repair it and play')}</button>}
                {!stopStale && dbStop.key && !locked && <button className={stopOld?.state === 'repairable' ? undefined : 'primary'} onClick={() => { saveToLoad.current = undefined; offAndPlay([dbStop.key!]) }}>{tr('Switch it off and play')}</button>}
                <button onClick={() => void reportStop()} disabled={stopReported}>{stopReported ? tr('Reported. Thank you!') : tr('Report it to the catalog')}</button>
                <button className="link" onClick={() => clearDbStop(profile.id)}>{dbStop.key ? tr('Keep it on') : tr('Hide this')}</button>
              </div>
            </div>
          )}
          {stopCopies.length > 0 && !stopStale && (
            <p className="callout warn small">
              {stopCopiesText}{' '}
              <button className="link" onClick={() => void moveStale(stopCopies.map((c) => c.pack.path), false)}>{tr('Move to a backup folder')}</button>
              <CopyList copies={stopCopies} />
            </p>
          )}
          {staleHere.length > 0 && !stopStale && (
            <p className="callout warn small">
              {tn(staleHere.length, '{n} file in the game’s data folder loads instead of its Workshop version.', '{n} files in the game’s data folder load instead of their Workshop versions.')}{' '}
              <button className="link" onClick={() => void moveStale(staleHere.map((w) => w.pack.path), false)}>{tr('Move to a backup folder')}</button>{' · '}
              <button className="link" onClick={() => keepCopies(staleHere)}>{tr('Keep mine')}</button>
              <CopyList copies={staleHere} />
            </p>
          )}
          {missingEntries.length > 0 && (
            <p className="callout warn small">
              {tn(incomplete.size, '{n} mod is not installed yet.', '{n} mods are not installed yet.')}{' '}
              <button className="link" onClick={() => goTo('install')}>{incomplete.size === 1 ? tr('Install it') : tr('Install them')}</button>
            </p>
          )}
          {stale.size > 0 && (
            <p className="callout warn small">
              {tr(stale.size === 1 ? '{n} mod changes game data and is older than the last major game update, {date}.' : '{n} mods change game data and are older than the last major game update, {date}.', { n: stale.size, date: gameDate })}{' '}
              {tr('Many still work. If the game crashes, check these first (marked below).')}
            </p>
          )}
          {offNeeded.size > 0 && (
            <p className="callout warn small">
              {tn(offNeeded.size, '{n} mod is off although another one needs it:', '{n} mods are off although others need them:')}{' '}
              {[...offNeeded].map(([k, by]) => tr('{mod} ({by} needs it)', { mod: nameOf(data.catalog, data.index, k), by: names(by) })).join(', ')}.{' '}
              {offListed.length > 0 && <button className="link" onClick={() => { const k = offListed[0]; setPicked(k); document.querySelector(`tr[data-key="${CSS.escape(k)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }) }}>{offNeeded.size === 1 ? tr('Show it') : tr('Show the first')}</button>}
              {offListed.length > 0 && ' · '}<button className="link" onClick={() => switchKeys([...offNeeded.keys()], true)}>{offNeeded.size === 1 ? tr('Switch it on again') : tr('Switch them on again')}</button>
            </p>
          )}
          <p className="small order-summary">
            <span>{locked ? tn(order.length, '{n} mod', '{n} mods') : <><b>{order.length}</b> {tr('of {n} mods on', { n: orderAll.length })}</>} · <span className="muted">{tr('Higher in the list wins')}</span></span>
            {offCount > 0 && !locked && <>
              <span className="muted">{tr('{n} switched off (not loaded or installed)', { n: offCount })}</span>
              <button className="link" onClick={() => onChange(everythingOn(profile))}>{tr('Switch all on')}</button>
            </>}
            {takenOut.length > 0 && <TakenOut keys={takenOut} nameOf={(k) => (isOwnKey(k) ? ownName(data, k, installed.get(k) ?? []) : nameOf(data.catalog, data.index, k))} onBack={bringBack} />}
            {movedNow.length > 0 && !locked && (
              <span className="moved-bar">
                <span className="moved-count">{tn(movedNow.length, '{n} mod moved by you', '{n} mods moved by you')}</span>
                <button className="btn small" onClick={() => onChange({ ...profile, moved: {} })}>↺ {tr('Back to the recommended order')}</button>
                <button className="btn small" onClick={() => shareMove(picked && movedNow.includes(picked) ? picked : movedNow[0])}>{tr('Share this order…')}</button>
              </span>
            )}
          </p>
          <div className="order-layout">
          <table className={`entries${dragging ? ' is-dragging' : ''}`}>
            <tbody>
              {(locked ? order : orderAll).filter((o) => hit(o.key, o.name)).map((o) => {
                const on = isOn(o.key)
                const e = (on ? byKey.get(o.key) : undefined) ?? byKeyAll.get(o.key)
                const isInstalled = friendMissing ? !friendMissing.has(o.key) : installed.has(o.key) && !incomplete.has(o.key)
                const ask = asking?.key === o.key ? asking : null
                const drop = dropAt?.key === o.key && dragging && dragging !== o.key ? (dropAt.after ? ' drop-after' : ' drop-before') : ''
                return (
                  <tr key={o.key} className={`${!on ? 'off' : isInstalled ? 'state-installed' : 'state-missing'}${ask ? ' ask' : ''}${on && stopOn && dbStop?.key === o.key ? ' stopped' : ''}${picked === o.key ? ' picked' : ''}${dragging === o.key ? ' dragging' : ''}${drop}`}
                    data-key={o.key}
                    onClick={(ev) => { if (!(ev.target as HTMLElement).closest('button, a, select')) setPicked(o.key) }}>
                    <td className="sw">
                      {!locked && <span className="grip" title={tr('Drag to move')}
                        onPointerDown={(ev) => {
                          if (ev.button !== 0) return
                          ev.preventDefault() // no text selection
                          window.getSelection()?.removeAllRanges()
                          ev.currentTarget.setPointerCapture(ev.pointerId)
                          dropRef.current = null
                          setDragging(o.key)
                          setPicked(o.key)
                        }}
                        onPointerMove={dragMove}
                        onPointerUp={() => dragEnd(true)}
                        onPointerCancel={() => dragEnd(false)}
                        onLostPointerCapture={() => dragging && dragEnd(true)}>⠿</span>}
                      {!locked && <button className={`switch${on ? ' on' : ''}`} role="switch" aria-checked={on}
                        title={on ? tr('Loaded. Switch off to leave it out of the game.') : e?.origin === 'dependency' ? tr('Comes with {name} and is switched on with it', { name: e.requiredBy ?? '' }) : tr('Switched off, not loaded')}
                        onClick={() => switchOne(o.key)} />}
                    </td>
                    <td className="num">
                      {!on ? '' : locked ? loadedKeys.indexOf(o.key) + 1 : placing === o.key
                        ? <PlaceField now={loadedKeys.indexOf(o.key) + 1} max={loadedKeys.length} onDone={(typed) => placeAt(o.key, typed)} onLeave={() => setPlacing(null)} />
                        : <button className="place" title={tr('Type another position')} onClick={() => { setPicked(o.key); setPlacing(o.key) }}>{loadedKeys.indexOf(o.key) + 1}</button>}
                    </td>
                    <td className="thumb">{(() => { const m = 'mod' in parseTargetKey(o.key) ? data.index.mods.get((parseTargetKey(o.key) as { mod: string }).mod) : undefined; return <ModCover mods={m ? withParents(data.index.mods, m) : []} placeholder={o.name.slice(0, 1)} /> })()}</td>
                    <td>
                      {'mod' in parseTargetKey(o.key) ? <a onClick={() => data.openMod((parseTargetKey(o.key) as { mod: string }).mod)}>{o.name}</a> : o.name}
                      {e?.pack && <div className="small muted">{e.pack}</div>}
                      {on && !locked && apart.get(o.key)?.map((a) => (
                        <div className="small muted" key={a.file}>{a.above ? tr('{pack} loads further down, above {mod}, as in the list', { pack: a.file, mod: order.find((x) => x.key === a.above)?.name ?? '' }) : tr('{pack} loads at the bottom, as in the list', { pack: a.file })}</div>
                      ))}
                      {on && (() => {
                        const part = partOf(o.key)
                        if (!part || part.only) return null
                        if (part.whole.length) return part.wants && <div className="small muted">{tr('The whole mod loads: {names} needs it.', { names: part.whole.join(', ') })}{' '}<button className="link" onClick={() => loadOnly(o.key, false)}>{tr('Keep it so')}</button></div>
                        return <div className="small muted">{tr('{mod} needs only some files of this mod.', { mod: part.by.join(', ') })}{' '}<button className="link" onClick={() => toSide(o.key)}>{tr('Choose what loads')}</button></div>
                      })()}
                      {on && story && o.key === story.target && storyAt(o.key) === 'without' && (
                        <div className="small muted">{tr("{name}'s story does not load.", { name: story.character })}{' '}<button className="link" onClick={() => toSide(o.key)}>{tr('Choose what loads')}</button></div>
                      )}
                      {on && story && o.key === story.pack && storyAt(o.key) === 'patch' && (
                        <div className="small warn-text">{tr('It needs all of {mod}; this list loads only part of it.', { mod: story.mod.story!.short })}{' '}<button className="link" onClick={() => toSide(story.target)}>{tr('Choose what loads')}</button></div>
                      )}
                      {!e?.pack && !locked && variantChoices(o.key).map((v) => (
                        <div key={v.group} className="small variant-choice">
                          {v.caption}{' '}
                          <select value={v.loaded} onChange={(ev) => chooseVariant(o.key, v.group, ev.target.value)} title={tr('Several versions are installed. Only the chosen one is loaded.')}>
                            {v.options.map((x) => <option key={x.file} value={x.file}>{x.label}</option>)}
                          </select>
                        </div>
                      ))}
                      {on && stopOn && dbStop?.key === o.key && (
                        <div className="small stop-line">✕ {tr('The game stopped on {pack} at your last start ({when})', { pack: dbStop.pack ?? '', when: stopWhen })}</div>
                      )}
                      {on && oldOf(o.key) && (
                        <div className="small warn-text">
                          {tr('The game does not start with it since 9.0.')}{' '}
                          {oldOf(o.key)!.state === 'repairable'
                            ? !locked && <button className="link" onClick={() => void repair(oldOf(o.key)!.packs, true)}>{tr('Repair it')}</button>
                            : !locked && (oldOf(o.key)!.again
                              ? <button className="link" disabled={loadingAgain} onClick={() => void downloadAgain([oldOf(o.key)!])}>{tr('Download it again')}</button>
                              : <button className="link" onClick={() => switchOne(o.key)}>{tr('Switch it off')}</button>)}
                        </div>
                      )}
                      {on && stopCopiesOf(o.key).length > 0 && (
                        <div className="small warn-text">
                          {tr('An old copy in the game’s data folder loads instead of the Workshop version, and the game stops on it.')}{' '}
                          <button className="link" onClick={() => void moveStale(stopCopiesOf(o.key).map((c) => c.pack.path), false)}>{tr('Move to a backup folder')}</button>
                        </div>
                      )}
                      {on && rulesAt(o.key).map(({ rule: r, state }) => {
                        const mine = { ...r, take: r.take.filter((x) => takenHere(o.key, x)) }
                        const why = r.what.trim().replace(/\.$/, '') || tr('your rule')
                        return (
                          <div key={r.id} className={`rule-note${state === 'on' ? '' : ' muted'}`}>
                            {state === 'on' ? ruleSays(mine.take, why) : state === 'off' ? tr('Turned off: {why}', { why }) : tr('There is a rule for this: {why}', { why })}
                            {' · '}{r.by ? ruleLine(r.by) : tr('your rule')}
                            <button className="link" onClick={() => setRuleShown(r)}>{tr('What it does')}</button>
                            {!locked && <button className="link" onClick={() => chooseRule(r.id, state !== 'on')}>{state === 'on' ? tr('Turn off') : state === 'off' ? tr('Turn on') : tr('Use it')}</button>}
                          </div>
                        )
                      })}
                      {on && repairedOf(o.key).length > 0 && <div className="small muted">{repairedOf(o.key).map((p) => p.file).join(', ')} · {fixAt(repairedOf(o.key)) ? communityLine(fixAt(repairedOf(o.key))!.by) : tr('repaired for 9.0')}</div>}
                      {stale.has(o.key) && !oldOf(o.key) && !stopCopiesOf(o.key).length && !repairedOf(o.key).length && (
                        <div className="small warn-text">
                          {tr('Changes game data and is older than the last major game update.')}{' '}
                          {major && o.key.startsWith('mod:') && (() => {
                            const p = withFlag(oldPoint(data.catalog, data.index, o.key, data.index.mods.get(o.key.slice(4))?.updated, { date: new Date(major.date).toISOString().slice(0, 10), title: major.title }), data.catalog.ruleFlags)
                            return p && flagLink(p)
                          })()}
                        </div>
                      )}
                      {on && goneMod(o.key) && <div className="small warn-text">{tr('Nobody can get it any more ({why}).', { why: goneWhy(goneMod(o.key)!) })}</div>}
                      {on && asked.has(o.key) && (
                        <div className="small warn-text">
                          {tr('Only for a campaign as {character}. Whom does this playset play?', { character: asked.get(o.key)! })}{' '}
                          <button className="link" onClick={() => setPlaysAs(asked.get(o.key)!)}>{asked.get(o.key)}</button>{' '}
                          <button className="link" onClick={askPlaysAs}>{tr('Someone else…')}</button>
                        </div>
                      )}
                      {on && !asked.has(o.key) && onlyForWrong.has(o.key) && (() => {
                        const w = onlyForWrong.get(o.key)!
                        return (
                          <div className="small warn-text">
                            {w.played ? tr('Only for a campaign as {character}; this playset plays {played}.', { character: w.forWho, played: w.played }) : tr('Only for a campaign as {character}; of these play-as packs only one can be right.', { character: w.forWho })}{' '}
                            {!locked && <button className="link" onClick={() => switchKeys([o.key], false)}>{tr('Switch it off')}</button>}
                            {(() => { const p = withFlag(onlyForPoint(data.catalog, data.index, o.key, w.forWho), data.catalog.ruleFlags); return p && flagLink(p) })()}
                          </div>
                        )
                      })()}
                      {!locked && (() => {
                        const r = replacementFor(data.catalog, data.index, preset, profile, o.key)
                        if (!r) return null
                        const ok = r.fit.canAdd || r.fit.state === 'in'
                        return (
                          <div className="small warn-text">
                            {ok ? tr('Outdated.') : tr('Outdated: {mod} replaces it, but it does not go with this playset ({why}).', { mod: r.mod.name, why: r.fit.text })}
                            {ok && <> <button className="link" onClick={() => { setPicked(r.key); onChange(replaceMod(profile, baseKeys(preset), o.key, r.key, (modAt(o.key)?.packs ?? []).map((p) => p.file))) }}>{tr('Replace with {mod}', { mod: r.mod.name })}</button></>}
                          </div>
                        )
                      })()}
                      {on && !goneMod(o.key) && (() => {
                        const m = 'mod' in parseTargetKey(o.key) ? data.index.mods.get((parseTargetKey(o.key) as { mod: string }).mod) : undefined
                        const needs = m ? goneNeeds(data.index, m) : []
                        return needs.length > 0 && (
                          <div className="small warn-text">
                            {goneText(needs)} <button className="link" onClick={() => switchKeys([o.key], false)}>{tr('Switch it off')}</button>
                          </div>
                        )
                      })()}
                      {o.own && (
                        <>
                          <div className="small muted">{(installed.get(o.key) ?? []).map((p) => p.file).join(', ')}</div>
                          <div className="small">{o.own.reason}</div>
                          {on && facts && <CheckLines check={checkOwnMod(order, o.key, facts, installedKeys)} onAdd={addExtra} />}
                        </>
                      )}
                      {!on && offNeeded.has(o.key) && (
                        <div className="small warn-text">
                          {tr('Off although {names} needs it.', { names: names(offNeeded.get(o.key)!) })}{' '}
                          <button className="link" onClick={() => switchKeys([o.key], true)}>{tr('Switch on again')}</button>
                          {offNeeded.get(o.key)!.length === 1 && <> · {flagRequires(offNeeded.get(o.key)![0], o.key)}</>}
                        </div>
                      )}
                      {on && needsOff.has(o.key) && (
                        <div className="small warn-text">{needsOff.get(o.key)!.every((k) => takenOut.includes(k)) ? tr('Needs {names}, which you took out: it may not work.', { names: names(needsOff.get(o.key)!) }) : tr('Needs {names}, which you switched off: it may not work.', { names: names(needsOff.get(o.key)!) })}</div>
                      )}
                      {ask?.remove && (
                        <div className="ask-box">
                          <b>{ask.dependents.length > 3 ? tr('{names} and {n} more', { names: names(ask.dependents.slice(0, 2)), n: ask.dependents.length - 2 }) : names(ask.dependents)}</b>{' '}
                          {ask.dependents.length === 1 ? tr('needs this mod and would not work without it.') : tr('need this mod and would not work without it.')}
                          <div className="ask-row">
                            <button className="primary" onClick={() => setAsking(null)}>{tr('Keep it')}</button>
                            <button onClick={() => takeOut(ask.key, 'with')}>{ask.dependents.length === 1 ? tr('Remove both') : tr('Remove all {n}', { n: ask.dependents.length + 1 })}</button>
                            <button onClick={() => takeOut(ask.key, 'anyway')}>{tr('Remove anyway')}</button>
                          </div>
                          <span className="ask-why">{tr('“Anyway” is for when the catalog is wrong about it. The other mod may not work, or the game may stop while loading.')}</span>
                        </div>
                      )}
                      {ask && !ask.remove && (
                        <div className="ask-box">
                          <b>{names(ask.dependents)}</b> {ask.dependents.length === 1 ? tr('needs this mod and would not work without it.') : tr('need this mod and would not work without it.')}
                          <div className="ask-row">
                            <button className="primary" onClick={() => switchKeys([ask.key, ...ask.dependents], false)}>{ask.dependents.length === 1 ? tr('Switch both off') : tr('Switch all off')}</button>
                            <button onClick={() => switchKeys([ask.key], false, true)}>{tr('Switch off anyway')}</button>
                            <button onClick={() => setAsking(null)}>{tr('Keep it on')}</button>
                          </div>
                          <span className="ask-why">
                            {tr('“Anyway” is for when the catalog is wrong about it: a translation, a patch, a mod that no longer needs it. The other mod may not work, or the game may stop while loading.')}
                            {ask.dependents.length === 1 && <> <a onClick={() => { const p = withFlag(requiresPoint(data.catalog, data.index, ask.dependents[0], ask.key), data.catalog.ruleFlags); if (p) setFlagging(p) }}>{tr('Tell the catalog it is wrong…')}</a></>}
                          </span>
                        </div>
                      )}
                    </td>
                    <td>
                      {locked ? <span className="who">{tr('From {host}', { host: profile.friend!.host })}</span> : <span className={`who${o.own || e?.origin === 'extra' || movedNow.includes(o.key) ? ' you' : ''}`}>{!on && profile.forcedOff?.includes(o.key) ? tr('Switched off by you') : movedNow.includes(o.key) ? tr('Moved by you') : o.own ? (o.own.pinned ? tr('Your mod, placed by you') : tr('Your mod')) : e?.origin === 'base' ? tr('Template') : e?.origin === 'extra' ? tr('Added by you') : tr('Needed by {name}', { name: e?.requiredBy ?? '' })}</span>}
                    </td>
                    <td className="state">{!on ? tr('off, not loaded') : isInstalled ? tr('installed') : goneMod(o.key) ? tr('gone') : tr('not installed')}</td>
                    <td className="row-actions">
                      {o.own && (
                        <>
                          {o.own.pinned && <button className="link" title={tr('Let the app place it again')} onClick={() => unpin(o.key)}>{tr('auto')}</button>}
                          <button className="link" title={tr('Suggest this mod and its place to the catalog')} onClick={() => share(o)}>{tr('share')}</button>
                        </>
                      )}
                      {!locked && <button className={`link${on && e?.origin !== 'extra' && !o.own ? ' quiet' : ''}`} title={tr('Take it out of this playset')} onClick={() => askTakeOut(o.key)}>{tr('remove')}</button>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {(() => {
            const o = orderAll.find((x) => x.key === picked) ?? orderAll[0]
            if (!o) return null
            const on = isOn(o.key)
            const e = (on ? byKey.get(o.key) : undefined) ?? byKeyAll.get(o.key)
            const tk = parseTargetKey(o.key)
            const m = 'mod' in tk ? data.index.mods.get(tk.mod) : undefined
            const isInstalled = friendMissing ? !friendMissing.has(o.key) : installed.has(o.key) && !incomplete.has(o.key)
            const needs = needersOf(order.map((x) => x.key), o.key)
            return (
              <aside className="order-side">
                <div className="kicker">{tr('Selected')}</div>
                <div className="pic"><BigArt mods={m ? withParents(data.index.mods, m) : []} /></div>
                <h3 className="fd">{o.name}</h3>
                <div className="by">
                  {[m?.authors[0], m && tr(KIND_LABEL[m.kind])].filter(Boolean).join(' · ')}
                  {m && <> · <a onClick={() => data.openMod(m.id)}>{tr('Mod page')} ›</a></>}
                </div>
                <div className="kv2">
                  <span>{tr('Why here')}</span><span>{locked ? tr('{host} loads it here', { host: profile.friend!.host }) : movedNow.includes(o.key) ? (() => {
                    const rec = recommendedPlace(o.key)
                    return !rec ? tr('Moved by you') : rec.above ? tr('Moved by you – recommended is {n}, below {name}', { n: rec.n, name: rec.above }) : tr('Moved by you – recommended is {n}, at the top', { n: rec.n })
                  })() : o.own ? o.own.reason : e?.origin === 'base' ? tr('The template keeps this order') : e?.origin === 'extra' ? tr('Placed by its load-order rules') : tr('Needed by {name}', { name: e?.requiredBy ?? '' })}</span>
                  {needs.length > 0 && <><span>{tr('Needed by')}</span><span>{needs.map((k) => nameOf(data.catalog, data.index, k)).join(', ')}</span></>}
                  {(e?.pack || o.own) && <><span>{tr('File')}</span><span className="file">{e?.pack ?? (installed.get(o.key) ?? []).map((x) => x.file).join(', ')}</span></>}
                  <span>{tr('State')}</span><span className={!on ? '' : isInstalled && !oldOf(o.key) && !stopCopiesOf(o.key).length ? 'ok-text' : 'warn-text'}>{!on ? tr('Switched off') : stopCopiesOf(o.key).length ? tr('Installed, but an old copy loads') : oldOf(o.key) ? tr('Installed, does not start since 9.0') : repairedOf(o.key).length ? fixAt(repairedOf(o.key)) ? tr('Installed, repaired') : tr('Installed, repaired for 9.0') : isInstalled ? tr('Installed') : goneMod(o.key) ? tr('Nobody can get it any more') : tr('Not installed')}</span>
                </div>
                {on && story && o.key === story.target && storyAt(o.key) && (
                  <SideStory story={story} now={storyAt(o.key)!} onPick={(with_) => {
                    const next = withStory(profile, story, with_)
                    // "Played as Miao Ying" says whom an imported list plays: its patch has nothing to ask.
                    onChange(with_ ? { ...next, ...(loose ? { playAs: [story.plays], playAsChosen: true } : {}) } : withoutPlaces(next))
                    if (with_ && [story.mod, story.of].some((x) => missingPacks(x, undefined, installed.get(`mod:${x.id}`) ?? []).length)) goTo('install')
                  }} />
                )}
                {on && m && (() => {
                  const part = partOf(o.key)
                  return part && <SideWhole {...part} onAsk={askPlaysAs} onPick={(only) => {
                    loadOnly(o.key, only)
                    if (!only && missingPacks(m, undefined, installed.get(o.key) ?? []).length) goTo('install')
                  }} />
                })()}
                {on && !locked && m && hasFileChoices(m) && !partOf(o.key)?.only && (
                  <SideFiles mod={m} pick={pickOf(o.key, m)} loaded={loadedFiles(o.key)} fixed={!!e?.fixed} held={e?.exact?.length ? { files: e.exact, by: needs.map((k) => nameOf(data.catalog, data.index, k)).join(', ') } : undefined} keys={loadedKeys} characters={[...preset.playAs, ...(profile.playAs ?? [])]}
                    installed={onPc(m)}
                    onPick={(pick, get) => {
                      // The last file of a mod that is nothing but optional ones: without it the mod is off.
                      if (!pick.files.length && m.packs.every((p) => p.optional)) return switchOne(o.key)
                      onChange(withPick(profile, o.key, e?.fixed ? { ...pick, variants: {} } : pick))
                      if (get) goTo('install')
                    }} />
                )}
                {on && !locked && oldOf(o.key) && (
                  <div className="side-repair">
                    <p className="small muted">{oldOf(o.key)!.state === 'repairable'
                      ? oldOf(o.key)!.packs.some((p) => p.recipe?.by) ? tr('The game stops with it as it is.') : oldOf(o.key)!.packs.some((p) => p.recipe) ? tr('The app has a tested repair for it and puts it together from your own copy.')
                        : tr('One of its data tables has the old format. The app can write it again from your own copy.')
                      : oldOf(o.key)!.again ? tr('The app’s repair is made for the files on the Workshop. Yours are different: changed on this PC, copied from elsewhere or not up to date. Downloaded again, the mod can be repaired.')
                      : tr('One of its data tables has the old format, and more is wrong with it. It needs an update by its author.')}</p>
                    {oldOf(o.key)!.again && <button className="primary" disabled={loadingAgain} onClick={() => void downloadAgain([oldOf(o.key)!])}>{tr('Download it again')}</button>}
                    {oldOf(o.key)!.state === 'repairable' && fixAt(oldOf(o.key)!.packs) && <CommunityFixNote {...fixAt(oldOf(o.key)!.packs)!} />}
                    {oldOf(o.key)!.state === 'repairable' && <button className="primary" onClick={() => void repair(oldOf(o.key)!.packs, true)}>{fixAt(oldOf(o.key)!.packs) ? tr('Repair it') : tr('Repair for 9.0')}</button>}
                  </div>
                )}
                {on && !locked && fixFor(o.key).length > 0 && (
                  <div className="side-repair">
                    <p className="small muted">{tr('There is a fix for this mod.')}</p>
                    <CommunityFixNote {...fixAt(fixFor(o.key))!} />
                    <button className="btn" onClick={() => void repair(fixFor(o.key), true)}>{tr('Use this fix')}</button>
                  </div>
                )}
                {on && !locked && repairedOf(o.key).length > 0 && (
                  <div className="side-repair">
                    <p className="small muted">
                      {repairedOf(o.key)[0].recipe && !fixAt(repairedOf(o.key)) && <>{tr('Repaired with the author’s permission and tested with game {version}.', { version: repairedOf(o.key)[0].recipe!.game })} </>}
                      {tr('The repair goes away by itself once its author updates the mod.')}
                    </p>
                    {fixAt(repairedOf(o.key)) && <CommunityFixNote {...fixAt(repairedOf(o.key))!} />}
                    <button className="btn" onClick={() => void repair(repairedOf(o.key), false)}>{tr('Undo the repair')}</button>
                  </div>
                )}
                <div className="btns">
                  {movedNow.includes(o.key) && <button className="btn" title={tr('Back to the place the app recommends')} onClick={() => putBack(o.key)}>↺ {tr('Put back')}</button>}
                  {!locked && <button className="btn" onClick={() => switchOne(o.key)}>{on ? tr('Switch off') : tr('Switch on')}</button>}
                  {!locked && <button className="btn ghost out" onClick={() => askTakeOut(o.key)}>{tr('Remove from this playset')}</button>}
                </div>
                {!locked && o.own && (
                  <div className="side-own">
                    {o.own.pinned && <button className="link" title={tr('Let the app place it again')} onClick={() => unpin(o.key)}>{tr('auto')}</button>}
                    <button className="link" title={tr('Suggest this mod and its place to the catalog')} onClick={() => share(o)}>{tr('share')}</button>
                  </div>
                )}
              </aside>
            )
          })()}
          </div>
          <h3>{tr('Overlaps in this load order')}</h3>
          <ConflictList
            paths={[...new Set(placeApart(order.flatMap((o) => o.paths.map((path) => ({ key: o.key, file: path.split(/[\\/]/).pop()!, path }))), listed, profile.moved).map((x) => x.path))]}
            orderNote={tr("Where two packs have the same file, the game uses the higher one's.")}
          />
          <p className="step-next">
            <button className="btn primary big play" onClick={() => { saveToLoad.current = undefined; void play() }} disabled={!data.scan?.gamePath}>▶ {tr('PLAY')}</button>
          </p>
        </section>
      )}
    </div>
  )
}

/** The number of a mod in the load order, being typed: Enter moves the mod there, Esc or leaving the field leaves it. */
function PlaceField({ now, max, onDone, onLeave }: { now: number; max: number; onDone: (typed: string | null) => void; onLeave: () => void }) {
  const [value, setValue] = useState(String(now))
  return (
    <>
      <input className="place-field" value={value} inputMode="numeric" maxLength={4} autoFocus aria-label={tr('Position')}
        onFocus={(ev) => ev.currentTarget.select()}
        onChange={(ev) => setValue(ev.target.value.replace(/\D/g, ''))}
        onKeyDown={(ev) => {
          if (ev.key !== 'Enter' && ev.key !== 'Escape') return
          ev.preventDefault()
          ev.stopPropagation()
          onDone(ev.key === 'Enter' ? value : null)
        }}
        onBlur={onLeave} />
      <span className="place-tip">{tr('Position')} <b>1–{max}</b> · Enter</span>
    </>
  )
}

/** Above the load order: how many mods the player took out of the playset, and the list that puts them back. */
function TakenOut({ keys, nameOf: name, onBack }: { keys: string[]; nameOf(key: string): string; onBack(keys: string[]): void }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  useEscape(() => setOpen(false), open)
  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [open])
  return (
    <span className="taken-out" ref={box}>
      <span className="muted">{tn(keys.length, '{n} taken out', '{n} taken out')}</span>{' '}
      <button className="link" aria-expanded={open} onClick={() => setOpen(!open)}>{tr('Put back…')} ▾</button>
      {open && (
        <span className="taken-pop">
          <span className="list">
            {keys.map((k) => <span className="r" key={k}><span>{name(k)}</span><button className="link" onClick={() => onBack([k])}>{tr('put back')}</button></span>)}
          </span>
          {keys.length > 1 && <span className="all"><button className="link" onClick={() => onBack(keys)}>{tr('Put all back')}</button></span>}
        </span>
      )}
    </span>
  )
}
