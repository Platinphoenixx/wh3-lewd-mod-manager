/**
 * Does a Lua script call `string.find` with all four arguments (`string.find(s, "x", 1, true)`, `s:find("x", 1, true)`, or a
 * local name for it, `find(s, "x", 1, true)`)? Counts the arguments, minding strings, brackets and comments.
 */
export function callsWideFind(lua: string): boolean {
  const call = /(:\s*|\bstring\s*\.\s*|(?<![\w.:]))find\s*\(/g
  for (let m = call.exec(lua); m; m = call.exec(lua)) {
    if (inComment(lua, m.index)) continue
    if (argumentsAt(lua, call.lastIndex) >= (m[1].startsWith(':') ? 3 : 4)) return true
  }
  return false
}

/** After "--" on its line (a "--" inside a string does not count). */
function inComment(lua: string, at: number): boolean {
  const line = lua.slice(lua.lastIndexOf('\n', at - 1) + 1, at)
  return /--/.test(line.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""'))
}

/** How many arguments the call has whose "(" ends at `from`; 0 when it never closes. */
function argumentsAt(lua: string, from: number): number {
  let depth = 0
  let commas = 0
  let any = false
  for (let i = from; i < lua.length && i < from + 2000; i++) {
    const c = lua[i]
    if (c === '"' || c === "'") {
      any = true
      for (i++; i < lua.length && lua[i] !== c; i++) if (lua[i] === '\\') i++
    } else if (c === '-' && lua[i + 1] === '-') {
      const end = lua.indexOf('\n', i)
      if (end < 0) return 0
      i = end
    } else if (c === '(' || c === '{' || c === '[') {
      any = true
      depth++
    } else if (c === ')' || c === '}' || c === ']') {
      if (!depth) return any ? commas + 1 : 0
      depth--
    } else if (c === ',' && !depth) commas++
    else if (c.trim()) any = true
  }
  return 0
}
