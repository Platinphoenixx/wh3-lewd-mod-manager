import { useState } from 'react'
import type { InstalledPack } from '@shared/api'
import { installSourceFor, packHints } from '@shared/install'
import { useData } from './data'
import { useEscape } from './escape'
import { t, tn } from './i18n'

/** A mod of the list (or, for `has`, an installed one outside it) with the pack it is about. */
export interface UnitMod { key: string; name: string; pack: InstalledPack; note?: string }
export interface UnitTrouble {
  /** The mods that name units nobody has. */
  mods: UnitMod[]
  units: string[]
  /** What they build on, from the data folder: one is probably an older version. */
  old: UnitMod[]
  /** Installed mods that have units (all but `left`); `canAdd` when every one of them fits the playset. */
  has: UnitMod[]
  left: string[]
  canAdd: boolean
  /** Mods of the list that are not (wholly) installed: those may be the reason too. */
  lacking: string[]
}

/** Where a pack's current version is: the app's own download window, or the page and then the file the player got there. */
function GetCurrent({ mod, onDone }: { mod: UnitMod; onDone(): void }) {
  const data = useData()
  const [busy, setBusy] = useState(false)
  const [opened, setOpened] = useState(false)
  const id = mod.key.startsWith('mod:') ? mod.key.slice(4) : undefined
  const m = id ? data.index.mods.get(id) : undefined
  const from = installSourceFor(data.catalog, data.index, { key: mod.key, pack: mod.pack.file, from: 'download' })
  const url = 'url' in from ? from.url : undefined
  const done = (r: { ok: boolean; message: string }) => {
    setBusy(false)
    data.notify({ kind: r.ok ? 'done' : 'error', text: r.message })
    if (r.ok) onDone()
  }
  const run = async (get: () => Promise<{ ok: boolean; message: string }>) => { setBusy(true); done(await get()) }
  if (!id || !m || !url) return null
  if (busy) return <span className="muted">{t('Waiting for the file…')}</span>
  const hints = packHints(m, [mod.pack.file])
  if (from.kind === 'loverslab') return <button className="link" onClick={() => void run(() => window.api.installFromLoversLab(url, id, hints))}>{t('Get the current version')} ↗</button>
  if (from.kind === 'nexus') return <button className="link" onClick={() => void run(() => window.api.installFromNexus(url, id, hints))}>{t('Get the current version')} ↗</button>
  if (opened) return <button className="link" onClick={() => void run(() => window.api.installFromFile(id))}>{t('Choose the downloaded file…')}</button>
  return <button className="link" onClick={() => { void window.api.openExternal(url); setOpened(true) }}>{t('Get the current version')} ↗</button>
}

const needs = (n: number, mods: string[]) => mods.length === 1
  ? n === 1 ? t('{mod} needs a unit that no mod in this playset has.', { mod: mods[0] }) : t('{mod} needs {n} units that no mod in this playset has.', { mod: mods[0], n })
  : t('{mods} need units that no mod in this playset has: {n} in all.', { mods: mods.join(', '), n })

/**
 * ▶ Play on a list that names units nobody has (mocks/um1_too_old.png, um2_not_in_list.png): the game would close without a
 * word while loading. The usual reason is an older copy of a pack it builds on, or a mod that is installed but not in the list.
 */
export function UnitsDialog({ trouble, onAdd, onInstall, onOff, onAnyway, onAgain, onClose }: {
  trouble: UnitTrouble; onAdd(): void; onInstall(): void; onOff(): void; onAnyway(): void; onAgain(): void; onClose(): void
}) {
  useEscape(onClose)
  const { mods, units, old, has, left, canAdd, lacking } = trouble
  const some = units.length - left.length
  const first = has.length > 0 && canAdd ? 'add' : left.length && lacking.length && !old.length ? 'install' : 'off'
  const date = (p: InstalledPack) => new Date(p.mtime).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
  return (
    <div className="modal-backdrop">
      <div className="modal repair-dialog units-dialog" role="dialog" aria-modal="true">
        <h2>{t('The game would crash while loading')}</h2>
        <p className="lead">{needs(units.length, mods.map((m) => m.name))} {t('The game would close without a message.')}</p>
        {has.length > 0 && <>
          <h3>{left.length ? tn(some, '{n} of them is in a mod you have installed', '{n} of them are in mods you have installed') : tn(has.length, 'This mod has them and is installed', 'These mods have them and are installed')}</h3>
          <ul className="repair-list">{has.map((m) => <li key={m.key}><div><b>{m.name}</b><small>{m.note ?? t('not in this playset')}</small></div></li>)}</ul>
        </>}
        {left.length > 0 && lacking.length > 0 && <>
          <h3>{tn(lacking.length, 'This mod of the playset is not fully installed', 'These mods of the playset are not fully installed')}</h3>
          <p className="names">{lacking.length > 6 ? t('{mods} and {n} more', { mods: lacking.slice(0, 6).join(', '), n: lacking.length - 6 }) : lacking.join(', ')}</p>
        </>}
        {left.length > 0 && old.length > 0 && <>
          <h3>{old.length === 1 ? t('This is probably too old') : t('One of these is probably too old')}</h3>
          <ul className="repair-list">{old.map((m) => <li key={m.pack.path}><div><b>{m.name}</b><small>{t('in the game’s data folder, file from {date}', { date: date(m.pack) })}</small></div><GetCurrent mod={m} onDone={onAgain} /></li>)}</ul>
        </>}
        <p className="names">{t('Missing: {units}', { units: (left.length ? left : units).slice(0, 6).join(', ') + ((left.length || units.length) > 6 ? ' …' : '') })}</p>
        <div className="form-actions repair-foot">
          {first === 'add' && <button className="primary" autoFocus onClick={onAdd}>{has.length === 1 ? t('Add it and play') : t('Add them and play')}</button>}
          {first === 'install' && <button className="primary" autoFocus onClick={onInstall}>{t('Install what is missing')}</button>}
          <button className={first === 'off' ? 'primary' : 'btn'} onClick={onOff}>{mods.length > 1 ? t('Switch all off and play') : mods[0].name.length > 30 ? t('Switch it off and play') : t('Switch {mod} off and play', { mod: mods[0].name })}</button>
          <span className="spacer" />
          <button className="link" onClick={onAnyway}>{t('Play anyway')}</button>
          <button className="link" onClick={onClose}>{t('Cancel')}</button>
        </div>
      </div>
    </div>
  )
}
