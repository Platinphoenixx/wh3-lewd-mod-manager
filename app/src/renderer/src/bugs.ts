/**
 * The last errors of this run, for "Report a bug": script errors, failed promises, a page that broke (PageGuard) and the
 * error cards the player saw. Kept in memory only; nothing is sent unless the player sends a report.
 */
const KEEP = 5
const errors: { at: number; text: string }[] = []

export function noteError(text: string): void {
  if (!text.trim() || errors.at(-1)?.text === text) return
  errors.push({ at: Date.now(), text })
  if (errors.length > KEEP) errors.shift()
}
export const lastErrors = () => [...errors]

const said = (e: unknown) => (e instanceof Error ? [e.message, ...(e.stack ?? '').split('\n').filter((l) => /^\s*at /.test(l)).slice(0, 3).map((l) => l.trim())].join(' | ') : String(e))

export function watchErrors(): void {
  window.addEventListener('error', (e) => {
    // The browser's own note that a layout took a second round; nothing is broken.
    if (!/ResizeObserver loop/.test(e.message)) noteError(e.error ? said(e.error) : e.message)
  })
  window.addEventListener('unhandledrejection', (e) => noteError(said(e.reason)))
}

/** Opens the dialog from anywhere (the menu bar's button, a page that broke). */
export const OPEN_BUG_EVENT = 'wh3lmm:bug'
export const reportBug = () => window.dispatchEvent(new Event(OPEN_BUG_EVENT))
