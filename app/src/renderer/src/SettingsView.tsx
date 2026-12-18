import { useEffect, useState } from 'react'
import { ChangelogSide } from './Changelog'
import { DEFAULTS, SUPPORT_URL, type MaintainerStatus, type Settings } from '@shared/api'
import type { LocalScan } from '@shared/localfiles'
import { useData } from './data'
import { StatsSetting } from './Stats'
import { statsOn } from '@shared/stats'
import { LookSetting, SupporterSettings } from './look'
import { AuthorSettings, InviteAuthors, SupporterCodes } from './Author'
import { languageName, t, tn } from './i18n'
import { LanguageSetting } from './Translate'

export function SettingsView({ onSaved }: { onSaved(s: Settings): void }) {
  const data = useData()
  const [settings, setSettings] = useState<Settings | null>(null)
  const [saved, setSaved] = useState(false)
  const [version, setVersion] = useState('')
  const [build, setBuild] = useState<{ date: string; commit: string } | null>(null)
  const [local, setLocal] = useState<LocalScan | null>(null)
  const [looking, setLooking] = useState(false)
  const [proton, setProton] = useState<{ proton?: string; error?: string } | null>(null)
  // The section shown (before any early return: hooks run in the same order every time).
  // "Learn more" on the statistics card opens its section (sessionStorage settingsAt).
  const [at, setAt] = useState<'look' | 'language' | 'game' | 'downloads' | 'catalog' | 'stats' | 'supporter' | 'author' | 'modding' | 'maintainer'>(() => {
    const want = sessionStorage.getItem('settingsAt')
    sessionStorage.removeItem('settingsAt')
    return want === 'stats' || want === 'catalog' || want === 'supporter' || want === 'language' ? want : 'look'
  })

  useEffect(() => {
    window.api.getSettings().then(setSettings)
    window.api.appVersion().then(setVersion)
    window.api.appBuild().then(setBuild)
    window.api.localFiles().then(setLocal)
  }, [])
  useEffect(() => {
    window.api.protonInfo().then(setProton)
  }, [settings?.protonPath, data.scan?.gamePath])
  if (!settings) return null

  const save = async (next: Settings) => {
    setSettings(next)
    await window.api.saveSettings(next)
    onSaved(next)
    setSaved(true)
    data.rescan()
  }

  const modding = settings.modding !== false
  const sections = [
    { id: 'look' as const, title: t('Look'), sub: t('Colours and pictures') },
    { id: 'language' as const, title: t('Language'), sub: languageName() },
    { id: 'game' as const, title: t('Game'), sub: data.scan?.gamePath ? t('Found') : t('Not found') },
    { id: 'downloads' as const, title: t('Downloads'), sub: t('Your folders, LoversLab') },
    { id: 'catalog' as const, title: t('Updates'), sub: t('App and catalog') },
    { id: 'stats' as const, title: t('Statistics'), sub: statsOn(settings) ? t('On · anonymous') : t('Off') },
    { id: 'supporter' as const, title: t('Supporter'), sub: data.supporter ? t('Astrolabe unlocked') : t('For Ko-fi supporters') },
    { id: 'author' as const, title: t('Mod author'), sub: data.author?.ok ? t('Your key works') : t('For mod authors') },
    { id: 'modding' as const, title: t('Modding'), sub: modding ? t('On') : t('Off') },
    { id: 'maintainer' as const, title: t('Maintainer'), sub: data.maintainer ? t('Token works') : t('Review contributions') }
  ]
  return (
    <div className="camp set">
      <aside className="roster">
        <div className="roster-head"><h2>{t('Settings')}</h2></div>
        <div className="roster-list">
          {sections.map((x) => (
            <div key={x.id} className={`check-item${at === x.id ? ' on' : ''}`} onClick={() => setAt(x.id)}>
              <span className="tx"><b>{x.title}</b><small>{x.sub}</small></span>
            </div>
          ))}
        </div>
      </aside>
      <div className="content settings set-main">
        {at === 'look' && <LookSetting />}
        {at === 'language' && <LanguageSetting settings={settings} save={save} />}
        {at === 'game' && <>
      <section>
        <h2>{t('Game folder')}</h2>
        <p className="small muted">{t('Found through Steam. Choose it only if that fails.')}</p>
        <p>{data.scan?.gamePath ?? t('Not found')}</p>
        <button
          onClick={async () => {
            const dir = await window.api.pickFolder()
            if (dir) await save({ ...settings, gamePath: dir })
          }}
        >
          {t('Choose folder…')}
        </button>{' '}
        {settings.gamePath && <button onClick={() => save({ ...settings, gamePath: undefined })}>{t('Use auto-detection')}</button>}
      </section>
      <section>
        <h2>{t('Protection from a game bug')}</h2>
        <p className="small muted">{t('Since 9.0 one form of text search in mod scripts makes the game crash some time later. When a mod in your playset uses it, the app loads a small script that prevents this.')}</p>
        <label className="toggle">
          <input type="checkbox" checked={settings.scriptGuard !== false} onChange={(e) => void save({ ...settings, scriptGuard: e.target.checked })} /> {t('Prevent these crashes')}
        </label>
        <p className="small muted">{t('In multiplayer, everyone should have the same setting.')}</p>
      </section>
      {proton && (
        <section>
          <h2>Proton</h2>
          <p className="small muted">
            {t('This is the Linux version. If something does not work, please tell us.')}{' '}
            {t('The app starts the game with the Proton Steam uses for it. Choose another Proton folder only if the game does not start.')}
          </p>
          <p>{proton.proton ?? t('Not found')}</p>
          {proton.error && <p className="small warn-text">{proton.error}</p>}
          <button
            onClick={async () => {
              const dir = await window.api.pickFolder(t('Choose a Proton folder (it has a file called "proton")'))
              if (dir) await save({ ...settings, protonPath: dir })
            }}
          >
            {t('Choose Proton folder…')}
          </button>{' '}
          {settings.protonPath && <button onClick={() => save({ ...settings, protonPath: undefined })}>{t("Use Steam's choice")}</button>}
        </section>
      )}
        </>}
        {at === 'downloads' && <>
      <section>
        <h2>{t('Files you already have')}</h2>
        <p className="small muted">{t('Folders with mod downloads (packs or archives). Installing takes a file from here before downloading it.')}</p>
        {(() => {
          const folders = settings.sourceFolders ?? local?.folders.map((f) => f.path) ?? []
          const look = async (next?: Settings) => {
            if (next) await save(next)
            setLooking(true)
            setLocal(await window.api.localFiles(true))
            setLooking(false)
          }
          return (
            <>
              <ul className="source-folders">
                {folders.map((f) => {
                  const s = local?.folders.find((x) => x.path === f)
                  return (
                    <li key={f}>
                      <code>{f}</code>
                      <span className={`small ${s?.error && !s.files ? 'warn-text' : 'muted'}`}>{s ? `${tn(s.files, '{n} file', '{n} files')} · ${tn(s.packs, '{n} pack', '{n} packs')}${s.error ? ` · ${s.error}` : ''}` : t('not looked at yet')}{!settings.sourceFolders && ` · ${t('suggested')}`}</span>
                      <button className="link" onClick={() => void look({ ...settings, sourceFolders: folders.filter((x) => x !== f) })}>{t('Remove')}</button>
                    </li>
                  )
                })}
                {!folders.length && <li className="small muted">{t('No folders. Installing always downloads.')}</li>}
              </ul>
              <p>
                <button onClick={async () => {
                  const dir = await window.api.pickFolder(t('Choose a folder with mod downloads'))
                  if (dir && !folders.includes(dir)) await look({ ...settings, sourceFolders: [...folders, dir] })
                }}>{t('Add folder…')}</button>{' '}
                <button disabled={looking} onClick={() => void look()}>{looking ? t('Looking…') : t('Look again')}</button>{' '}
                {local && <span className="small muted">{t('last looked {when}', { when: new Date(local.scannedAt).toLocaleString() })}</span>}
              </p>
            </>
          )
        })()}
        <label className="toggle"><input type="radio" name="source-mode" checked={!settings.sourceMove} onChange={() => save({ ...settings, sourceMove: false })} /> {t('Copy the file into the game (your folder stays as it is)')}</label>
        <label className="toggle"><input type="radio" name="source-mode" checked={!!settings.sourceMove} onChange={() => save({ ...settings, sourceMove: true })} /> {t('Move it (saves disk space; an archive moves only when the playset uses all of it)')}</label>
        <label className="toggle"><input type="checkbox" checked={settings.preferNewer !== false} onChange={(e) => save({ ...settings, preferNewer: e.target.checked })} /> {t('Download the new version when my copy is older than the one on the mod’s page')}</label>
      </section>
      <section>
        <h2>{t('LoversLab downloads')}</h2>
        <label className="toggle">
          <input type="checkbox" checked={settings.autoLoversLab !== false} onChange={(e) => save({ ...settings, autoLoversLab: e.target.checked })} />
          {t('Download all missing LoversLab mods of a playset in one go')}
        </label>
        <p className="small muted">{t('One window works through the list with your LoversLab account. Off: one window per mod, you click the download.')}</p>
      </section>
        </>}
        {at === 'catalog' && <>
      <section>
        <h2>{t('App updates')}</h2>
        <label className="toggle">
          <input type="checkbox" checked={settings.autoUpdate !== false} onChange={(e) => void save({ ...settings, autoUpdate: e.target.checked })} />
          {t('Install new versions automatically')}
        </label>
        <p className="small muted">{t('A new version downloads in the background and installs when you close the app – or right away with “Restart now”. Off: a card tells you about it and links the download page. The portable version cannot update itself.')}</p>
      </section>
      <section>
        <h2>{t('Catalog updates')}</h2>
        <p className="small muted">{t('Only to try another catalog: the address of its catalog.json.')}</p>
        <input
          className="wide"
          placeholder="https://…/catalog.json"
          value={settings.catalogUrl ?? ''}
          onChange={(e) => setSettings({ ...settings, catalogUrl: e.target.value })}
          onBlur={() => save(settings)}
        />
      </section>
      <section>
        <h2>{t('Contributions')}</h2>
        <p className="small muted">{t('GitHub repository (owner/name) that gets suggestions, feedback and rules as issues.')}</p>
        <input
          className="wide"
          placeholder={DEFAULTS.contribRepo || 'owner/repository'}
          value={settings.contribRepo ?? ''}
          onChange={(e) => setSettings({ ...settings, contribRepo: e.target.value.trim() })}
          onBlur={() => save(settings)}
        />
        <p className="small muted">{t('Relay that sends without a GitHub account (only to test another one).')}</p>
        <input
          className="wide"
          placeholder={DEFAULTS.relayUrl || 'https://…workers.dev'}
          value={settings.relayUrl ?? ''}
          onChange={(e) => setSettings({ ...settings, relayUrl: e.target.value.trim() })}
          onBlur={() => save(settings)}
        />
      </section>
        </>}
        {at === 'supporter' && <SupporterSettings />}
        {at === 'author' && <AuthorSettings />}
        {at === 'modding' && (
          <section>
            <h2>{t('Modding')}</h2>
            <label className="toggle">
              <input type="checkbox" checked={modding} onChange={(e) => void save({ ...settings, modding: e.target.checked })} />
              {t('Show the Modding tab')}
            </label>
            <p className="small muted">{t('Tools for people who make mods: all events of a mod with their pictures, what starts them and what follows, to look at and – in your own packs – to edit.')}</p>
            {modding && <button onClick={() => data.goTab('modding')}>{t('Open Modding')}</button>}
          </section>
        )}
        {at === 'stats' && <StatsSetting settings={settings} save={save} />}
        {at === 'maintainer' && <Maintainer repo={settings.contribRepo || DEFAULTS.contribRepo} />}
        {saved && <p className="small muted">{t('Saved. Catalog changes apply after restarting the app.')}</p>}
      </div>
      <aside className="side">
        <div className="pad">
          <h3 className="fd side-title">WH3 Lewd Mod Manager</h3>
          <div className="kv">
            <span>{t('Version')}</span><span>{version}</span>
            {build && <><span>{t('Built')}</span><span>{build.date}{build.commit ? ` · ${build.commit}` : ''}</span></>}
            <span>{t('Catalog')}</span><span>{t('{n} mods · {date}', { n: data.catalog.mods.filter((m) => m.kind !== 'collection').length, date: data.catalog.generatedAt.slice(0, 10) })}</span>
          </div>
          <div className="row-links">
            <a onClick={() => window.api.openExternal(`https://github.com/${DEFAULTS.contribRepo}/releases`)}>{t('Releases')}</a>
            <a onClick={() => window.api.openExternal(SUPPORT_URL)}>♥ {t('Support this app')}</a>
          </div>
          {version && <ChangelogSide current={version} />}
        </div>
      </aside>
    </div>
  )
}

/**
 * Maintainer access: with a GitHub token that may edit the catalog repository's issues, the app shows the Review tab
 * (shared setups and contributions waiting for a decision). The token is typed in here by the maintainer, stored
 * encrypted by the main process and only sent to GitHub.
 */
function Maintainer({ repo }: { repo: string }) {
  const [status, setStatus] = useState<MaintainerStatus | null>(null)
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { window.api.maintainerStatus().then(setStatus) }, [])
  const changed = (s: MaintainerStatus) => {
    setStatus(s)
    window.dispatchEvent(new Event('maintainer-changed'))
  }
  return (
    <section>
      <h2>{t('Maintainer')}</h2>
      <p className="small muted">
        {t('For catalog maintainers. A GitHub token that may edit the issues of {repo} adds the Review tab. It is stored encrypted on this PC and sent only to GitHub.', { repo })}
      </p>
      {status?.hasToken ? (
        <p className="small">
          <span className={status.ok ? 'ok-text' : 'warn-text'}>{status.ok ? '✓ ' : ''}{status.message}</span>{' '}
          <a onClick={async () => changed(await window.api.clearMaintainerToken())}>{t('Remove token')}</a>
        </p>
      ) : null}
      {status?.ok && <InviteAuthors />}
      {status?.ok && <SupporterCodes />}
      {status?.hasToken ? null : (
        <>
          <input className="wide" type="password" placeholder="github_pat_…" value={token} onChange={(e) => setToken(e.target.value)} />{' '}
          <button disabled={!token.trim() || busy} onClick={async () => {
            setBusy(true)
            const s = await window.api.setMaintainerToken(token)
            setBusy(false)
            if (s.hasToken) setToken('')
            changed(s)
          }}>{busy ? t('Checking…') : t('Save and check')}</button>
          {status?.message && <p className="small warn-text">{status.message}</p>}
          <p className="small muted">
            {t('How to make one: GitHub → Settings → Developer settings → Fine-grained tokens → Generate new token → Repository access: only {repo} → Permissions: Issues “Read and write”.', { repo })}
          </p>
        </>
      )}
    </section>
  )
}
