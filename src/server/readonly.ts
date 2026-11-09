import type { Connection, QueryResult } from '~/lib/types'
import { sqlDriverFor } from './drivers'

const ALLOWED_FIRST = new Set(['select', 'with', 'show', 'describe', 'desc', 'explain'])

export class ReadOnlyViolation extends Error {}

type Scan = { statements: string[]; words: string[][] }

/**
 * Splits `sql` into statements at top-level semicolons and lists each statement's words, with
 * comments dropped and string, quoted-identifier and backtick contents blanked out.
 */
function scan(sql: string): Scan {
  const statements: string[] = []
  const words: string[][] = []
  let text = ''
  let current: string[] = []
  let word = ''
  const endWord = () => {
    if (word) current.push(word.toLowerCase())
    word = ''
  }
  const endStatement = () => {
    endWord()
    if (current.length > 0 || text.trim()) {
      statements.push(text.trim())
      words.push(current)
    }
    text = ''
    current = []
  }
  let i = 0
  while (i < sql.length) {
    const c = sql[i]!
    const next = sql[i + 1]
    if (c === '/' && next === '*') {
      if (sql[i + 2] === '!') {
        throw new ReadOnlyViolation(
          'Executable comments (/*! ... */) are not allowed in read-only queries.',
        )
      }
      const end = sql.indexOf('*/', i + 2)
      if (end === -1) throw new ReadOnlyViolation('Unterminated block comment.')
      endWord()
      text += ' '
      i = end + 2
      continue
    }
    if (c === '#' || (c === '-' && next === '-')) {
      const end = sql.indexOf('\n', i)
      endWord()
      text += ' '
      i = end === -1 ? sql.length : end + 1
      continue
    }
    if (c === "'" || c === '"' || c === '`') {
      endWord()
      let j = i + 1
      for (; j < sql.length; j++) {
        if (sql[j] === '\\' && c !== '`') j++
        else if (sql[j] === c) break
      }
      if (j >= sql.length) throw new ReadOnlyViolation('Unterminated string or quoted name.')
      text += sql.slice(i, j + 1)
      current.push(c === "'" ? "''" : c)
      i = j + 1
      continue
    }
    if (c === ';') {
      endStatement()
      i++
      continue
    }
    if (/[\p{L}\p{N}_$]/u.test(c)) word += c
    else endWord()
    text += c
    i++
  }
  endStatement()
  return { statements, words }
}

/** Throws a `ReadOnlyViolation` unless `sql` is one read-only statement. Returns it without a trailing `;`. */
export function assertReadOnlySql(sql: string): string {
  const { statements, words } = scan(sql)
  if (statements.length === 0) throw new ReadOnlyViolation('The query is empty.')
  if (statements.length > 1) {
    throw new ReadOnlyViolation('Only one statement is allowed per query.')
  }
  const tokens = words[0]!
  const first = tokens[0]
  if (!first || !ALLOWED_FIRST.has(first)) {
    throw new ReadOnlyViolation(
      `Read-only queries must start with SELECT, WITH, SHOW, DESCRIBE, DESC or EXPLAIN (got ${first && /^[a-z]/.test(first) ? first.toUpperCase() : 'something else'}).`,
    )
  }
  tokens.forEach((t, i) => {
    if (t === 'into' && (tokens[i + 1] === 'outfile' || tokens[i + 1] === 'dumpfile')) {
      throw new ReadOnlyViolation('SELECT ... INTO OUTFILE/DUMPFILE is not allowed.')
    }
  })
  return statements[0]!
}

/** The only way a query reaches a database without the app's own say-so: pre-check, then a driver refusing writes. */
export function runReadOnlyQuery(
  conn: Connection,
  sql: string,
  opts: { database: string | null; limit: number },
): Promise<QueryResult> {
  const { driver } = sqlDriverFor(conn)
  return driver.query(conn, assertReadOnlySql(sql), { ...opts, readOnly: true })
}
