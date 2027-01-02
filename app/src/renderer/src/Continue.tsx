import { useEffect, useMemo, useRef, useState } from 'react'
import { matchInstalled } from '@shared/match'
import { isOwnKey } from '@shared/own'
import { presetForProfile } from '@shared/authors'
import { activeProfile, nameOf, resolveProfile, templateOf, type Profile } from '@shared/profile'
import { assignSaves, modsOfSave, partsOf, shownSaves, type Loaded, type SaveFit, type SaveGame } from '@shared/saves'
import { useData, type AppData } from './data'
import { useEscape } from './escape'
import { mark, t, tn } from './i18n'

/**
 * Continue campaign (mocks/cc1–cc3): the last campaign save of a playset on the start page's Continue card, with its other saves. Which playset a
 * save belongs to is told by its mods (shared/saves.ts), and for certain once a campaign was played from the app (`rememberCampaigns`).
 */

/** What main answers when the save was deleted meanwhile. */
export const SAVE_ERROR = mark('This save is not there any more.')

const KEY = 'campaignPlaysets'
const remembered = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, string> } catch { return {} } }
/** After a game: the campaigns saved while it ran belong to the playset it was started with. */
export async function rememberCampaigns(profileId: string, since: number): Promise<void> {
  const saves = (await window.api.listSaves().catch(() => [])).filter((s) => s.at >= since)
  if (!saves.length) return
  const all = remembered()
  for (const s of saves) { delete all[s.campaign]; all[s.campaign] = profileId }
  try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(Object.entries(all).slice(-60)))) } catch { /* full: the mods tell it */ }
}

export interface MySave extends SaveGame { profile?: Profile; fit?: SaveFit }

/** The mods a playset would start with now, of those that are installed. */
function loadedOf(data: AppData, profile: Profile, here: (key: string) => boolean, files: Set<string>): Loaded {
  const base = templateOf(data.catalog, profile.presetId)
  const active = activeProfile(profile)
  const entries = base ? resolveProfile(data.catalog, data.index, presetForProfile(base, profile).preset, active).entries : []
  return { loaded: new Set([...entries.map((e) => e.key), ...active.extras.filter(isOwnKey)].filter(here)), parts: partsOf(data.index, entries, files) }
}

/** The game's newest saves, each with its playset. Read again when the app is looked at again. `profiles`: the one used last first. */
export function useSaves(profiles: Profile[]): MySave[] {
  const data = useData()
  const [saves, setSaves] = useState<SaveGame[]>([])
  useEffect(() => {
    if (!data.scan) return
    let live = true
    const read = () => void window.api.listSaves().then((l) => { if (live) setSaves((old) => (JSON.stringify(old) === JSON.stringify(l) ? old : l)) }, () => {})
    read()
    window.addEventListener('focus', read)
    return () => { live = false; window.removeEventListener('focus', read) }
  }, [data.scan])
  const playsets = useMemo(() => {
    if (!saves.length || !data.scan) return []
    const { known } = matchInstalled(data.index, data.scan.packs)
    const own = new Set(data.scan.packs.map((p) => (p.steamId ? `steamId:${p.steamId}` : `pack:${p.file}`)))
    const files = new Set(data.scan.packs.map((p) => p.file.toLowerCase()))
    return profiles.map((p) => ({ id: p.id, profile: p, ...loadedOf(data, p, (k) => known.has(k) || own.has(k), files) }))
  }, [profiles, data.catalog, data.index, data.scan, saves.length > 0]) // eslint-disable-line react-hooks/exhaustive-deps
  return useMemo(() => {
    const of = assignSaves(saves.map((save) => ({ save, mods: modsOfSave(data.index, save) })), playsets, remembered())
    return saves.map((s) => { const hit = of.get(s); return hit ? { ...s, profile: playsets.find((p) => p.id === hit.id)!.profile, fit: hit.fit } : s })
  }, [saves, playsets, data.index])
}

/** "today, 18:07" */
function when(at: number): string {
  const lang = document.documentElement.lang || undefined
  const midnight = new Date().setHours(0, 0, 0, 0)
  const ago = Math.ceil((midnight - at) / 86_400_000)
  const time = new Date(at).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' })
  const day = ago <= 1 ? new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(-Math.max(0, ago), 'day') : new Date(at).toLocaleDateString(lang, { day: 'numeric', month: 'short', ...(ago > 300 ? { year: 'numeric' } : {}) })
  return `${day}, ${time}`
}
const nameOfSave = (s: SaveGame) => s.name || t('Saved game')
const Portrait = ({ s }: { s: SaveGame }) => {
  const [gone, setGone] = useState(false)
  useEffect(() => setGone(false), [s.portrait])
  return s.portrait && !gone ? <img src={`wh3lmm://leader/${encodeURI(s.portrait.replace(/\\/g, '/').toLowerCase())}`} alt="" onError={() => setGone(true)} /> : <span className="no">{s.faction.slice(0, 1)}</span>
}

/** The save the card continues, and the others to pick instead. */
export function SaveBox({ save, saves, onPick }: { save: MySave; saves: MySave[]; onPick(s: MySave): void }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const out = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('mousedown', out)
    return () => window.removeEventListener('mousedown', out)
  }, [open])
  const list = shownSaves(saves, save.campaign, (s) => !!s.profile)
  return (
    <div className="cc-save" ref={box}>
      <Portrait s={save} />
      <div className="tx">
        <b>{save.faction}</b>
        <span>{nameOfSave(save)} · {when(save.at)}</span>
        {list.length > 1 && <a onClick={() => setOpen(!open)}>{t('Other saves')} {open ? '▴' : '▾'}</a>}
      </div>
      <div className="turn"><small>{t('Turn')}</small>{save.turn}</div>
      {open && <SaveList list={list} save={save} onPick={(s) => { setOpen(false); onPick(s) }} onClose={() => setOpen(false)} />}
    </div>
  )
}
function SaveList({ list, save, onPick, onClose }: { list: MySave[]; save: MySave; onPick(s: MySave): void; onClose(): void }) {
  useEscape(onClose)
  return (
    <div className="cc-list">
      {list.map((s) => (
        <button key={s.file} disabled={!s.profile} className={s.file === save.file ? 'on' : ''} onClick={() => onPick(s)}>
          <Portrait s={s} />
          <span><b>{s.faction}</b><small>{nameOfSave(s)} · {when(s.at)}</small>
            {!s.profile ? <small className="w">{s.packs.length ? t('Made with the mods of no playset here') : t('Made without mods')}</small>
              : s.profile.id !== save.profile?.id && <small className="w">{t('Playset: {name}', { name: s.profile.name })}</small>}</span>
          <em>{t('Turn {n}', { n: s.turn })}</em>
        </button>
      ))}
    </div>
  )
}

const modName = (data: AppData, k: string) => (isOwnKey(k) ? (k.startsWith('steamId:') ? data.workshopDetails[k.slice(8)]?.title ?? k.slice(8) : k.slice(5)) : nameOf(data.catalog, data.index, k))
/** A mod that is gone since the save, or of which only some files load now. */
const goneName = (data: AppData, fit: SaveFit, k: string) => (fit.part?.includes(k) ? t('{mod} (only some of its files load now)', { mod: modName(data, k) }) : modName(data, k))

/** Asked before a save is loaded without mods it was made with: the game often crashes then (seen in 9.0.6). */
export function loadAnyway(data: AppData, s: MySave): boolean {
  const gone = s.fit?.gone ?? []
  if (!gone.length) return true
  return confirm(`${tn(gone.length, 'This campaign was saved with {n} mod that is no longer in the playset:', 'This campaign was saved with {n} mods that are no longer in the playset:')}\n\n${gone.slice(0, 15).map((k) => goneName(data, s.fit!, k)).join('\n')}${gone.length > 15 ? `\n${t('…and {n} more', { n: gone.length - 15 })}` : ''}\n\n${t('The game can crash while loading it. Load it anyway?')}`)
}

/** What changed in the playset since the save was written, as a line of the card; a click names the mods. */
export function ChangedSince({ fit }: { fit: SaveFit }) {
  const data = useData()
  const [open, setOpen] = useState(false)
  if (!fit.added.length && !fit.gone.length) return <li className="ok"><span className="ic">✓</span><span>{t('Same mods as in this save')}</span></li>
  const names = (l: string[], gone = false) => l.slice(0, 12).map((k) => (gone ? goneName(data, fit, k) : modName(data, k))).join(', ') + (l.length > 12 ? ' …' : '')
  const [a, g] = [fit.added.length, fit.gone.length]
  return (
    <li className="warn link" onClick={() => setOpen(!open)}><span className="ic">!</span><span>
      {a && g ? t('Since this save: {a} added, {g} removed', { a, g }) : a ? tn(a, '{n} mod added since this save', '{n} mods added since this save') : tn(g, '{n} mod removed since this save', '{n} mods removed since this save')}
      {open && <small>{a > 0 && <><b>{t('Added')}:</b> {names(fit.added)}<br /></>}{g > 0 && <><b>{t('Removed')}:</b> {names(fit.gone, true)}</>}</small>}
    </span></li>
  )
}
