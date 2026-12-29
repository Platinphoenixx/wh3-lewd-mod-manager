import { useEffect, useState } from 'react'

/**
 * The app's words in other languages. A text is its own key: `t('Who will you play?')`, `t('{n} mods', { n })`.
 * A translation is a plain list "English → translated" (translations/<lang>.json in the catalog repository, sent in by
 * players through the app like other contributions); what it lacks stays English. English needs no file.
 */
export type Translation = { language: string; name: string; strings: Record<string, string> }

let current: Translation | null = null
const EVENT = 'wh3lmm-language'

export function setTranslation(tr: Translation | null): void {
  current = tr
  document.documentElement.lang = tr?.language ?? 'en'
  window.dispatchEvent(new Event(EVENT))
}

export function t(text: string, vars?: Record<string, string | number>): string {
  const s = current?.strings[text] || text
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s
}

/**
 * Marks a text for translation where it is defined (a table of labels) without translating it there; `t(LABEL[x])`
 * translates it where it is shown. app/scripts/i18n-template.mjs collects t(), tn() and mark() texts.
 */
export const mark = (text: string): string => text

/** Plural: `tn(n, '{n} mod', '{n} mods')`; more {placeholders} in `vars`. */
export function tn(n: number, one: string, many: string, vars?: Record<string, string | number>): string {
  return t(n === 1 ? one : many, { ...vars, n })
}

/** Re-renders a component when the language changes. */
export function useLanguage(): string {
  const [lang, setLang] = useState(current?.language ?? 'en')
  useEffect(() => {
    const on = () => setLang(current?.language ?? 'en')
    window.addEventListener(EVENT, on)
    return () => window.removeEventListener(EVENT, on)
  }, [])
  return lang
}

/** The name of the language the app shows ("Deutsch"), English without a translation. */
export const languageName = (): string => current?.name ?? 'English'
