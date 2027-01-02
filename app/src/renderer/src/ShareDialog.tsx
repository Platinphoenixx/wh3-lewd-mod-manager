import { useEffect, useMemo, useState } from 'react'
import { activeProfile, emptyProfile, everythingOn, isLoose, resolveProfile, templateOf, type Profile } from '@shared/profile'
import { sortProfiles, usedLabel } from '@shared/profileSort'
import { farFromNotes, setupFromProfile, subjectOf, subjectsOf } from '@shared/setups'
import { isOwnKey, ownKeyOf, type FactsReport } from '@shared/own'
import { matchInstalled } from '@shared/match'
import { presetForProfile } from '@shared/authors'
import { useData } from './data'
import { useEscape } from './escape'
import { bigImages, playsetMods } from './ModCover'
import { Pic, subjectPictures } from './Start'
import { t, tn } from './i18n'

/** A small collection has at most this many mods; a longer list is a playset for a character. */
const COLLECTION_MAX = 40

/** A playset still called "New playset" or after the file it was imported from has no name yet: the player gives it one in the dialog. */
const nameFor = (p: Profile): string => (/^Imported: /.test(p.name) || /^\d*$/.test(p.name.replace(t('New playset'), '').trim()) ? '' : p.name)

/**
 * Shares a profile as a setup other players can install from Play (relay /setup). Only the mod list with its load
 * order, the template it builds on, the game version and what the player writes here are sent. A list of catalog
 * mods appears after the next daily catalog update; one with own mods too, marked as not reviewed until a maintainer looked at them.
 * Without a given playset the player picks one of theirs by its picture, the one used last first (mocks/cp2). What the app
 * finds out itself – what kind it is, what it builds on – waits under More options; a list of no character asks for both.
 */
export function ShareDialog({ profile: given, presetIds, onClose }: { profile?: Profile; presetIds?: string[]; onClose(): void }) {
  useEscape(onClose)
  const data = useData()
  const [profiles, setProfiles] = useState<Profile[]>(given ? [given] : [])
  const [ready, setReady] = useState(!!given)
  const [allShown, setAllShown] = useState(false)
  const [more, setMore] = useState(false)
  const [id, setId] = useState(given?.id ?? '')
  // The name the player gave last time they shared (kept on this PC only).
  const [shownAs, setShownAs] = useState(() => localStorage.getItem('shareName') ?? '')
  const [far, setFar] = useState('')
  const [notes, setNotes] = useState('')
  const [name, setName] = useState(given ? nameFor(given) : '')
  const [busy, setBusy] = useState(false)
  // A mod author shares as themselves (mocks/f1): shown first on the character's page, theirs to change later.
  const me = data.author?.ok ? data.author.author : undefined
  const [asAuthor, setAsAuthor] = useState(true)
  const [done, setDone] = useState<string | null>(null)

  // The player's own playsets with at least two mods (a friend's followed list is not theirs to share), the one used last
  // first; opened from a character's page only that character's.
  const used = useMemo(() => { try { return JSON.parse(localStorage.getItem('profileUsed') ?? '{}') as Record<string, string> } catch { return {} } }, [])
  const sizeOf = (p: Profile) => {
    const base = templateOf(data.catalog, p.presetId)
    return base ? resolveProfile(data.catalog, data.index, presetForProfile(base, p).preset, p).entries.length + p.extras.filter(isOwnKey).length : 0
  }
  useEffect(() => {
    if (given) return
    void window.api.listProfiles().then((list) => {
      const mine = sortProfiles(list.filter((p) => !p.friend && (!presetIds || subjectOf(subjects, p)?.presets.some((x) => presetIds.includes(x.id)))), 'used', used, []).map((p) => activeProfile(p)).filter((p) => sizeOf(p) > 1)
      setProfiles(mine)
      setReady(true)
      if (mine[0]) { setId(mine[0].id); setName(nameFor(mine[0])) }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [given, presetIds?.join('|')])
  const pick = (p: Profile) => { setId(p.id); setName(nameFor(p)); setBaseId(''); setSubjectKey(''); setPicked(null) }
  const build = () => {
    void window.api.listProfiles().then(async (list) => {
      const p = emptyProfile(t('New playset'), list.map((x) => x.name))
      await window.api.saveProfile(p)
      onClose()
      data.openProfile({ profile: p.id })
    })
  }

  const profile = profiles.find((p) => p.id === id)
  const base = profile && templateOf(data.catalog, profile.presetId)
  const preset = profile && base && presetForProfile(base, profile).preset
  // A playset for a character, or a small collection: a few mods that belong together, for any playset (Community →
  // Collections). One that started empty is a collection unless its player says otherwise.
  // (A list on a template for nobody – one that was taken back – says whom it is for like one on no template.)
  const loose = !!preset && (isLoose(preset) || (!!preset.retired && !preset.playAs.length))
  const modCount = useMemo(() => {
    if (!profile || !preset) return 0
    const played = activeProfile(profile) // what is shared, the mods the catalog does not know included
    return resolveProfile(data.catalog, data.index, preset, played).entries.length + played.extras.filter(isOwnKey).length
  }, [profile, preset, data])
  const small = modCount <= COLLECTION_MAX
  const [picked, setPicked] = useState<'playset' | 'collection' | null>(null)
  const kind = picked ?? (loose && small && !profile?.playAs?.length ? 'collection' : 'playset')
  // What it builds on: the playset's own template (''), another template, or nothing – a list of its own, then shown
  // for the character or theme the player picks.
  const OWN = '__own'
  const subjects = useMemo(() => subjectsOf(data.catalog, data.index).filter((x) => x.depth !== 'none'), [data.catalog, data.index])
  const templates = useMemo(() => data.catalog.presets.filter((p) => p.origin !== 'community' && !p.retired), [data.catalog])
  const [baseId, setBaseId] = useState('')
  const [subjectKey, setSubjectKey] = useState('')
  const chosen = baseId === OWN || (loose && !baseId) ? null : baseId ? templates.find((p) => p.id === baseId) ?? preset : preset
  // For a playset of no character: the one most of its mods are for; none of them says so = the player picks.
  const guess = useMemo(() => {
    if (!loose || !profile) return undefined
    const of = (k: string) => (k.startsWith('mod:') ? data.index.mods.get(k.slice(4))?.playAs ?? [] : []).map((c) => c.character)
    const count = (s: (typeof subjects)[number]) => profile.extras.filter((k) => of(k).some((c) => s.characters.includes(c))).length
    const best = subjects.map((s) => ({ s, n: count(s) })).sort((a, b) => b.n - a.n)[0]
    return best?.n ? best.s : undefined
  }, [loose, profile, subjects, data.index])
  const ownSubject = subjects.find((x) => x.key === subjectKey) ?? (profile && subjectOf(subjects, profile)) ?? (loose ? guess : subjects[0])
  // Mods the catalog does not know stand where the load order shows them: their place follows from the packs on this PC.
  const onDisk = useMemo(() => {
    const m = new Map<string, string[]>()
    if (!data.scan) return m
    const { known, unknown } = matchInstalled(data.index, data.scan.packs)
    for (const [k, packs] of known) m.set(k, packs.map((p) => p.path))
    for (const p of unknown) m.set(ownKeyOf(p), [...(m.get(ownKeyOf(p)) ?? []), p.path])
    return m
  }, [data.scan, data.index])
  const hasOwn = !!profile?.extras.some(isOwnKey)
  const needed = useMemo(() => {
    if (!profile || !preset || !hasOwn) return ''
    const keys = [...resolveProfile(data.catalog, data.index, preset, everythingOn(profile)).entries.map((e) => e.key), ...profile.extras.filter(isOwnKey)]
    return [...new Set(keys.flatMap((k) => onDisk.get(k) ?? []))].sort().join('\n')
  }, [profile, preset, hasOwn, onDisk, data.catalog, data.index])
  const [read, setRead] = useState<{ of: string; facts: FactsReport } | null>(null)
  useEffect(() => {
    if (!needed) return
    let live = true
    const done = (facts: FactsReport) => { if (live) setRead({ of: needed, facts }) }
    window.api.packFacts(needed.split('\n')).then(done, () => done({ packs: {}, overlaps: [] }))
    return () => { live = false }
  }, [needed])
  const reading = !!needed && read?.of !== needed
  const setup = useMemo(() => {
    if (!profile || !preset) return null
    const s = setupFromProfile(data.catalog, data.index, preset, profile, {
      name: name.trim(), shownAs: shownAs.trim() || undefined, far: far.trim() || farFromNotes(notes), notes: notes.trim() || undefined,
      game: data.scan?.gameVersion, catalog: data.catalog.generatedAt.slice(0, 10)
    }, { paths: (k) => onDisk.get(k) ?? [], facts: reading || !read ? { packs: {}, overlaps: [] } : read.facts })
    if (kind === 'collection') return { ...s, kind, base: undefined, playAs: [], theme: undefined, far: undefined }
    if (chosen === preset) return s
    if (chosen) return { ...s, base: chosen.id, playAs: profile.playAs ?? chosen.playAs, theme: chosen.theme }
    return { ...s, base: undefined, playAs: ownSubject?.characters ?? s.playAs, theme: ownSubject?.kind === 'theme' ? ownSubject.name : undefined }
  }, [profile, preset, kind, chosen, ownSubject, name, shownAs, far, notes, data, onDisk, read, reading])
  // Compared by mod (or external) id with the chosen template: what the player added and left out.
  const diff = useMemo(() => {
    if (!setup || !chosen) return null
    const mine = new Set(setup.entries.map((e) => e.mod))
    const base = new Set(chosen.entries.map((e) => (e.target ? Object.values(e.target)[0] : e.pack)))
    return { added: [...mine].filter((x) => !base.has(x!)).length, dropped: [...base].filter((x) => !mine.has(x)).length }
  }, [setup, chosen])

  const send = async () => {
    if (!setup) return
    setBusy(true)
    const r = await window.api.sendSetup(setup, { asAuthor: !!me && asAuthor })
    // Remembered for "Your shared setups" (Community): votes, players who use it, changing its words later.
    if (r.ok && r.id) {
      try { if (!(me && asAuthor)) localStorage.setItem('shareName', shownAs.trim()) } catch { /* only for this session */ }
      const mine = await window.api.listShared()
      await window.api.saveShared([...mine, { id: r.id, name: setup.name, shownAs: setup.shownAs, far: setup.far, notes: setup.notes, ...(setup.kind ? { kind: setup.kind } : {}), at: new Date().toISOString() }])
    }
    setBusy(false)
    setDone(r.ok ? `${r.message} ${kind === 'collection' ? t('You find it under Community → Collections.') : t('You find it under Community → Your shared setups.')}` : r.message)
  }

  // A list of no character says itself what it is and for whom; for the others the app knows (More options).
  const own = kind === 'playset' && (baseId === OWN || (loose && !baseId))
  const kindChoice = (
    <div>{t('What is it?')}
      <div className="share-kind">
        <button type="button" className={kind === 'playset' ? 'on' : ''} onClick={() => setPicked('playset')}>
          <b>{t('A playset for a character')}</b><small>{t("Players find it on the character's page. Their votes decide its place.")}</small>
        </button>
        <button type="button" className={kind === 'collection' ? 'on' : ''} disabled={!small} onClick={() => setPicked('collection')}>
          <b>{t('A small collection')}</b><small>{small ? t('A few mods that belong together, for any playset. Shown under Community → Collections.') : t('For up to {n} mods; this playset has {m}.', { n: COLLECTION_MAX, m: modCount })}</small>
        </button>
      </div>
    </div>
  )
  const whoChoice = (
    <label>{t('Who do you play?')}
      <select value={ownSubject?.key ?? ''} onChange={(e) => setSubjectKey(e.target.value)}>
        {!ownSubject && <option value="">{t('Choose…')}</option>}
        {subjects.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}
      </select>
      <span className="small muted">{t('Players find it on that page.')}</span>
    </label>
  )
  const picOf = (p: Profile): { urls: string[]; first?: boolean } => {
    const s = subjectOf(subjects, p)
    if (s) { const urls = subjectPictures(data, s); return { urls, first: urls.chosen } }
    const base = templateOf(data.catalog, p.presetId)
    return { urls: base ? bigImages(playsetMods(data.index.mods, base, p)) : [] }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal share" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose}>×</button>
        <h2>{!given ? t('Share a playset') : kind === 'collection' ? t('Share this collection') : t('Share this setup')}</h2>
        {done ? (
          <>
            <p className="callout">{done}</p>
            <button onClick={onClose}>{t('Close')}</button>
          </>
        ) : !ready ? null : !profiles.length ? (
          <>
            <p>{t('You have no playset for this yet. Make one on the start page or import your list, play it, then share it.')}</p>
            <div className="form-actions"><button className="primary" onClick={build}>+ {t('Build a new one')}</button><button onClick={onClose}>{t('Close')}</button></div>
          </>
        ) : (
          <div className="form">
            {!given && (
              <div>
                <p className="share-lead">{t('Pick one of yours. The app adds the mods and the load order.')}</p>
                <div className="share-cards">
                  {(allShown ? profiles : profiles.slice(0, 3)).map((p) => (
                    <button key={p.id} type="button" className={p.id === id ? 'on' : ''} aria-pressed={p.id === id} onClick={() => pick(p)}>
                      <Pic {...picOf(p)} letter={p.name.slice(0, 1)} />
                      <span className="tx"><b>{p.name}</b><small>{[tn(sizeOf(p), '{n} mod', '{n} mods'), usedLabel(used[p.id] ?? p.updatedAt)].filter(Boolean).join(' · ')}</small></span>
                    </button>
                  ))}
                </div>
                {!allShown && profiles.length > 3 && <a className="share-all" onClick={() => setAllShown(true)}>{t('Show all {n}', { n: profiles.length })}</a>}
              </div>
            )}
            {loose && kindChoice}
            {loose && own && whoChoice}
            <div className="share-two">
              <label>{t('Name of the playset')}<input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></label>
              {!(me && asAuthor) && (
                <label>{t('Your name (optional)')}<input value={shownAs} maxLength={40} placeholder={t('e.g. your Discord or LoversLab name')} onChange={(e) => setShownAs(e.target.value)} /></label>
              )}
            </div>
            {me && (
              <label className="check">
                <input type="checkbox" checked={asAuthor} onChange={(e) => setAsAuthor(e.target.checked)} />
                {kind === 'collection' ? t('Share as {name} ✦ – shown first, and yours to change later', { name: me.names[0] }) : t("Share as {name} ✦ – shown first on the character's page, and yours to change later", { name: me.names[0] })}
              </label>
            )}
            <label>{t('What makes it good? (optional)')}<textarea rows={2} value={notes} maxLength={1000} placeholder={t('e.g. Played to turn 100, all stages work (no links)')} onChange={(e) => setNotes(e.target.value)} /></label>
            {more && (
              <div className="share-more">
                {!loose && kindChoice}
                {kind === 'playset' && <label>{t('Based on')}
                  <select value={baseId || (loose ? OWN : '')} onChange={(e) => setBaseId(e.target.value)}>
                    {preset && !loose && <option value="">{preset.name} {t('(its template)')}</option>}
                    <option value={OWN}>{t('Nothing – a list of my own')}</option>
                    <optgroup label={t('Other templates')}>
                      {templates.filter((p) => p.id !== preset?.id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </optgroup>
                  </select>
                </label>}
                {!loose && own && whoChoice}
                {kind === 'playset' && <label>{t('How far did you play?')}<input value={far} maxLength={120} placeholder={t('e.g. turn 160, corruption stage 7')} onChange={(e) => setFar(e.target.value)} /></label>}
                {setup && (
                  <p className="share-sum">
                    {kind === 'collection' ? <><b>{modCount}</b> {t('mods')}</> : chosen ? <>{t('based on')} <b>{chosen.name}</b> · <b>+ {diff?.added ?? 0}</b> {t('mods')} · <b>− {diff?.dropped ?? 0}</b> {t('left out')}</>
                      : <><b>{setup.entries.length}</b> {t('packs')} · {t('a list of its own for {who}', { who: ownSubject?.name ?? '' })}</>} {' '}
                    · <b>{setup.own.length}</b> {t('own mods')}{setup.game ? <> · {t('game')} <b>{setup.game}</b></> : null}
                  </p>
                )}
              </div>
            )}
            <p className="small muted">
              {kind === 'collection' ? t('Sent: the mod list in its load order, the game version and what you wrote here. Not sent: your Steam or PC name, folders, your other playsets.') : t('Sent: the mod list in its load order, the list it is based on, the game version and what you wrote here. Not sent: your Steam or PC name, folders, your other playsets.')}{' '}
              {setup?.own.length ? t('Your own mods go by pack name only. It shows up within a day, marked "not reviewed" until a maintainer checks them.') : t('It shows up within a day.')}{' '}
              <a onClick={() => setMore(!more)}>{more ? t('Fewer options') : t('More options')}</a>
            </p>
            <div className="form-actions share-acts">
              {!given && <a onClick={build}>+ {t('Build a new one')}</a>}
              <button onClick={onClose}>{t('Cancel')}</button>
              <button className="primary" disabled={!setup || !name.trim() || busy || reading || (kind === 'playset' && !chosen && !ownSubject)} onClick={() => void send()}>{busy ? t('Sending…') : t('Share')}</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
