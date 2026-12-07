// Collects every English text the app shows through t(), tr(), tn() and mark() (src/renderer/src/i18n.ts) into
//   src/renderer/src/i18n-template.json  – bundled: the "Help translate" list in Settings
//   ../translations/template.json        – the catalog repository's list; the index says how much each language covers
// Run after changing texts: node scripts/i18n-template.mjs   (prints calls whose texts it could not find)
//
// Besides literal texts it understands t(a ? 'x' : 'y'), tables of labels – t(KIND_LABEL[k]) takes every text value of
// the table (defined in the same file or in src/shared) – and t(x.label), which takes every `label: '…'` of the file.
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const app = join(dirname(fileURLToPath(import.meta.url)), '..')
const src = join(app, 'src', 'renderer', 'src')
const files = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? files(join(d, e.name)) : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [join(d, e.name)] : [])

const BT = '\x60'
const BS = '\\'
const NL = '\n'
// A JS string literal: '…', "…" or `…` without ${}.
const LIT = String.raw`('(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|\x60(?:\\.|[^\x60\\$])*\x60)`
const ONE = new RegExp(String.raw`(?<![\w.$])(?:t|tr|mark|say)\(\s*` + LIT, 'g')
const PLURAL = new RegExp(String.raw`(?<![\w.$])(?:tn|sayN)\(\s*[^,()]+(?:\([^()]*\))?[^,()]*,\s*` + LIT + String.raw`\s*,\s*` + LIT, 'g')
const ANY = /(?<![\w.$])(t|tr|tn|mark|say|sayN)\(/g
const BRANCH = new RegExp(String.raw`[?:]\s*` + LIT, 'g')
const VALUE = new RegExp(String.raw`(?:[:\[,]|=>)\s*` + LIT + String.raw`(?!\s*:)`, 'g')
const value = (lit) => new Function(`return ${lit}`)()

/** Skips a string literal starting at code[i]; returns the index of its closing quote. */
const skipString = (code, i) => {
  const q = code[i]
  for (i++; i < code.length && code[i] !== q; i++) if (code[i] === BS) i++
  return i
}
/** The text between a call's parentheses (from = just after the opening one). */
const inner = (code, from) => {
  let depth = 1, i = from
  for (; i < code.length && depth; i++) {
    const c = code[i]
    if (c === '(') depth++
    else if (c === ')') depth--
    else if (c === "'" || c === '"' || c === BT) i = skipString(code, i)
  }
  return code.slice(from, i - 1)
}
/** An object or array literal starting at code[at]. */
const block = (code, at) => {
  let depth = 0, i = at
  for (; i < code.length; i++) {
    const c = code[i]
    if (c === '{' || c === '[' || c === '(') depth++
    else if (c === '}' || c === ']' || c === ')') { if (!--depth) break }
    else if (c === "'" || c === '"' || c === BT) i = skipString(code, i)
  }
  return code.slice(at, i + 1)
}

const shared = [...files(src), ...files(join(app, 'src', 'shared'))].map((f) => readFileSync(f, 'utf8'))
const tableTexts = (code, name) => {
  const def = new RegExp(String.raw`(?:^|\n)\s*(?:export\s+)?const\s+` + name + String.raw`\b(?:\s*:[^\n]*?)?\s*=(?![=>])\s*`)
  for (const c of [code, ...shared]) {
    const d = def.exec(c)
    if (!d) continue
    const open = d.index + d[0].length
    if (c[open] !== '{' && c[open] !== '[') continue
    return [...block(c, open).matchAll(VALUE)].map((m) => value(m[1]))
  }
  return null
}

const texts = new Map() // English → files
const dynamic = []
// The renderer's files (t, tn, mark from ./i18n) and the shared code's (say, sayN, mark from ./text).
for (const f of [...files(src), ...files(join(app, 'src', 'shared'))]) {
  const code = readFileSync(f, 'utf8')
  const name = relative(src, f).replace(/\\/g, '/').replace(/^\.\.\/\.\.\//, '')
  if (name === 'i18n.ts' || name === 'shared/text.ts') continue
  // Only files that import the helpers count (another function called t would be noise).
  if (!/from '\.\/i18n'|from "\.\/i18n"|from '\.\/text'|from '@shared\/text'/.test(code)) continue
  const add = (s) => { if (s.trim()) (texts.get(s) ?? texts.set(s, new Set()).get(s)).add(name) }
  const seen = new Set()
  for (const m of code.matchAll(ONE)) { add(value(m[1])); seen.add(m.index) }
  for (const m of code.matchAll(PLURAL)) { add(value(m[1])); add(value(m[2])); seen.add(m.index) }
  for (const m of code.matchAll(ANY)) {
    if (seen.has(m.index)) continue
    const arg = inner(code, m.index + m[0].length)
    const branches = [...arg.matchAll(BRANCH)]
    if (branches.length) { for (const b of branches) add(value(b[1])); continue }
    const table = /^\s*([A-Z][A-Z0-9_]+)\s*[[.]/.exec(arg)
    const found = table && tableTexts(code, table[1])
    if (found?.length) { found.forEach(add); continue }
    if (m[1] === 'tn' || m[1] === 'sayN') {
      const lits = [...arg.matchAll(new RegExp(String.raw`,\s*` + LIT + String.raw`\s*(?=,|$)`, 'g'))]
      if (lits.length >= 2) { lits.slice(-2).forEach((x) => add(value(x[1]))); continue }
    }
    // A label from a list being mapped just before: NAME.map(…, Object.entries(NAME).map(…, ([[…]] as const).map(…
    if (/^\s*\w+\s*$/.test(arg)) {
      let from = m.index
      for (let k = 0; k < 3 && from > 0; k++) from = code.lastIndexOf(NL, from - 1)
      const before = code.slice(from + 1, m.index)
      const lists = [...before.matchAll(/(?:\b([A-Z][A-Z0-9_]+)|Object\.(?:entries|values)\(([A-Z][A-Z0-9_]+)\))\)?\.map\(/g)]
      const list = lists.at(-1)
      const named = list && tableTexts(code, list[1] ?? list[2])
      if (named?.length) { named.forEach(add); continue }
      const at = before.includes('([[') ? before.lastIndexOf('([[') : Math.max(before.lastIndexOf('{['), before.replace(/\.map\(\(\[/g, '.map((#').lastIndexOf('(['))
      if (at >= 0) {
        const lits = [...block(before, at + 1).matchAll(new RegExp(LIT, 'g'))].map((x) => value(x[1]))
        if (lits.length) { lits.forEach(add); continue }
      }
    }
    // settingLabel(…), levelLabel(…): the game settings' names.
    if (/^\s*(settingLabel|levelLabel)\(/.test(arg)) { tableTexts(code, 'GAME_SETTINGS')?.forEach(add); continue }
    // t(x.label): every `label: '…'` of the file, else of src/shared.
    const prop = /^\s*[\w.!?]+\.(\w+)\s*$/.exec(arg)
    if (prop) {
      const re = new RegExp(String.raw`\b` + prop[1] + String.raw`\s*:\s*` + LIT, 'g')
      let vals = [...code.matchAll(re)].map((x) => value(x[1]))
      if (!vals.length) vals = shared.flatMap((c) => [...c.matchAll(re)].map((x) => value(x[1])))
      if (vals.length) { vals.forEach(add); continue }
    }
    // A variable in a file that marks its texts where they are defined.
    if (/^\s*\w+\s*$/.test(arg) && /(?<![\w.$])mark\(/.test(code)) continue
    const line = code.slice(0, m.index).split('\n').length
    dynamic.push(`${name}:${line}  ${code.slice(m.index, m.index + 70).split('\n')[0]}`)
  }
}

const strings = Object.fromEntries([...texts.keys()].sort((a, b) => a.localeCompare(b)).map((k) => [k, [...texts.get(k)].sort()]))
const bundled = JSON.stringify({ strings }, null, 1) + '\n'
const repo = join(app, '..', 'translations')
const listed = JSON.stringify({ strings: Object.fromEntries(Object.keys(strings).map((k) => [k, ''])) }, null, 1) + '\n'
// --check (npm test): only says whether the files are current, so a changed text cannot ship without its template.
if (process.argv.includes('--check')) {
  const read = (f) => { try { return readFileSync(f, 'utf8').replace(/\r\n/g, '\n') } catch { return '' } }
  const stale = read(join(src, 'i18n-template.json')) !== bundled || read(join(repo, 'template.json')) !== listed
  if (stale) console.log('The text templates are out of date: run node scripts/i18n-template.mjs')
  if (dynamic.length) console.log(`Texts not found:\n${dynamic.join('\n')}`)
  process.exit(stale || dynamic.length ? 1 : 0)
}
writeFileSync(join(src, 'i18n-template.json'), bundled)
mkdirSync(repo, { recursive: true })
writeFileSync(join(repo, 'template.json'), listed)
console.log(`${texts.size} texts`)
if (dynamic.length) console.log(`\nTexts not found (mark() them where they are defined, or check by hand):\n${dynamic.join('\n')}`)
