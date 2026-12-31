import { useEffect, useState } from 'react'
import type { Profile } from '@shared/profile'
import { activeProfile, isLoose, resolveProfile, templateOf } from '@shared/profile'
import { presetForProfile } from '@shared/authors'
import { isOwnKey } from '@shared/own'
import { bugDetails, type BugContext } from '@shared/bugreport'
import { useData } from './data'
import { useEscape } from './escape'
import { lastErrors } from './bugs'
import { lastRun } from './dbstopStore'
import { harmlessNote } from '@shared/health'
import { groupFailures } from '@shared/report'
import { languageName, t } from './i18n'
import { readLook } from './look'
import { placeValue } from './nav'

/** English names of where the player was, for the maintainers. */
const TAB: Record<string, string> = { play: 'Start', profiles: 'Playsets', catalog: 'Mods', install: 'Game check', community: 'Community', settings: 'Settings', yours: 'Your mods', review: 'Review' }
const STEP: Record<string, string> = { choices: 'Choices / Add mods', install: 'Install', order: 'Load order', credits: 'Made by', check: 'Check', ideas: 'Ideas' }

function placeNow(): string[] {
  const tab = String(placeValue('tab') ?? 'play')
  const selected = placeValue('profiles.selected') as { kind: string; id: string } | null
  const inner = tab === 'play' ? [placeValue('play.withMod') ? 'Play with a mod' : placeValue('play.subject'), (placeValue('play.tier') as { id?: string } | null)?.id]
    : tab === 'profiles' ? [selected?.kind === 'preset' ? `list ${selected.id}` : STEP[String(placeValue('profile.view'))]]
    : tab === 'community' ? [placeValue('community.view')] : []
  const mod = placeValue('mod')
  return [TAB[tab] ?? tab, ...inner.filter((x): x is string => typeof x === 'string' && !!x), ...(mod ? [`mod ${String(mod)}`] : [])]
}

/** What the player typed stays until it is sent, also when the dialog is closed to look something up. */
export const bugDraft = { text: '', contact: '' }

/**
 * "Report a bug" (mocks/bg1–bg3): the player's words, where to ask back if they like, and what the app adds (shown in full).
 * The relay files it as a public GitHub issue (label bug). A problem with a mod or the game goes where it can be solved.
 */
export function BugDialog({ onClose }: { onClose(): void }) {
  useEscape(onClose)
  const data = useData()
  const [about, setAbout] = useState<'app' | 'mod'>('app')
  const [text, setText] = useState(bugDraft.text)
  const [contact, setContact] = useState(bugDraft.contact)
  const [details, setDetails] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<{ ok: boolean; message: string; url?: string } | null>(null)
  const [copied, setCopied] = useState(false)
  bugDraft.text = text
  bugDraft.contact = contact

  // Taken once, when the dialog opens: where the player was then.
  useEffect(() => {
    void (async () => {
      const [info, home, profiles, scripts] = await Promise.all([window.api.bugInfo(), window.api.homeDir(), window.api.listProfiles().catch(() => [] as Profile[]), window.api.scriptReport().catch(() => null)])
      const run = lastRun()
      // The log belongs to that start only when it was written after it.
      const failed = run && scripts?.written && scripts.written >= run.at ? scripts.failed.filter((f) => !harmlessNote(data.catalog, f)) : []
      const selected = placeValue('profiles.selected') as { kind: string; id: string } | null
      const p = placeValue('tab') === 'profiles' && selected?.kind === 'profile' ? profiles.find((x) => x.id === selected.id) : undefined
      const base = p && templateOf(data.catalog, p.presetId)
      const active = p && activeProfile(p)
      const context: BugContext = {
        ...info,
        game: data.scan?.gameVersion, catalog: data.catalog.generatedAt.slice(0, 10), language: languageName(), look: `look ${readLook()}`,
        window: { width: window.innerWidth, height: window.innerHeight, scale: window.devicePixelRatio },
        place: placeNow(),
        playset: p && {
          builtOn: base ? (isLoose(base) && base.entries.length === 0 ? 'nothing (started empty)' : base.id) : `${p.presetId} (not in the catalog)`,
          mods: base && active ? resolveProfile(data.catalog, data.index, presetForProfile(base, p).preset, active).entries.length + active.extras.filter(isOwnKey).length : p.extras.length,
          added: p.extras.length, off: p.removed.length + (p.off?.length ?? 0), moved: Object.keys(p.moved ?? {}).length,
          imported: !!p.imported && !p.friend, friend: !!p.friend
        },
        errors: lastErrors(),
        ...(run ? {
          lastStart: {
            at: run.at, minutes: Math.round(run.ranMs / 60000), ...(run.end ? { end: run.end } : {}), ...(run.stop ? { stop: run.stop } : {}),
            scriptErrors: groupFailures(failed).map((g) => ({ packs: g.packs, line: g.lines[0]?.line ?? '' }))
          }
        } : {})
      }
      setDetails(bugDetails(context, { home, gamePath: data.scan?.gamePath, workshopPaths: data.scan?.workshopPaths, playsets: profiles.map((x) => x.name) }))
    })().catch((e) => setDetails(`(${String((e as Error).message ?? e)})`))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const send = async () => {
    setBusy(true)
    const r = await window.api.sendBug({ text: text.trim(), contact: contact.trim() || undefined, details: details ?? '' })
    setBusy(false)
    setDone(r)
    if (!r.ok) return
    // Its answer shows up under Community → Your contributions, and as a card once it is decided.
    if (r.url) {
      await window.api.addContribution({
        id: crypto.randomUUID(), type: 'bug', title: text.trim().split('\n')[0].slice(0, 90), payload: {}, createdAt: new Date().toISOString(), sentAs: 'relay', url: r.url
      })
    }
    setText('')
    setContact('')
  }
  const go = (tab: 'install' | 'catalog' | 'profiles') => { onClose(); data.goTab(tab) }
  const way = (title: string, hint: string, label: string, tab: 'install' | 'catalog' | 'profiles', first = false) => (
    <div className="bug-way">
      <div><b>{title}</b><small>{hint}</small></div>
      <button className={`btn${first ? ' primary' : ''}`} onClick={() => go(tab)}>{label}</button>
    </div>
  )

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal share bug-dialog" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose}>×</button>
        <h2>{t('Report a bug')}</h2>
        {done?.ok ? (
          <>
            <p className="callout">{t('Thank you! Your report was sent. What becomes of it is shown under Community → Your contributions.')}
              {done.url && <> <a onClick={() => window.api.openExternal(done.url!)}>{t('See it on GitHub')} ↗</a></>}</p>
            <button onClick={onClose}>{t('Close')}</button>
          </>
        ) : (
          <div className="form">
            <div>{t('What is it about?')}
              <div className="share-kind">
                <button type="button" className={about === 'app' ? 'on' : ''} onClick={() => setAbout('app')}>
                  <b>{t('This app')}</b><small>{t('A button, a download, a text, a list: something here does not work as it should.')}</small>
                </button>
                <button type="button" className={about === 'mod' ? 'on' : ''} onClick={() => setAbout('mod')}>
                  <b>{t('A mod or the game')}</b><small>{t('A crash, a broken model, an event that does not come.')}</small>
                </button>
              </div>
            </div>
            {about === 'mod' ? (
              <>
                <div className="bug-ways">
                  {way(t('The last game start'), t('The app has its load order and script errors. It writes the report for the modder.'), t('Open Game check'), 'install', true)}
                  {way(t('One mod is broken'), t('Tell other players on its page: works, has issues, broken.'), t('Find the mod'), 'catalog')}
                  {way(t('The catalog says something wrong'), t('Every warning has “Flag as wrong…” next to it.'), t('Open the playset'), 'profiles')}
                </div>
                <p className="small muted">{t("Modders do not read the app's bug reports.")}</p>
                <div className="form-actions"><button onClick={onClose}>{t('Cancel')}</button></div>
              </>
            ) : (
              <>
                <label>{t('What went wrong?')}
                  <textarea rows={5} autoFocus value={text} maxLength={4000} placeholder={t('What did you do, what happened, and what did you expect?')} onChange={(e) => setText(e.target.value)} />
                </label>
                <label>{t('Where can we ask back? (optional)')}
                  <input value={contact} maxLength={80} placeholder={t('e.g. your Discord name')} onChange={(e) => setContact(e.target.value)} />
                  <span className="small muted">{t("Everyone can read it: the report becomes an entry on the project's GitHub page.")}</span>
                </label>
                <details className="bug-details">
                  <summary>{t('What is sent with it')}</summary>
                  <pre>{details ?? t('Loading…')}</pre>
                </details>
                <p className="small muted">{t('Not sent: your Steam or PC name, folders, the names of your playsets.')}</p>
                {done && !done.ok && <p className="callout warn">{t('Not sent: {error}', { error: done.message })}</p>}
                <div className="form-actions">
                  <button className="primary" disabled={busy || text.trim().length < 10 || details === null} onClick={() => void send()}>{busy ? t('Sending…') : t('Send')}</button>
                  {done && !done.ok && <button onClick={() => void navigator.clipboard.writeText(`${text.trim()}\n\n${details ?? ''}`).then(() => setCopied(true))}>{copied ? t('Copied') : t('Copy the text')}</button>}
                  <button onClick={onClose}>{t('Cancel')}</button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
