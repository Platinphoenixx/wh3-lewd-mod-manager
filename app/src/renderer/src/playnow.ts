/** ▶ Play from outside the playset (bottom bar, start page, a crash card): the editor of that playset starts it once the
 * game's folder has been read. The event reaches an editor that is already open, which would not mount again. */
export const PLAY_NOW_EVENT = 'wh3lmm:play-now'

/** The same, with these mods (and what needs them) switched off first: "Switch the added ones off and play" after a crash. */
export function offAndPlayNow(profileId: string, keys: string[]): void {
  sessionStorage.setItem('playNowOff', JSON.stringify(keys))
  playNow(profileId)
}

/** `save`: a campaign save to load right away (Continue.tsx). */
export function playNow(profileId: string, moved?: string[], save?: string): void {
  sessionStorage.setItem('playNow', profileId)
  if (save) sessionStorage.setItem('playNowSave', save)
  else sessionStorage.removeItem('playNowSave')
  if (moved) sessionStorage.setItem('playNowMoved', JSON.stringify(moved))
  window.dispatchEvent(new Event(PLAY_NOW_EVENT))
}
