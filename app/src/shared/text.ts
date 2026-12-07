/**
 * Words the shared code builds for the player (a step's title, why a mod is suggested, what a check found). The
 * renderer connects them to the player's language (`setTranslator(t)` in renderer/src/main.tsx); the main process and
 * the tests never do, so they stay English – as must everything sent to modders or servers (reports, issues), which
 * therefore never goes through say().
 *
 *   say('Pick {name}'s look', { name })      sayN(n, '{n} mod', '{n} mods')      mark('Looks') – a label in a table
 *
 * app/scripts/i18n-template.mjs collects these texts like the renderer's t().
 */
type Vars = Record<string, string | number>
const fill = (s: string, vars?: Vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s)

let translate: (text: string, vars?: Vars) => string = fill

export function setTranslator(fn: (text: string, vars?: Vars) => string): void {
  translate = fn
}

export const say = (text: string, vars?: Vars): string => translate(text, vars)
export const sayN = (n: number, one: string, many: string): string => translate(n === 1 ? one : many, { n })
/** Marks a text where it is defined; whoever shows it passes it through say() or t(). */
export const mark = (text: string): string => text
