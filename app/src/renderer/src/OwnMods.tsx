import { useState, type ReactNode } from 'react'
import type { InstalledPack } from '@shared/api'
import { targetFor, targetKey, type CatalogIndex } from '@shared/match'
import { workshopIdOf } from '@shared/findmod'
import { cleanFiles } from '@shared/modfiles'
import type { Profile } from '@shared/profile'
import { steamWords } from '@shared/workshop'
import { checkOwnMod, type FactsReport, type OrderedEntry, type OwnCheck } from '@shared/own'
import { useData, type AppData } from './data'
import { t as tr, tn } from './i18n'

/** Fired on window after the app installed something, so an open profile can switch it on. */
export const INSTALLED_EVENT = 'wh3lmm:installed'
export interface InstalledDetail { packs?: string[]; steamIds?: string[] }
export const announceInstalled = (detail: InstalledDetail) => window.dispatchEvent(new CustomEvent(INSTALLED_EVENT, { detail }))

/** Profile key for a freshly installed pack or Workshop item: the catalog mod if known, else an own key. */
export function keysForInstalled(index: CatalogIndex, d: InstalledDetail): string[] {
  const packs = (d.packs ?? []).map((file) => {
    const t = targetFor(index, { file, source: 'data', path: '', size: 0, mtime: 0 })
    return t ? targetKey(t) : `pack:${file}`
  })
  const steam = (d.steamIds ?? []).map((id) => {
    const t = index.bySteamId.get(id)
    return t ? targetKey(t) : `steamId:${id}`
  })
  return [...new Set([...packs, ...steam])]
}

/** An optional file of a mod whose files the player picked (Profile.files) that they just put in: it is picked too. */
export function installedFiles(index: CatalogIndex, p: Profile, d: InstalledDetail, packsOf: (key: string) => string[] | undefined): Profile {
  let files = p.files
  for (const file of d.packs ?? []) {
    const t = targetFor(index, { file, source: 'data', path: '', size: 0, mtime: 0 })
    const mod = t && 'mod' in t ? index.mods.get(t.mod) : undefined
    const key = `mod:${mod?.id}`
    const mine = mod && files?.[key]
    const ref = mod?.packs.find((x) => x.file.toLowerCase() === file.toLowerCase())
    if (!mine || !ref?.optional || mine.some((f) => f.toLowerCase() === file.toLowerCase())) continue
    files = { ...files, [key]: cleanFiles(mod, [...mine, ref.file], p.variants?.[key], packsOf(key)?.filter((f) => !mod.packs.some((x) => x.optional && x.file.toLowerCase() === f.toLowerCase()))) }
  }
  return files === p.files ? p : { ...p, files }
}

export function ownName(data: AppData, key: string, packs: InstalledPack[]): string {
  if (key.startsWith('steamId:')) {
    const title = data.workshopDetails[key.slice(8)]?.title
    if (title) return title
  }
  return packs.length ? packs.map((p) => p.file.replace(/\.pack$/i, '')).join(' + ') : key.replace(/^(pack|steamId):/, '')
}

/** Installing a mod of the player's own: a file from this PC, or a Workshop item Steam subscribes to. */
export function useOwnInstall() {
  const data = useData()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const fromFile = async () => {
    setBusy(true)
    const r = await window.api.installFromFile()
    setBusy(false)
    if (r.message) setMsg(r.message)
    if (r.ok) {
      data.rescan()
      announceInstalled({ packs: r.packs })
    }
  }
  const fromWorkshop = async (id: string): Promise<boolean> => {
    setBusy(true)
    setMsg(tr('Subscribing in Steam…'))
    const r = await window.api.subscribeWorkshop([id])
    setBusy(false)
    const res = r.results[0]
    setMsg(r.ok ? (res?.error ?? (res?.status === 'installed' ? tr('Downloaded and switched on.') : tr('Steam: {status}', { status: res?.status ?? tr('no answer') }))) : steamWords(r.message) ?? tr('Steam failed.'))
    if (!r.ok || res?.status !== 'installed') return false
    data.rescan()
    announceInstalled({ steamIds: [id] })
    return true
  }
  return { busy, msg, setMsg, fromFile, fromWorkshop }
}

/**
 * "Add your own mod": file picker, Workshop link; dropping files anywhere works too. A name typed instead of a link
 * shows what `find` gives for it (the profile editor: the mod in the profile, among the player's mods, in the catalog).
 */
export function AddOwnMod({ find }: { find?(text: string): ReactNode } = {}) {
  const [link, setLink] = useState('')
  const { busy, msg, setMsg, fromFile, fromWorkshop } = useOwnInstall()
  const id = workshopIdOf(link)

  return (
    <div className="own-add callout">
      <strong>{tr('Add a mod of your own')}</strong>
      <span className="small muted"> {tr('Drop .pack, .7z, .zip or .rar files on this window, or:')}</span>
      <div className="own-add-row">
        <button disabled={busy} onClick={() => void fromFile()}>{tr('Choose file…')}</button>
        <input placeholder={find ? tr('Paste a Workshop link or type a mod name') : tr('Paste a Steam Workshop link')} value={link}
          onChange={(e) => { setLink(e.target.value); setMsg(null) }} onKeyDown={(e) => e.key === 'Escape' && setLink('')} />
        <button disabled={busy || !id} onClick={() => id && void fromWorkshop(id).then((ok) => ok && setLink(''))}>{tr('Subscribe')}</button>
      </div>
      {find && !id && link.trim().length >= 2 && find(link.trim())}
      {msg && <p className="small">{msg}</p>}
      <p className="small muted">{tr('The app reads each pack and places it in the load order.')}</p>
    </div>
  )
}

export function CheckLines({ check, onAdd }: { check: OwnCheck; onAdd(key: string): void }) {
  const data = useData()
  return (
    <>
      {check.missing.map((p) => <p key={p} className="small danger">{tr('Needs {pack}, which is not installed.', { pack: p })}</p>)}
      {check.notInProfile.map((n) => (
        <p key={n.pack} className="small warn-text">
          {tr('Needs {pack} (installed, not in this playset)', { pack: n.pack })} <button className="link" onClick={() => onAdd(n.key)}>{tr('add it')}</button>
        </p>
      ))}
      {check.overlaps.slice(0, 3).map((o) => (
        <p key={o.key} className="small muted">
          {o.wins
            ? tr(o.count === 1 ? 'Overrides {n} file of {name}' : 'Overrides {n} files of {name}', { n: o.count, name: o.name })
            : tr('{name} overrides {n} of its files', { n: o.count, name: o.name })}
        </p>
      ))}
      {check.overlaps.length > 3 && <p className="small muted">{tr('…and shares files with {n} more mods', { n: check.overlaps.length - 3 })}</p>}
      {check.sharedTables.length > 0 && (
        <p className="small muted" title={check.sharedTables.map((s) => `${s.name}: ${s.tables.join(', ')}`).join('\n')}>
          {check.sharedTables.length > 3
            ? tr('Writes to the same database tables as {names} and {n} more (only a problem if they change the same rows)', { names: check.sharedTables.slice(0, 3).map((s) => s.name).join(', '), n: check.sharedTables.length - 3 })
            : tr('Writes to the same database tables as {names} (only a problem if they change the same rows)', { names: check.sharedTables.map((s) => s.name).join(', ') })}
        </p>
      )}
      {data.scan && !check.missing.length && !check.notInProfile.length && !check.overlaps.length && !check.sharedTables.length && (
        <p className="small ok-text">{tr('No overlap with this playset.')}</p>
      )}
    </>
  )
}

export function OwnCard({ k, packs, on, toggle, order, facts, installedKeys, onAdd }: {
  k: string
  packs: InstalledPack[]
  on: boolean
  toggle(): void
  /** Load order with this mod placed (switched on or as a preview). */
  order: OrderedEntry[] | null
  facts: FactsReport | null
  installedKeys: Map<string, string>
  onAdd(key: string): void
}) {
  const data = useData()
  const steamId = k.startsWith('steamId:') ? k.slice(8) : undefined
  const placed = order?.find((e) => e.key === k)
  const check = order && facts ? checkOwnMod(order, k, facts, installedKeys) : null
  return (
    <article className={`option ${on ? 'on' : ''}`}>
      <div className="thumb">
        {steamId ? <img src={`wh3lmm://workshop/${steamId}`} alt="" onError={(e) => (e.currentTarget.style.display = 'none')} /> : <div className="thumb-placeholder" />}
      </div>
      <div className="body">
        <label className="option-head">
          <input type="checkbox" checked={on} onChange={toggle} />
          <strong>{ownName(data, k, packs)}</strong>
        </label>
        <div className="badges">
          <span className="badge own">{tr('your mod')}</span>
          <span className="badge">{steamId ? tr('Workshop') : tr('data folder')}</span>
        </div>
        <p className="small muted">{packs.map((p) => p.file).join(', ')}</p>
        {placed?.own && <p className="small">{on ? '' : `${tr('Would go:')} `}{placed.own.reason}</p>}
        {check ? <CheckLines check={check} onAdd={onAdd} /> : <p className="small muted">{tr('Reading the pack…')}</p>}
        {steamId && <a className="small" onClick={() => window.api.openExternal(`https://steamcommunity.com/sharedfiles/filedetails/?id=${steamId}`)}>{tr('Workshop page')}</a>}
      </div>
    </article>
  )
}

/**
 * One own mod as a line (Discord, 2027-01-01: 64 of them as tiles were a hassle): switch, name, packs and the short result of the check; Details shows
 * where it goes and the whole check.
 */
export function OwnRow({ k, packs, on, toggle, order, facts, installedKeys, onAdd }: Parameters<typeof OwnCard>[0]) {
  const data = useData()
  const [open, setOpen] = useState(false)
  const steamId = k.startsWith('steamId:') ? k.slice(8) : undefined
  const placed = order?.find((e) => e.key === k)
  const check = order && facts ? checkOwnMod(order, k, facts, installedKeys) : null
  const short = !check ? <span className="muted">{tr('Reading the pack…')}</span>
    : check.missing.length ? <span className="danger">{tr('Needs a pack that is not installed')}</span>
    : check.notInProfile.length ? <span className="warn-text">{tr('Needs a mod that is not in this playset')}</span>
    : check.overlaps.length ? <span className="muted">{tn(check.overlaps.length, 'Shares files with {n} mod', 'Shares files with {n} mods')}</span>
    : check.sharedTables.length ? <span className="muted">{tn(check.sharedTables.length, 'Same tables as {n} mod', 'Same tables as {n} mods')}</span>
    : <span className="ok-text">{tr('No overlap')}</span>
  return (
    <div className={`own-row${on ? ' on' : ''}`}>
      <div className="own-line">
        <input type="checkbox" checked={on} onChange={toggle} />
        <span className="ph">{steamId ? <img src={`wh3lmm://workshop/${steamId}`} alt="" loading="lazy" onError={(e) => (e.currentTarget.style.display = 'none')} /> : null}</span>
        <span className="nm"><b>{ownName(data, k, packs)}</b><small>{steamId ? tr('Workshop') : tr('data folder')} · {packs.map((p) => p.file).join(', ')}</small></span>
        <span className="st">{short}</span>
        <a onClick={() => setOpen(!open)}>{open ? tr('Less') : tr('Details')}</a>
      </div>
      {open && (
        <div className="own-more">
          {placed?.own && <p className="small">{on ? '' : `${tr('Would go:')} `}{placed.own.reason}</p>}
          {check && <CheckLines check={check} onAdd={onAdd} />}
          {steamId && <a className="small" onClick={() => window.api.openExternal(`https://steamcommunity.com/sharedfiles/filedetails/?id=${steamId}`)}>{tr('Workshop page')}</a>}
        </div>
      )}
    </div>
  )
}
