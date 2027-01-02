import { useEffect, useRef, useState } from 'react'
import appIcon from './assets/wh3lmm-icon.png'
import { warp } from './warp'
import { t } from './i18n'
import { SlaMark, useLook } from './look'

/**
 * The window has no system frame (main/index.ts): this bar is where it is dragged, double-clicked to maximize, and
 * minimized, maximized or closed. Its colours follow the look.
 */
/**
 * `who`: the mod author's name and seal in the Exalted look. Next to the name the app's version (mocks/ver1–3): a click
 * opens Settings → Updates; once a new version is downloaded it reads "0.5.0 → 0.5.1 · Restart" and installs it.
 */
export function TitleBar({ who, openUpdates }: { who?: React.ReactNode; openUpdates?: () => void }) {
  const [max, setMax] = useState(false)
  const [version, setVersion] = useState('')
  const [ready, setReady] = useState<string | null>(null)
  useEffect(() => {
    void window.api.appVersion().then(setVersion)
    return window.api.onUpdateReady((u) => setReady(u.version))
  }, [])
  useEffect(() => {
    void window.api.winIsMax().then(setMax)
    return window.api.onWinMax(setMax)
  }, [])
  // Slaanesh: the game's Slaanesh mark (or the rosette) and the look's motto instead of the app's icon.
  const look = useLook()
  const slaanesh = look === 'slaanesh'
  const clicks = useRef<number[]>([]) // five clicks on the Warpstone mark let the swarm out
  return (
    <div className="titlebar" onDoubleClick={() => void window.api.winToggleMax()}>
      {look === 'warpstone' && <i className="warp-mark" aria-hidden="true" onDoubleClick={(e) => e.stopPropagation()} onClick={() => { const now = Date.now(); clicks.current = [...clicks.current.filter((x) => now - x < 3000), now]; if (clicks.current.length >= 5) { clicks.current = []; warp('swarm') } }} />}
      {slaanesh ? <SlaMark /> : <img className="tb-icon" src={appIcon} alt="" />}
      {who ? <span className="tb-who">{who}</span> : <span className="tb-name">WH3 Lewd Mod Manager</span>}
      {slaanesh && !who && <span className="tb-motto">{t('Excess in all things')}</span>}
      {look === 'warpstone' && !who && <span className="tb-motto">{t('Yes-yes, more mods!')}</span>}
      {version && (ready
        ? <span className="tb-ver ready" title={t('Version {v} is ready – click to restart and install it', { v: ready })} onClick={() => void window.api.installUpdate()} onDoubleClick={(e) => e.stopPropagation()}>{version} → {ready} · {t('Restart')}</span>
        : <span className="tb-ver" title={t('Version {v} – Settings → Updates', { v: version })} onClick={openUpdates} onDoubleClick={(e) => e.stopPropagation()}>{version}</span>)}
      <div className="tb-buttons" onDoubleClick={(e) => e.stopPropagation()}>
        <button title={t('Minimize')} onClick={() => void window.api.winMinimize()}>
          <svg viewBox="0 0 10 10"><path d="M1 5.5h8" /></svg>
        </button>
        <button title={max ? t('Restore') : t('Maximize')} onClick={() => void window.api.winToggleMax()}>
          {max
            ? <svg viewBox="0 0 10 10"><path d="M2.5 3.5h5v5h-5z M3.5 3.5V1.5h5v5h-1" /></svg>
            : <svg viewBox="0 0 10 10"><path d="M1.5 1.5h7v7h-7z" /></svg>}
        </button>
        <button className="tb-close" title={t('Close')} onClick={() => void window.api.winClose()}>
          <svg viewBox="0 0 10 10"><path d="M1.5 1.5l7 7M8.5 1.5l-7 7" /></svg>
        </button>
      </div>
    </div>
  )
}
