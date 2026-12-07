import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/cormorant-garamond/600.css'
import '@fontsource/cormorant-garamond/700.css'
import '@fontsource/cormorant-garamond/600-italic.css'
import '@fontsource/cormorant-garamond/700-italic.css'
import './styles.css'
import './design.css'
import { applyLook } from './look'

// The chosen look before the first paint, so the app never flashes the other one.
applyLook()

// Images show a loading placeholder (styles.css) until they have loaded or failed.
for (const type of ['load', 'error']) {
  document.addEventListener(type, (e) => {
    if (e.target instanceof HTMLImageElement) e.target.dataset.done = '1'
  }, true)
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
