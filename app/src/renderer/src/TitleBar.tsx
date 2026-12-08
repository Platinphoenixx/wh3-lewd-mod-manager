import { useEffect, useState } from 'react'
import appIcon from './assets/wh3lmm-icon.png'
import { t } from './i18n'
import { SlaMark, useLook } from './look'

/**
 * The window has no system frame (main/index.ts): this bar is where it is dragged, double-clicked to maximize, and
 * minimized, maximized or closed. Its colours follow the look.
 */
/** `who`: the mod author's name and seal in the Exalted look. */
export function TitleBar({ who }: { who?: React.ReactNode }) {
  const [max, setMax] = useState(false)
  useEffect(() => {
    void window.api.winIsMax().then(setMax)
    return window.api.onWinMax(setMax)
  }, [])
  // Slaanesh: the game's Slaanesh mark (or the rosette) and the look's motto instead of the app's icon.
  const slaanesh = useLook() === 'slaanesh'
  return (
    <div className="titlebar" onDoubleClick={() => void window.api.winToggleMax()}>
      {slaanesh ? <SlaMark /> : <img className="tb-icon" src={appIcon} alt="" />}
      {who ? <span className="tb-who">{who}</span> : <span className="tb-name">WH3 Lewd Mod Manager</span>}
      {slaanesh && !who && <span className="tb-motto">{t('Excess in all things')}</span>}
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
