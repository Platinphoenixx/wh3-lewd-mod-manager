import { useEffect, useMemo, useState } from 'react'
import { isLoose, resolveProfile, templateOf, type Profile } from '@shared/profile'
import { setupFromProfile, subjectsOf } from '@shared/setups'
import { presetForProfile } from '@shared/authors'
import { useData } from './data'
import { useEscape } from './escape'
import { t } from './i18n'

/** A small collection has at most this many mods; a longer list is a playset for a character. */
const COLLECTION_MAX = 40

/**
 * Shares a profile as a setup other players can install from Play (relay /setup). Only the mod list with its load
 * order, the template it builds on, the game version and what the player writes here are sent. A list of catalog
 * mods appears after the next daily catalog update; one with own mods too, marked as not reviewed until a maintainer looked at them.
 */
export function ShareDialog({ profile: given, presetIds, onClose }: { profile?: Profile; presetIds?: string[]; onClose(): void }) {
  useEscape(onClose)
  const data = useData()
  const [profiles, setProfiles] = useState<Profile[]>(given ? [given] : [])
  const [id, setId] = useState(given?.id ?? '')
  // The name the player gave last time they shared (kept on this PC only).
  const [shownAs, setShownAs] = useState(() => localStorage.getItem('shareName') ?? '')
  const [far, setFar] = useState('')
  const [notes, setNotes] = useState('')
  const [name, setName] = useState(given?.name ?? '')
  const [busy, setBusy] = useState(false)
  // A mod author shares as themselves (mocks/f1): shown first on the character's page, theirs to change later.
  const me = data.author?.ok ? data.author.author : undefined
  const [asAuthor, setAsAuthor] = useState(true)
  const [done, setDone] = useState<string | null>(null)

  // Opened from a character's page: the player's profiles for that character.
  useEffect(() => {
    if (given) return
    window.api.listProfiles().then((list) => {
      const mine = list.filter((p) => !presetIds || presetIds.includes(p.presetId))
      setProfiles(mine)
      if (mine[0]) { setId(mine[0].id); setName(mine[0].name) }
    })
  }, [given, presetIds])

  const profile = profiles.find((p) => p.id === id)
  const base = profile && templateOf(data.catalog, profile.presetId)
  const preset = profile && base && presetForProfile(base, profile).preset
  // A playset for a character, or a small collection: a few mods that belong together, for any playset (Community →
  // Collections). One that started empty is a collection unless its player says otherwise.
  const loose = !!preset && isLoose(preset)
  const modCount = useMemo(() => (profile && preset ? resolveProfile(data.catalog, data.index, preset, profile).entries.length : 0), [profile, preset, data])
  const small = modCount <= COLLECTION_MAX
  const [picked, setPicked] = useState<'playset' | 'collection' | null>(null)
  const kind = picked ?? (loose && small ? 'collection' : 'playset')
  // What it builds on: the playset's own template (''), another template, or nothing – a list of its own, then shown
  // for the character or theme the player picks.
  const OWN = '__own'
  const subjects = useMemo(() => subjectsOf(data.catalog, data.index).filter((x) => x.depth !== 'none'), [data.catalog, data.index])
  const templates = useMemo(() => data.catalog.presets.filter((p) => p.origin !== 'community'), [data.catalog])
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
  const ownSubject = subjects.find((x) => x.key === subjectKey) ?? subjects.find((x) => x.presets.some((p) => p.id === profile?.presetId)) ?? (loose ? guess : subjects[0])
  const setup = useMemo(() => {
    if (!profile || !preset) return null
    const s = setupFromProfile(data.catalog, data.index, preset, profile, {
      name: name.trim(), shownAs: shownAs.trim() || undefined, far: far.trim() || undefined, notes: notes.trim() || undefined,
      game: data.scan?.gameVersion, catalog: data.catalog.generatedAt.slice(0, 10)
    })
    if (kind === 'collection') return { ...s, kind, base: undefined, playAs: [], theme: undefined, far: undefined }
    if (chosen === preset) return s
    if (chosen) return { ...s, base: chosen.id, playAs: profile.playAs ?? chosen.playAs, theme: chosen.theme }
    return { ...s, base: undefined, playAs: ownSubject?.characters ?? s.playAs, theme: ownSubject?.kind === 'theme' ? ownSubject.name : undefined }
  }, [profile, preset, kind, chosen, ownSubject, name, shownAs, far, notes, data])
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

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal share" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose}>×</button>
        <h2>{kind === 'collection' ? t('Share this collection') : t('Share this setup')}</h2>
        {done ? (
          <>
            <p className="callout">{done}</p>
            <button onClick={onClose}>{t('Close')}</button>
          </>
        ) : !profiles.length ? (
          <>
            <p>{t('You have no playset for this yet. Make one on the start page or import your list, play it, then share it.')}</p>
            <button onClick={onClose}>{t('Close')}</button>
          </>
        ) : (
          <div className="form">
            {!given && profiles.length > 1 && (
              <label>{t('Playset')}
                <select value={id} onChange={(e) => { setId(e.target.value); setName(profiles.find((p) => p.id === e.target.value)?.name ?? '') }}>
                  {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
            )}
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
            {kind === 'playset' && <label>{t('Based on')}
              <select value={baseId || (loose ? OWN : '')} onChange={(e) => setBaseId(e.target.value)}>
                {preset && !loose && <option value="">{preset.name} {t('(its template)')}</option>}
                <option value={OWN}>{t('Nothing – a list of my own')}</option>
                <optgroup label={t('Other templates')}>
                  {templates.filter((p) => p.id !== preset?.id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </optgroup>
              </select>
            </label>}
            {kind === 'playset' && (baseId === OWN || (loose && !baseId)) && (
              <label>{t('Who do you play?')}
                <select value={ownSubject?.key ?? ''} onChange={(e) => setSubjectKey(e.target.value)}>
                  {!ownSubject && <option value="">{t('Choose…')}</option>}
                  {subjects.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}
                </select>
                <span className="small muted">{t('Players find it on that page.')}</span>
              </label>
            )}
            {setup && (
              <p className="share-sum">
                {kind === 'collection' ? <><b>{modCount}</b> {t('mods')}</> : chosen ? <>{t('based on')} <b>{chosen.name}</b> · <b>+ {diff?.added ?? 0}</b> {t('mods')} · <b>− {diff?.dropped ?? 0}</b> {t('left out')}</>
                  : <><b>{setup.entries.length}</b> {t('packs')} · {t('a list of its own for {who}', { who: ownSubject?.name ?? '' })}</>} {' '}
                · <b>{setup.own.length}</b> {t('own mods')}{setup.game ? <> · {t('game')} <b>{setup.game}</b></> : null}
              </p>
            )}
            <label>{t('Name')}<input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></label>
            {me && (
              <label className="check">
                <input type="checkbox" checked={asAuthor} onChange={(e) => setAsAuthor(e.target.checked)} />
                {kind === 'collection' ? t('Share as {name} ✦ – shown first, and yours to change later', { name: me.names[0] }) : t("Share as {name} ✦ – shown first on the character's page, and yours to change later", { name: me.names[0] })}
              </label>
            )}
            {!(me && asAuthor) && (
              <label>{t('Your name')}<input value={shownAs} maxLength={40} placeholder={t('e.g. your Discord or LoversLab name')} onChange={(e) => setShownAs(e.target.value)} />
                <span className="small muted">{t('Shown as “by …” with the playset. Leave it empty to share anonymously.')}</span>
              </label>
            )}
            {kind === 'playset' && <label>{t('How far did you play?')}<input value={far} maxLength={120} placeholder={t('e.g. turn 160, corruption stage 7')} onChange={(e) => setFar(e.target.value)} /></label>}
            <label>{t('Notes for players')}<textarea rows={3} value={notes} maxLength={1000} placeholder={t('What it is good for, what you changed and why (no links)')} onChange={(e) => setNotes(e.target.value)} /></label>
            <p className="small muted">
              {kind === 'collection' ? t('Sent: the mod list in its load order, the game version and what you wrote here. Not sent: your Steam or PC name, folders, your other playsets.') : t('Sent: the mod list in its load order, the list it is based on, the game version and what you wrote here. Not sent: your Steam or PC name, folders, your other playsets.')}{' '}
              {setup?.own.length ? t('Your own mods go by pack name only. It shows up within a day, marked "not reviewed" until a maintainer checks them.') : t('It shows up within a day.')}
            </p>
            <div className="form-actions">
              <button className="primary" disabled={!setup || !name.trim() || busy || (kind === 'playset' && !chosen && !ownSubject)} onClick={() => void send()}>{busy ? t('Sending…') : t('Share')}</button>
              <button onClick={onClose}>{t('Cancel')}</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
