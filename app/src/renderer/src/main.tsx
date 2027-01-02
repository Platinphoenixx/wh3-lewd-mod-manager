import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/barlow/500.css'
import '@fontsource/barlow/600.css'
import '@fontsource/barlow/700.css'
import '@fontsource/barlow/600-italic.css'
import '@fontsource/barlow/700-italic.css'
import './styles.css'
import './design.css'
import './skins.css'
import './warpstone.css'
import { watchErrors } from './bugs'
import { applyLook } from './look'
import { setTranslation, t } from './i18n'
import { setTranslator } from '@shared/text'

// Words the shared code builds for the player follow the language too.
setTranslator(t)

// The chosen look before the first paint, so the app never flashes the other one.
applyLook()

// The last errors, for "Report a bug" (kept in memory only).
watchErrors()

// Images show a loading placeholder (styles.css) until they have loaded or failed.
for (const type of ['load', 'error']) {
  document.addEventListener(type, (e) => {
    if (e.target instanceof HTMLImageElement) e.target.dataset.done = '1'
  }, true)
}

// The player's language from the kept copy, so the first paint is already in it; a newer file is fetched for the next start. The first
// start of a new version waits for that file (2.5 s at most): the kept one lacks the version's new texts, which would stay English.
const TR_VERSION = 'trVersion'
async function language(): Promise<void> {
  try {
    const lang = (await window.api.getSettings()).language
    if (!lang) return
    const mine = `${lang} ${await window.api.appVersion()}`
    const fresh = window.api.translation(lang, true).catch(() => null)
    if (localStorage.getItem(TR_VERSION) !== mine) {
      const got = await Promise.race([fresh, new Promise<null>((r) => setTimeout(() => r(null), 2500))])
      if (got) {
        setTranslation(got)
        if (!got.offline) localStorage.setItem(TR_VERSION, mine)
        return
      }
    }
    setTranslation(await window.api.translation(lang))
  } catch {
    // English then
  }
}

void language().then(() => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
))
