import { expect, it } from 'vitest'
import { callsWideFind } from './luafind'

it('finds calls of string.find with four arguments', () => {
  for (const s of [
    'if string.find(path, "unit_card", 1, true) then', 'subtype:find("quest_battle", 1, true)', 'local i = text:find(needle, at, true) or 0',
    'return string.find(str, pattern, start, plain) == start', 'string . find ( a(b, c), "x,)", 1, true )', 'local find = string.find\nfind(s, "x", 1, true)',
    's:find(\n  "x", -- a word, with a comma\n  1,\n  true)', '("x"):find("a", 1, false)', 'print("--") s:find("x", 1, true)'
  ]) expect(callsWideFind(s), s).toBe(true)
})

it('leaves the others alone', () => {
  for (const s of [
    'string.find(name, ":")', 'string.find(filename, "\\\\", pointer)', 's:find("a,b,c")', 's:find("x", 1)', 'string.find(f(a, b, c), "x", 1)', 's:find({ 1, 2, 3 })',
    '-- s:find("x", 1, true)', 'find_uicomponent(a, b, c, d)', 'core:findall(a, b, c, d)', 'mymod.find(a, b, c, d)', 's:find("x", 1', ''
  ]) expect(callsWideFind(s), s).toBe(false)
})
