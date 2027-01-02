import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import type { Mod, Preset } from '@catalog/schema'
import type { InstalledPack } from '@shared/api'
import { fitInProfile, missingNeeds, withMod } from '@shared/fit'
import { installSourceFor, isResource } from '@shared/install'
import { activeProfile, baseKeys, collectionFit, emptyProfile, resolveProfile, templateOf, withCollection, type Profile, type ResolvedEntry } from '@shared/profile'
import { presetForProfile } from '@shared/authors'
import { steamWords } from '@shared/workshop'
import { asksForFiles, filesHere, withPick, type FilePick } from '@shared/modfiles'
import { storyFor, withStory } from '@shared/story'
import { useData } from './data'
import { FilesDialog } from './ModFiles'
import { InstallPanel } from './InstallPanel'
import { openPlace } from './nav'
import { useEscape } from './escape'
import { warp } from './warp'
import { t, tn } from './i18n'

/** A playset changed outside the Playsets tab: the tab reads the list again, or its next change would bring the old one back. */
export const PLAYSETS_CHANGED = 'wh3lmm:playsets'
export async function saveOutside(p: Profile): Promise<void> {
  await window.api.saveProfile(p)
  window.dispatchEvent(new Event(PLAYSETS_CHANGED))
  warp('add') // everything that saves from outside puts mods in
}

/** Where the mod itself comes from, as its button says it. */
function sourceOf(mod: Mod): { label: string; where: string } {
  const s = mod.sources
  if (mod.packs.some((p) => p.from === 'steam') || (!mod.packs.length && s.steam?.length)) return { label: 'Subscribe', where: 'Steam Workshop' }
  if (s.loverslab) return { label: 'Download', where: 'LoversLab' }
  if (s.nexus) return { label: 'Download', where: 'Nexus Mods' }
  if (s.discord?.length) return { label: 'Open post', where: 'Discord' }
  return { label: 'Download', where: 'by hand' }
}

/** A list with nothing in it: the mod and what it needs, as the profile builder would add them. */
const ALONE = { id: 'catalog', name: 'Catalog', playAs: [], phase: 'any', origin: 'guide', entries: [], source: { type: 'inferred' } } as unknown as Preset

/**
 * The catalog's buttons for one mod (cards and the mod's page): get it – Subscribe on Steam, Download from LoversLab or
 * Nexus in the app's own window, with what it needs – and "Add to profile ▾" with how it fits each profile.
 */
export function ModActions({ mod, installed }: { mod: Mod; installed: Map<string, InstalledPack[]> }) {
  const data = useData()
  const key = `mod:${mod.id}`
  const has = (k: string) => installed.has(k)
  const needs = useMemo(() => missingNeeds(data.index, mod, has), [data.index, mod, installed])
  const [busy, setBusy] = useState(false)
  const [dialog, setDialog] = useState<ResolvedEntry[] | null>(null)
  const src = sourceOf(mod)
  useEscape(() => { setDialog(null); data.rescan() }, !!dialog)

  const [asking, setAsking] = useState(false)

  const get = async (pick?: FilePick) => {
    // The mod and what it needs, as a profile with only this mod would load them; what is installed is left out.
    const entries = resolveProfile(data.catalog, data.index, ALONE, pick ? withPick<Pick<Profile, 'extras' | 'removed' | 'files' | 'variants'>>({ extras: [key], removed: [] }, key, pick) : { extras: [key], removed: [] })
      .entries.filter((e) => !has(e.key)).map((e) => (e.picked ? { ...e, need: e.packs?.filter((f) => mod.packs.find((p) => p.file === f)?.from !== 'steam') } : e))
    if (!entries.length) return
    const sources = entries.map((e) => installSourceFor(data.catalog, data.index, e))
    if (sources.every((s) => s.kind === 'steam')) {
      const ids = [...new Set(sources.map((s) => (s as { id: string }).id))]
      setBusy(true)
      data.notify({ id: `get-${mod.id}`, kind: 'info', text: ids.length > 1 ? t('Subscribing to {mod} and {n} it needs…', { mod: mod.name, n: ids.length - 1 }) : t('Subscribing to {mod}…', { mod: mod.name }), timeout: 0 })
      const r = await window.api.subscribeWorkshop(ids)
      setBusy(false)
      const done = r.results.filter((x) => x.status === 'installed').length
      data.notify({ id: `get-${mod.id}`, kind: r.ok && done === ids.length ? 'done' : 'error',
        text: r.ok ? t(ids.length === 1 ? '{mod}: {done} of {n} Workshop item installed.' : '{mod}: {done} of {n} Workshop items installed.', { mod: mod.name, done, n: ids.length }) : steamWords(r.message) ?? t('Steam failed.') })
      data.rescan()
      return
    }
    setDialog(entries)
  }

  const page = mod.sources.loverslab?.url ?? mod.sources.nexus?.url
  if (isResource(mod)) {
    return (
      <div className="mod-actions" onClick={(e) => e.stopPropagation()}>
        {page && <button onClick={() => void window.api.openExternal(page)}>{t('Open its page')}</button>}
        <span className="small muted">{t('Files for modders: nothing the game loads.')}</span>
      </div>
    )
  }

  return (
    <div className="mod-actions" onClick={(e) => e.stopPropagation()}>
      {has(key)
        ? <span className="small ok-text">✓ {t('Installed')}</span>
        : <button disabled={busy} onClick={() => (asksForFiles(mod) ? setAsking(true) : void get())}>{busy ? t('Subscribing…') : t(src.label)}</button>}
      <AddToProfile mod={mod} />
      <span className="small muted">
        {has(key) ? '' : t(src.where)}
        {needs.length > 0 && <span title={needs.map((m) => m.name).join(', ')}>{has(key) ? '' : ' · '}{t('+ {n} it needs', { n: needs.length })}</span>}
      </span>
      {asking && (
        <FilesDialog mod={mod} action={t(src.label)} keys={[]} characters={mod.playAs?.map((p) => p.character) ?? []} installed={filesHere(mod, data.scan?.packs ?? []).map((x) => x.file)}
          onClose={() => setAsking(false)} onPick={(pick) => { setAsking(false); void get(pick) }} />
      )}
      {dialog && (
        <div className="modal-backdrop" onClick={() => { setDialog(null); data.rescan() }}>
          <div className="modal install-dialog" onClick={(e) => e.stopPropagation()}>
            <button className="close" onClick={() => { setDialog(null); data.rescan() }}>×</button>
            <h2>{t('Get {mod}', { mod: mod.name })}</h2>
            {dialog.length > 1 && <p className="small muted">{t('With what it needs: {list}.', { list: dialog.filter((e) => e.key !== key).map((e) => e.name).join(', ') })}</p>}
            <InstallPanel missing={dialog} characters={mod.playAs?.map((p) => p.character) ?? []} />
          </div>
        </div>
      )}
    </div>
  )
}

/** "Add to profile ▾": the player's profiles, how the mod fits each, and a new profile around it. */
/** `float`: the list floats over the page at the button (a box that cuts off what sticks out, such as the featured
 * banner, cannot hide it); `onOpen` says when it opens and closes. */
export function AddToProfile({ mod, primary, float, onOpen }: { mod: Mod; primary?: boolean; float?: boolean; onOpen?(open: boolean): void }) {
  const data = useData()
  const key = `mod:${mod.id}`
  const [open, setOpenState] = useState(false)
  const [at, setAt] = useState<CSSProperties | undefined>(undefined)
  const setOpen = (v: boolean, from?: HTMLElement) => {
    if (v && float && from) {
      const r = from.getBoundingClientRect()
      const left = Math.max(8, Math.min(r.left, window.innerWidth - 396))
      setAt(window.innerHeight - r.bottom > 320 ? { position: 'fixed', left, top: r.bottom + 6 } : { position: 'fixed', left, bottom: window.innerHeight - r.top + 6 })
    }
    setOpenState(v)
    onOpen?.(v)
  }
  const [profiles, setProfiles] = useState<Profile[] | null>(null)
  useEffect(() => {
    if (!open) return
    window.api.listProfiles().then((l) => setProfiles(l.filter((p) => !p.friend).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))), () => setProfiles([]))
    const close = () => setOpen(false)
    window.addEventListener('click', close)
    return () => window.removeEventListener('click', close)
  }, [open])
  const fits = useMemo(() => (profiles ?? []).flatMap((p) => {
    const base = templateOf(data.catalog, p.presetId)
    const preset = base && presetForProfile(base, p).preset
    return preset ? [{ p, fit: fitInProfile(data.catalog, data.index, preset, p, key) }] : []
  }), [profiles, data.catalog, data.index, key])

  const baseOf = (p: Profile) => { const base = templateOf(data.catalog, p.presetId); return base ? baseKeys(presetForProfile(base, p).preset) : [] }
  // A mod that comes in versions asks which one (ModFiles.tsx), for the playset it goes into.
  const [asking, setAsking] = useState<{ p: Profile; preset: Preset; fresh?: boolean } | null>(null)
  const ask = (p: Profile, fresh?: boolean): boolean => {
    const base = templateOf(data.catalog, p.presetId)
    if (!base || baseOf(p).includes(key) || !asksForFiles(mod)) return false
    setAsking({ p, preset: presetForProfile(base, p).preset, fresh })
    setOpen(false)
    return true
  }
  const add = async (p: Profile, pick?: FilePick) => {
    const base = templateOf(data.catalog, p.presetId)
    const plain = withMod(p, key, baseOf(p))
    // A campaign the list has only files of comes as a story, with its patch (story.ts).
    const story = base ? storyFor(data.index, presetForProfile(base, p).preset, p) : null
    const added = story?.target === key ? withStory(plain, story, true) : plain
    const next = pick ? withPick(added, key, pick) : added
    await saveOutside(next)
    setOpen(false)
    data.notify({
      kind: 'done', text: t('{mod} is in “{playset}”.', { mod: mod.name, playset: p.name }),
      actions: [{ label: t('Install what is missing'), run: () => data.openProfile({ profile: p.id }, 'install') }]
    })
  }

  // A playset of its own for this mod and what it needs: no character, nothing else in it.
  const inNew = async (made?: Profile, pick?: FilePick) => {
    const p = made ?? emptyProfile(mod.name.slice(0, 80), (profiles ?? []).map((x) => x.name))
    if (!made && ask(p, true)) return
    await saveOutside(pick ? withPick({ ...p, extras: [key] }, key, pick) : { ...p, extras: [key] })
    setOpen(false)
    data.openProfile({ profile: p.id }, 'choices')
  }

  return (
    <span className={`add-profile ${open ? 'open' : ''}`}>
      <button className={primary ? 'primary' : undefined} onClick={(e) => { e.stopPropagation(); setOpen(!open, e.currentTarget) }}>{t('Add to playset')} ▾</button>
      {asking && createPortal(
        <FilesDialog playset mod={mod} action={t('Add to playset')} characters={[...asking.preset.playAs, ...(asking.p.playAs ?? [])]} installed={filesHere(mod, data.scan?.packs ?? []).map((x) => x.file)}
          keys={resolveProfile(data.catalog, data.index, asking.preset, activeProfile(asking.p)).entries.map((e) => e.key)} onClose={() => setAsking(null)}
          onPick={(pick) => { const a = asking; setAsking(null); void (a.fresh ? inNew(a.p, pick) : add(a.p, pick)) }} />, document.body)}
      {open && (
        <div className="add-profile-pop" style={float ? at : undefined} onClick={(e) => e.stopPropagation()}>
          <div className="small muted add-profile-head">{t('Add {mod} to', { mod: mod.name })}</div>
          {profiles === null && <div className="small muted add-profile-row">{t('Loading…')}</div>}
          {profiles?.length === 0 && <div className="small muted add-profile-row">{t('No playsets yet.')}</div>}
          {fits.map(({ p, fit }) => (
            <div key={p.id} className="add-profile-row">
              <div className="add-profile-name">
                <div>{p.name}</div>
                <div className={`small ${fit.state === 'in' ? 'ok-text' : fit.state === 'fits' || fit.state === 'off' ? 'muted' : fit.canAdd ? 'warn-text' : 'danger'}`}
                  title={fit.adds.length ? t('Comes along: {list}', { list: fit.adds.join(', ') }) : undefined}>
                  {fit.state === 'in' ? '✓ ' : ''}{fit.text}
                </div>
              </div>
              {fit.canAdd && <button onClick={() => { if (fit.state === 'off' || !ask(p)) void add(p) }}>{fit.state === 'avoided' || fit.state === 'other-story' ? t('Add anyway') : fit.state === 'off' ? t('Switch on') : t('Add')}</button>}
            </div>
          ))}
          <div className="add-profile-row">
            <a onClick={() => { setOpen(false); openPlace({ mod: null, tab: 'play', 'play.withMod': mod.id }) }}>{t('New playset with this mod…')}</a>
            {(!mod.stopsGame || mod.repair) && <a onClick={() => void inNew()}>{t('New empty playset with it')}</a>}
          </div>
        </div>
      )}
    </span>
  )
}

/** "Add to playset ▾" for a small collection: the player's playsets with how many of its mods are new there and what it would clash with. */
export function AddCollection({ collection }: { collection: Preset }) {
  const data = useData()
  const [open, setOpen] = useState(false)
  const [profiles, setProfiles] = useState<Profile[] | null>(null)
  useEffect(() => {
    if (!open) return
    window.api.listProfiles().then((l) => setProfiles(l.filter((p) => !p.friend).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))), () => setProfiles([]))
    const close = () => setOpen(false)
    window.addEventListener('click', close)
    return () => window.removeEventListener('click', close)
  }, [open])
  const rows = useMemo(() => (profiles ?? []).flatMap((p) => {
    const base = templateOf(data.catalog, p.presetId)
    const preset = base && presetForProfile(base, p).preset
    return preset ? [{ p, preset, fit: collectionFit(data.catalog, data.index, preset, p, collection) }] : []
  }), [profiles, data.catalog, data.index, collection])
  const add = async (p: Profile, preset: Preset) => {
    await saveOutside(withCollection(data.index, preset, p, collection))
    void window.api.sendUse(collection.id)
    setOpen(false)
    data.notify({
      kind: 'done', text: t('{mod} is in “{playset}”.', { mod: collection.name, playset: p.name }),
      actions: [{ label: t('Open playset'), run: () => data.openProfile({ profile: p.id }, 'install') }]
    })
  }
  return (
    <span className={`add-profile ${open ? 'open' : ''}`}>
      <button className="primary" onClick={(e) => { e.stopPropagation(); setOpen(!open) }}>{t('Add to playset')} ▾</button>
      {open && (
        <div className="add-profile-pop" onClick={(e) => e.stopPropagation()}>
          <div className="small muted add-profile-head">{t('Add {mod} to', { mod: collection.name })}</div>
          {profiles === null && <div className="small muted add-profile-row">{t('Loading…')}</div>}
          {profiles?.length === 0 && <div className="small muted add-profile-row">{t('No playsets yet.')}</div>}
          {rows.map(({ p, preset, fit }) => (
            <div key={p.id} className="add-profile-row">
              <div className="add-profile-name">
                <div>{p.name}</div>
                <div className={`small ${fit.conflicts.length ? 'danger' : fit.adds ? 'muted' : 'ok-text'}`}>
                  {fit.conflicts.length ? t('conflicts with {names}', { names: fit.conflicts.join(', ') })
                    : !fit.adds ? `✓ ${t('has all of it')}`
                    : fit.has ? t('{n} new, {m} already in it', { n: fit.adds, m: fit.has }) : tn(fit.adds, '{n} mod', '{n} mods')}
                </div>
              </div>
              {fit.adds > 0 && <button onClick={() => void add(p, preset)}>{fit.conflicts.length ? t('Add anyway') : t('Add')}</button>}
            </div>
          ))}
        </div>
      )}
    </span>
  )
}
