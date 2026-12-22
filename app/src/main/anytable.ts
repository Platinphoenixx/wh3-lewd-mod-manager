import tables from './tables.json'
import { tableHead } from './repair'

/**
 * Any table of the game by its fields, for rules (modrules.ts): the rows with their keys, and the same file without some of them. The formats are RPFM's
 * public schema (tables.json, made by wh3-dev-tools/moddb/make_tables.mjs): table → version → fields' types, which of them are the key, names (0: those of
 * the version before). s text · o text that may be missing · w, q the same in wide letters · b yes/no · h i l whole numbers · H p P those that may be
 * missing · f d fractions · c a colour.
 */
type Format = [types: string, keys: number[], names: string | 0]
const FORMATS = tables as unknown as Record<string, Record<string, Format>>

export interface AnyRow { key: string; from: number; to: number; values: string[] }
export interface AnyTable { version: number; at: number; fields: string[]; keys: number[]; rows: AnyRow[] }

function formatOf(table: string, version: number): { types: string; keys: number[]; names: string[] } | null {
  const all = FORMATS[table]
  const f = all?.[version]
  if (!f) return null
  let names = f[2]
  if (!names) for (const v of Object.keys(all).map(Number).filter((v) => v < version).sort((a, b) => b - a)) if ((names = all[v][2])) break
  return { types: f[0], keys: f[1], names: names ? names.split(' ') : [] }
}

const short = (n: number): string => String(+n.toPrecision(7))

/** Null for a table or version the app does not know, or a file that is not what its header says. */
export function openAny(table: string, b: Buffer): AnyTable | null {
  const h = tableHead(b)
  const f = h && formatOf(table, h.version)
  if (!h || !f) return null
  const rows: AnyRow[] = []
  let i = h.at
  const text = (wide: boolean) => {
    const l = b.readUInt16LE(i) * (wide ? 2 : 1)
    const s = b.toString(wide ? 'utf16le' : 'utf8', i + 2, i + 2 + l)
    i += 2 + l
    return s
  }
  const there = () => b.readUInt8(i++) !== 0
  try {
    for (let r = 0; r < h.rows; r++) {
      const from = i
      const values: string[] = []
      for (const t of f.types) {
        switch (t) {
          case 's': values.push(text(false)); break
          case 'w': values.push(text(true)); break
          case 'o': values.push(there() ? text(false) : ''); break
          case 'q': values.push(there() ? text(true) : ''); break
          case 'b': values.push(there() ? 'yes' : 'no'); break
          case 'h': values.push(String(b.readInt16LE(i))); i += 2; break
          case 'i': values.push(String(b.readInt32LE(i))); i += 4; break
          case 'l': values.push(String(b.readBigInt64LE(i))); i += 8; break
          case 'H': if (there()) { values.push(String(b.readInt16LE(i))); i += 2 } else values.push(''); break
          case 'p': if (there()) { values.push(String(b.readInt32LE(i))); i += 4 } else values.push(''); break
          case 'P': if (there()) { values.push(String(b.readBigInt64LE(i))); i += 8 } else values.push(''); break
          case 'f': values.push(short(b.readFloatLE(i))); i += 4; break
          case 'd': values.push(short(b.readDoubleLE(i))); i += 8; break
          default: values.push(b.toString('hex', i, i + 4)); i += 4
        }
      }
      if (i > b.length) return null
      rows.push({ key: f.keys.map((k) => values[k]).join('|'), from, to: i, values })
    }
  } catch {
    return null
  }
  return i === b.length ? { version: h.version, at: h.at, fields: f.names, keys: f.keys, rows } : null
}

const count = (n: number) => { const c = Buffer.alloc(4); c.writeUInt32LE(n); return c }

/** The file without the rows of these keys (a key that comes twice goes twice); everything else byte for byte. Null when it cannot be read by row. */
export function withoutRows(table: string, b: Buffer, keys: Iterable<string>): { data: Buffer; missing: string[] } | null {
  const t = openAny(table, b)
  if (!t || !t.keys.length) return null
  const out = new Set(keys)
  const seen = new Set<string>()
  const keep = t.rows.filter((r) => { if (!out.has(r.key)) return true; seen.add(r.key); return false })
  return { data: Buffer.concat([b.subarray(0, t.at - 4), count(keep.length), ...keep.map((r) => b.subarray(r.from, r.to))]), missing: [...out].filter((k) => !seen.has(k)) }
}

/** The table with no rows. `like`: the game's own file of the same table, whose version counts – one from before a game update may stop the game even when empty. */
export function emptyTable(b: Buffer, like?: Buffer | null): Buffer | null {
  const from = like && tableHead(like) ? like : b
  const h = tableHead(from)
  return h && Buffer.concat([from.subarray(0, h.at - 4), count(0)])
}
