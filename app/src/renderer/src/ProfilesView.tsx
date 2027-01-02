import { useCallback, useEffect, useMemo, useState } from 'react'
import Markdown from 'react-markdown'
import type { CampaignGuide, Preset } from '@catalog/schema'
import { presetStatus, type PresetEntryStatus } from '@shared/match'
import { activeProfile, emptyProfile, isLoose, resolveProfile, templateOf, type Profile } from '@shared/profile'
import { isOwnKey } from '@shared/own'
import { resolveTarget, useData } from './data'
import { ModCover, playsetMods } from './ModCover'
import { ProfileEditor } from './ProfileEditor'
import { ImportDialog } from './ImportDialog'
import { AddCollection, PLAYSETS_CHANGED } from './ModActions'
import { MadeBy, worksOf } from './Creators'
import { ManagedBy } from './Author'
import { presetForProfile } from '@shared/authors'
import { sharedBy } from '@shared/setups'
import { useNavState } from './nav'
import { moveProfile, sortProfiles, usedLabel, type ProfileSort } from '@shared/profileSort'
import { warpChange } from './warp'
import { t, tn } from './i18n'

/** KPW's guide for the characters of a preset (guides name characters loosely, e.g. "Miao"). */
export function guideFor(guides: CampaignGuide[], preset: Preset): CampaignGuide | undefined {
  const names = preset.playAs.map((c) => c.toLowerCase().replace(/[^a-z]/g, ''))
  return guides.find((g) => {
    const gn = g.character.toLowerCase().replace(/[^a-z/]/g, '')
    return names.some((n) => gn.includes(n.slice(0, 4)))
  })
}

const stateLabel = (state: PresetEntryStatus['state']): string => ({
  installed: t('installed'),
  missing: t('missing'),
  'other-version': t('other version')
})[state]

function EntryRow({ e, pos }: { e: PresetEntryStatus; pos: number }) {
  const data = useData()
  const target = e.target ? resolveTarget(data, e.target) : null
  const name = target?.kind === 'mod' ? target.mod.name : target?.kind === 'external' ? target.ext.name : e.pack
  return (
    <tr className={`state-${e.state}`}>
      <td className="num">{pos}</td>
      <td>
        {target?.kind === 'mod' ? <a onClick={() => data.openMod(target.mod.id)}>{name}</a> : name}
        <div className="small muted">{e.pack}</div>
      </td>
      <td>{e.from === 'steam' ? 'Steam' : t('Download')}</td>
      <td className="state">
        {stateLabel(e.state)}
        {e.found && <div className="small muted">{e.found.file} ({e.found.source})</div>}
      </td>
    </tr>
  )
}

function PresetDetail({ preset }: { preset: Preset }) {
  const data = useData()
  const status = useMemo(
    () => (data.scan ? presetStatus(data.index, preset, data.scan.packs) : null),
    [data.scan, data.index, preset]
  )
  const guide = guideFor(data.catalog.campaignGuides, preset)
  const covers = presetCover(data, preset).slice(0, preset.coverMods?.length || 3)
  const counts = status?.reduce<Record<string, number>>((acc, s) => ({ ...acc, [s.state]: (acc[s.state] ?? 0) + 1 }), {})

  return (
    <div className="preset-detail">
      <div className="hero">
        {covers.map((m) => <ModCover key={m.id} mods={[m]} onClick={() => data.openMod(m.id)} />)}
      </div>
      <h2>{preset.name}</h2>
      <p className="small muted">{preset.kind === 'collection' ? t('A few mods that belong together, shared by a player. Add them to a playset, or start one with them.') : originNote(groupOf(preset))}</p>
      <div className="badges">
        <span className={`badge origin-${preset.origin}`}>{preset.kind === 'collection' ? t('Small collection') : originTitle(groupOf(preset))}</span>
        {preset.kind !== 'collection' && <span className={`badge phase-${preset.phase}`}>{preset.phase === 'any' ? t('whole campaign') : preset.phase === 'early' ? t('early game') : t('late game')}</span>}
        <span className="badge">{tn(preset.entries.length, '{n} mod', '{n} mods')}</span>
        {guide?.campaigns?.map((c) => <span key={c} className="badge">{c}</span>)}
      </div>
      {preset.phaseNote && <p className="callout">{preset.phaseNote}</p>}
      {preset.modernized && preset.modernized.length > 0 && (
        <details className="callout ok">
          <summary>{tn(preset.modernized.length, 'Updated to the newest versions ({n} change)', 'Updated to the newest versions ({n} changes)')}</summary>
          <ul className="small">
            {preset.modernized.map((m) => (
              <li key={m.from}>
                <code>{m.from}</code> → {m.to === 'removed' ? <em>{t('removed')}</em> : <code>{m.to}</code>}
                {m.note && <div className="muted">{m.note}</div>}
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="markdown"><Markdown>{preset.description ?? ''}</Markdown></div>
      {preset.highlights && <ul>{preset.highlights.map((h) => <li key={h}>{h}</li>)}</ul>}

      <MadeBy preset={preset} works={worksOf(data, preset.entries.flatMap((e) => (e.target ? [e.target] : [])))} />

      {guide && guide.dlc?.length > 0 && (
        <section>
          <h3>{t('Required DLC')}</h3>
          <ul>{guide.dlc.map((d) => <li key={d.name}>{d.name}{d.why ? <span className="muted">: {d.why}</span> : null}</li>)}</ul>
        </section>
      )}

      <section>
        <h3>{t('Mod list (top wins)')}</h3>
        {counts && (
          <p className="small">
            {t('{installed} installed · {other} other version · {missing} missing', { installed: counts.installed ?? 0, other: counts['other-version'] ?? 0, missing: counts.missing ?? 0 })}
          </p>
        )}
        <table className="entries">
          <tbody>
            {(status ?? preset.entries.map((e) => ({ ...e, state: 'missing' as const }))).map((e, i) => (
              <EntryRow key={e.pack + i} e={e} pos={i + 1} />
            ))}
          </tbody>
        </table>
        <p className="small muted">
          {t('Source: {name}', { name: [preset.source.author, preset.source.file].filter(Boolean).join(', ') })}
        </p>
        {preset.managedBy?.length ? <p><ManagedBy preset={preset} /></p> : null}
      </section>
    </div>
  )
}

/** The official list of a campaign's author is no list of the players'. */
type Group = Preset['origin'] | 'official'
const groupOf = (p: Preset): Group => (p.official ? 'official' : p.origin ?? 'tested')

const originTitle = (o: Group): string => ({
  official: t("Official lists of the campaigns' authors"),
  tested: t('Tested by the community'),
  guide: t('Community guides'),
  derived: t('From mod pages'),
  community: t('Shared by players'),
  vanilla: t("Lords in the game's own campaign")
})[o]

const originNote = (o: Group): string => ({
  official: t('The list of the author whose campaign it is, in the order they play it.'),
  tested: t('A full list someone played with. The load order is tested.'),
  guide: t("A community guide's list. The order follows the guide and is not tested as a whole."),
  derived: t('Built from the mod page: the mod and everything it requires.'),
  community: t('Shared by a player, in the order they played it.'),
  vanilla: t('This lord needs no mod. The editor suggests looks and add-ons that fit.')
})[o]

/** Cover mods first, then the preset's own entries, so every template gets a picture; a playset of no character shows its mods. */
const presetCover = (data: ReturnType<typeof useData>, p: Preset, profile?: Profile) => playsetMods(data.index.mods, p, profile)

/** The last openProfile request the Profiles tab followed (data.focus.at). */
let focusSeen = 0

/** The profile the player had open last, per PC: the Profiles tab opens it again instead of the first in the list. */
const LAST_PROFILE = 'lastProfile'
function lastProfile(): string | null {
  try { return localStorage.getItem(LAST_PROFILE) } catch { return null }
}
function rememberProfile(id: string): void {
  try { localStorage.setItem(LAST_PROFILE, id) } catch { /* then the first profile opens */ }
}

/** Per PC: how the own profiles are sorted, when each was opened last, and the player's own order (dragged). */
function readStored<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key)
    return v ? (JSON.parse(v) as T) : fallback
  } catch {
    return fallback
  }
}
function store(key: string, value: unknown): void {
  try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* only for this session then */ }
}

export function ProfilesView() {
  const data = useData()
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [selected, setSelected] = useNavState<{ kind: 'profile' | 'preset'; id: string } | null>('profiles.selected', null)
  const [importing, setImporting] = useState(false)
  const [sortBy, setSortBy] = useState<ProfileSort>(() => readStored<ProfileSort>('profileSort', 'used'))
  const [used, setUsed] = useState<Record<string, string>>(() => readStored('profileUsed', {}))
  const [order, setOrder] = useState<string[]>(() => readStored('profileOrder', []))
  const [dragging, setDragging] = useState<string | null>(null)
  const sorted = useMemo(() => sortProfiles(profiles, sortBy, used, order), [profiles, sortBy, used, order])
  const changeSort = (how: ProfileSort) => {
    setSortBy(how)
    store('profileSort', how)
    // "Your order" starts from the order the player sees now.
    if (how === 'own' && !order.length) {
      const ids = sorted.map((x) => x.id)
      setOrder(ids)
      store('profileOrder', ids)
    }
  }
  const drop = (onto: string) => {
    if (!dragging) return
    const ids = moveProfile(sorted.map((x) => x.id), dragging, onto)
    setOrder(ids)
    store('profileOrder', ids)
    setDragging(null)
  }

  useEffect(() => {
    window.api.listProfiles().then((list) => {
      setProfiles(list)
      // A profile or template opened from Play comes first.
      // Only a new request counts: going back to this tab keeps the profile the player had open then.
      const f = data.focus && data.focus.at !== focusSeen ? data.focus : null
      if (f) focusSeen = f.at
      const wanted = f?.profile && list.some((p) => p.id === f.profile) ? { kind: 'profile' as const, id: f.profile }
        : f?.preset ? { kind: 'preset' as const, id: f.preset } : null
      // Opening the tab picks a profile by itself; that is no step of its own for the back button.
      // Otherwise the profile the player had open last (also after a restart), else the first one.
      const last = lastProfile()
      const fallback = last && list.some((p) => p.id === last) ? { kind: 'profile' as const, id: last }
        : list[0] ? { kind: 'profile' as const, id: list[0].id } : data.catalog.presets[0] && { kind: 'preset' as const, id: data.catalog.presets[0].id }
      setSelected((s) => wanted ?? s ?? fallback, wanted ? undefined : { replace: true })
    })
  }, [data.catalog, data.focus])

  useEffect(() => {
    if (selected?.kind !== 'profile') return
    rememberProfile(selected.id)
    // Opening a profile counts as using it; the list re-sorts only on the next visit, so the row does not jump away.
    const all = { ...readStored<Record<string, string>>('profileUsed', {}), [selected.id]: new Date().toISOString() }
    store('profileUsed', all)
  }, [selected])
  useEffect(() => { setUsed(readStored('profileUsed', {})) }, [profiles.length])

  // "Add to playset" on a mod's page or a collection saves past this view.
  useEffect(() => {
    const read = () => void window.api.listProfiles().then(setProfiles)
    window.addEventListener(PLAYSETS_CHANGED, read)
    return () => window.removeEventListener(PLAYSETS_CHANGED, read)
  }, [])

  // Saving on every change keeps profiles safe; the editor calls this per toggle.
  const save = useCallback((p: Profile) => {
    setProfiles((list) => { const was = list.find((x) => x.id === p.id); if (was !== p) queueMicrotask(() => warpChange(was, p)); return list.map((x) => (x.id === p.id ? p : x)) })
    void window.api.saveProfile(p)
  }, [])

  const create = (preset: Preset) => {
    const now = new Date().toISOString()
    const p: Profile = { id: crypto.randomUUID(), name: preset.kind === 'collection' ? preset.name : `My ${preset.name}`, presetId: preset.id, extras: [], removed: [], createdAt: now, updatedAt: now }
    void window.api.saveProfile(p).then(setProfiles)
    if (preset.kind === 'collection') void window.api.sendUse(preset.id)
    setSelected({ kind: 'profile', id: p.id })
  }

  const createEmpty = () => {
    const p = emptyProfile(t('New playset'), profiles.map((x) => x.name))
    void window.api.saveProfile(p).then(setProfiles)
    setSelected({ kind: 'profile', id: p.id })
  }

  const remove = (id: string) => {
    void window.api.deleteProfile(id).then(setProfiles)
    setSelected(null)
  }

  const profile = selected?.kind === 'profile' ? profiles.find((p) => p.id === selected.id) : undefined
  const preset =
    selected?.kind === 'preset'
      ? templateOf(data.catalog, selected.id)
      : profile && (() => {
        // A profile plays its playset as it was before a change of its makers it has not taken over yet.
        const base = templateOf(data.catalog, profile.presetId)
        return base && presetForProfile(base, profile).preset
      })()

  const item = (key: string, on: boolean, cover: Parameters<typeof ModCover>[0]['mods'], name: string, sub: string, onClick: () => void, drag?: { id: string }) => (
    <div key={key} className={`roster-item${on ? ' on' : ''}${drag && dragging === drag.id ? ' dragging' : ''}`} onClick={onClick}
      draggable={!!drag && sortBy === 'own'} onDragStart={() => drag && setDragging(drag.id)} onDragEnd={() => setDragging(null)}
      onDragOver={(e) => { if (dragging && drag) e.preventDefault() }} onDrop={(e) => { if (drag) { e.preventDefault(); drop(drag.id) } }}>
      <span className="ph"><ModCover mods={cover} placeholder={name.slice(0, 1)} /></span>
      <span className="tx"><b>{name}</b><small>{sub}</small></span>
    </div>
  )
  return (
    <div className="camp playsets">
      <aside className="roster">
        <div className="roster-head">
          <h2>{t('Playsets')}</h2>
          <div className="roster-new">
            <button className="btn" title={t('A playset with nothing in it, for the mods you pick')} onClick={createEmpty}>+ {t('Empty playset')}</button>
            <button className="btn ghost" title={t('Import a list from another launcher')} onClick={() => setImporting(true)}>{t('Import a list')}</button>
          </div>
        </div>
        <div className="roster-list">
          <div className="roster-group kicker roster-group-row">
            {t('Yours')}
            {profiles.length > 1 && (
              <select className="profile-sort" value={sortBy} title={t('Sort your playsets')} onChange={(e) => changeSort(e.target.value as ProfileSort)}>
                <option value="used">{t('Last used')}</option>
                <option value="name">{t('Name')}</option>
                <option value="own">{t('Your order')}</option>
              </select>
            )}
          </div>
          {sortBy === 'own' && profiles.length > 1 && <p className="roster-note">{t('Drag a playset to move it.')}</p>}
          {profiles.length === 0 && <p className="roster-note">{t('None yet. Start one on the start page, or take a ready-made one below.')}</p>}
          {sorted.map((pr) => {
            const base = templateOf(data.catalog, pr.presetId)
            // A playset of no character has no "extras": all its mods are the player's.
            const count = base && isLoose(base) ? resolveProfile(data.catalog, data.index, base, activeProfile(pr)).entries.length + activeProfile(pr).extras.filter(isOwnKey).length : null
            const when = sortBy === 'used' ? usedLabel(used[pr.id] ?? pr.updatedAt) : ''
            return item(pr.id, selected?.kind === 'profile' && selected.id === pr.id, base ? presetCover(data, base, pr) : [], pr.name,
              [count === null ? tn(pr.extras.length, '{n} extra', '{n} extras') : count ? tn(count, '{n} mod', '{n} mods') : t('empty'), when].filter(Boolean).join(' · '), () => setSelected({ kind: 'profile', id: pr.id }), { id: pr.id })
          })}
          {(['official', 'tested', 'guide', 'derived', 'community', 'vanilla'] as const).map((origin) => {
            const list = data.catalog.presets.filter((x) => groupOf(x) === origin && !x.retired)
            if (!list.length) return null
            // The small collections stand above the long list of the game's own lords.
            return (
              <div key={origin}>
                {origin === 'vanilla' && !!data.catalog.collections?.length && (
                  <>
                    <div className="roster-group kicker">{t('Small collections')}</div>
                    {data.catalog.collections.map((x) => item(x.id, selected?.kind === 'preset' && selected.id === x.id, presetCover(data, x), x.name, [tn(x.entries.length, '{n} mod', '{n} mods'), sharedBy(data.catalog, x) ? t('by {name}', { name: sharedBy(data.catalog, x)! }) : ''].filter(Boolean).join(' · '), () => setSelected({ kind: 'preset', id: x.id })))}
                  </>
                )}
                <div className="roster-group kicker">{originTitle(origin)}</div>
                {list.map((x) => { const by = sharedBy(data.catalog, x); return item(x.id, selected?.kind === 'preset' && selected.id === x.id, presetCover(data, x), x.name, [tn(x.entries.length, '{n} mod', '{n} mods'), by ? t('by {name}', { name: by }) : ''].filter(Boolean).join(' · '), () => setSelected({ kind: 'preset', id: x.id })) })}
              </div>
            )
          })}
        </div>
        {importing && (
          <ImportDialog
            onClose={() => setImporting(false)}
            onCreate={(pr) => {
              setImporting(false)
              void window.api.saveProfile(pr).then(setProfiles)
              setSelected({ kind: 'profile', id: pr.id })
            }}
          />
        )}
      </aside>
      <div className="content playset-main">
        {profile && preset && <ProfileEditor key={profile.id} profile={profile} preset={preset} cover={presetCover(data, preset, profile)} onChange={save} onDelete={() => remove(profile.id)} />}
        {profile && !preset && <p className="callout warn">{t("This playset's template is no longer in the catalog.")}</p>}
        {selected?.kind === 'preset' && preset && (
          <>
            <div className="use-list">
              {preset.kind === 'collection' ? (
                <>
                  <AddCollection key={preset.id} collection={preset} />
                  <button onClick={() => create(preset)}>{t('New playset with it')}</button>
                </>
              ) : (
                <>
                  <button className="primary" onClick={() => create(preset)}>{t('Use this list')}</button>
                  <span className="small muted">{t('Makes your own copy to change, install and play.')}</span>
                </>
              )}
            </div>
            <PresetDetail preset={preset} />
          </>
        )}
      </div>
    </div>
  )
}
