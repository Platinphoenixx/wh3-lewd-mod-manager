import type { OldMod } from '@shared/repair'
import { useEscape } from './escape'
import { t, tn } from './i18n'

/**
 * ▶ Play on a list with mods from before game 9.0 that stop the game (mocks/r4_play.png): the app writes the old table of
 * those it can repair again (main/repair.ts); the others are switched off.
 */
export function RepairDialog({ mods, onRepair, onOff, onAnyway, onClose }: {
  mods: OldMod[]; onRepair(): void; onOff(): void; onAnyway(): void; onClose(): void
}) {
  useEscape(onClose)
  const can = mods.filter((m) => m.state === 'repairable')
  return (
    <div className="modal-backdrop">
      <div className="modal repair-dialog" role="dialog" aria-modal="true">
        <h2>{tn(mods.length, '{n} mod stops the game since 9.0', '{n} mods stop the game since 9.0')}</h2>
        <p className="lead">{t('The data still has the old format.')}</p>
        <ul className="repair-list">
          {mods.map((m) => (
            <li key={m.key}>
              <b>{m.name}</b>
              {m.state === 'repairable' ? <span className="ok-text">{t('can be repaired')}</span> : <span className="warn-text">{can.length ? t('has more faults: will be switched off') : t('has more faults')}</span>}
            </li>
          ))}
        </ul>
        <div className="form-actions repair-foot">
          {can.length > 0 && <button className="primary" autoFocus onClick={onRepair}>{t('Repair and play')}</button>}
          <button className={can.length ? 'btn' : 'primary'} onClick={onOff}>{mods.length === 1 ? t('Switch it off and play') : t('Switch all off and play')}</button>
          <span className="spacer" />
          <button className="link" onClick={onAnyway}>{t('Play anyway')}</button>
          <button className="link" onClick={onClose}>{t('Cancel')}</button>
        </div>
      </div>
    </div>
  )
}
