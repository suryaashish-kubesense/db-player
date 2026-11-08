// Checks the /mcp endpoint with the SDK's own client against a throwaway server and the docker databases:
// DB_PLAYER_DATA=/tmp/dbp-scratch/mcp.sqlite vp dev --port 3701
// BASE_URL=http://localhost:3701 DB_PLAYER_DATA=/tmp/dbp-scratch/mcp.sqlite node dev/mcp-check.mjs
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { chromium } from 'playwright'
import { rolldown } from 'vite/rolldown'

const BASE = process.env.BASE_URL ?? 'http://localhost:3701'
const appDb = process.env.DB_PLAYER_DATA ?? '/tmp/dbp-scratch/mcp.sqlite'
const root = fileURLToPath(new URL('..', import.meta.url))
const shots = fileURLToPath(new URL('./screenshots/', import.meta.url))
mkdirSync(shots, { recursive: true })

const mysql = (sql) =>
  execFileSync(
    'docker',
    ['exec', 'dbp-mysql', 'mysql', '-uroot', '-proot', '-N', '-B', '-e', sql],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
  ).trim()
const ch = (sql) =>
  execFileSync('docker', ['exec', 'dbp-ch', 'clickhouse-client', '--password', 'ch', '-q', sql], {
    encoding: 'utf8',
  }).trim()

let failures = 0
let passes = 0
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`)
  if (ok) passes++
  else failures++
}

const OUTFILE = '/tmp/mcp_probe_out.txt'
const outfileExists = () => {
  try {
    execFileSync('docker', ['exec', 'dbp-mysql', 'test', '-e', OUTFILE], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}
execFileSync('docker', ['exec', 'dbp-mysql', 'rm', '-f', OUTFILE], { stdio: 'ignore' })

const SHORT = (s) => s.replace(/\s+/g, ' ').slice(0, 110)

mysql(`DROP DATABASE IF EXISTS mcp_probe; CREATE DATABASE mcp_probe;
  CREATE TABLE mcp_probe.t (id INT PRIMARY KEY, v VARCHAR(20));
  INSERT INTO mcp_probe.t VALUES (1,'a'),(2,'b'),(3,'c'),(4,'d'),(5,'e');
  CREATE TABLE mcp_probe.big (id INT);
  INSERT INTO mcp_probe.big WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 300) SELECT i FROM n;
  CREATE TABLE mcp_probe.longcell (s TEXT);
  INSERT INTO mcp_probe.longcell VALUES (REPEAT('x', 1200));`)
ch(`DROP DATABASE IF EXISTS mcp_probe`)
ch(`CREATE DATABASE mcp_probe`)
ch(`CREATE TABLE mcp_probe.t (id UInt32, v String) ENGINE = MergeTree ORDER BY id`)
ch(`INSERT INTO mcp_probe.t VALUES (1,'a'),(2,'b'),(3,'c'),(4,'d'),(5,'e')`)
ch(`CREATE TABLE mcp_probe.big (id UInt32) ENGINE = MergeTree ORDER BY id`)
ch(`INSERT INTO mcp_probe.big SELECT number + 1 FROM numbers(300)`)
ch(`CREATE TABLE mcp_probe.longcell (s String) ENGINE = MergeTree ORDER BY s`)
ch(`INSERT INTO mcp_probe.longcell SELECT repeat('x', 1200)`)

const snapshot = () =>
  JSON.stringify({
    my: [
      mysql(`SELECT COUNT(*), SUM(id), GROUP_CONCAT(v ORDER BY id) FROM mcp_probe.t`),
      mysql(
        `SELECT GROUP_CONCAT(table_name ORDER BY table_name) FROM information_schema.tables WHERE table_schema = 'mcp_probe'`,
      ),
    ],
    ch: [
      ch(
        `SELECT count(), sum(id), arrayStringConcat(groupArray(v), ',') FROM (SELECT * FROM mcp_probe.t ORDER BY id)`,
      ),
      ch(
        `SELECT arrayStringConcat(groupArray(name), ',') FROM (SELECT name FROM system.tables WHERE database = 'mcp_probe' ORDER BY name)`,
      ),
    ],
  })
const baseline = snapshot()

await fetch(BASE)
const store = new DatabaseSync(appDb)
store.exec(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`)
store.exec(
  `DELETE FROM connections WHERE id LIKE 'mcp-%'; DELETE FROM folders WHERE id LIKE 'mcp-%'`,
)
store
  .prepare('INSERT INTO folders (id, name, color, position) VALUES (?, ?, ?, ?)')
  .run('mcp-f1', 'MCP Folder', 'blue', 70)
const CONNECTIONS = [
  ['mcp-my1', 'mcp-mysql', 'mysql', 33306, 'root', 'root', 'mcp-f1'],
  ['mcp-ch1', 'mcp-clickhouse', 'clickhouse', 18123, 'default', 'ch', null],
  ['mcp-dup1', 'mcp-dup', 'mysql', 33306, 'root', 'root', null],
  ['mcp-dup2', 'mcp-dup', 'clickhouse', 18123, 'default', 'ch', null],
]
for (const [id, name, kind, port, user, password, folder] of CONNECTIONS)
  store
    .prepare(
      `INSERT INTO connections (id, folder_id, name, kind, host, port, user, password, database, secure)
       VALUES (?, ?, ?, ?, '127.0.0.1', ?, ?, ?, 'shop', 0)`,
    )
    .run(id, folder, name, kind, port, user, password)

const existing = store.prepare(`SELECT value FROM settings WHERE key = 'mcp_token'`).get()
const token =
  existing?.value ??
  (() => {
    const t = `check-${crypto.randomUUID()}`
    store.prepare(`INSERT INTO settings (key, value) VALUES ('mcp_token', ?)`).run(t)
    return t
  })()

function teardown() {
  mysql('DROP DATABASE IF EXISTS mcp_probe')
  ch('DROP DATABASE IF EXISTS mcp_probe')
  store.exec(
    `DELETE FROM connections WHERE id LIKE 'mcp-%'; DELETE FROM folders WHERE id LIKE 'mcp-%'`,
  )
}

const URL_ = new URL('/mcp', BASE)
async function connect(auth = token) {
  const client = new Client({ name: 'mcp-check', version: '1.0.0' })
  await client.connect(
    new StreamableHTTPClientTransport(URL_, {
      requestInit: auth === null ? {} : { headers: { Authorization: `Bearer ${auth}` } },
    }),
  )
  return client
}
const post = (headers) =>
  fetch(URL_, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...headers,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  })

// auth
check('no token is 401', (await post({})).status === 401)
check('wrong token is 401', (await post({ authorization: 'Bearer nope' })).status === 401)
check('non-bearer scheme is 401', (await post({ authorization: `Basic ${token}` })).status === 401)
check('empty bearer is 401', (await post({ authorization: 'Bearer ' })).status === 401)
check('right token is 200', (await post({ authorization: `Bearer ${token}` })).status === 200)
check(
  'SDK client without a token cannot connect',
  await connect(null).then(
    () => false,
    () => true,
  ),
)
check(
  'SDK client with a wrong token cannot connect',
  await connect('wrong').then(
    () => false,
    () => true,
  ),
)

const client = await connect()
const tools = (await client.listTools()).tools.map((t) => t.name).sort()
check(
  'exactly two tools',
  JSON.stringify(tools) === '["list_connections","run_query"]',
  tools.join(','),
)

const call = async (name, args) => {
  const res = await client.callTool({ name, arguments: args })
  return { isError: res.isError === true, text: res.content.map((c) => c.text ?? '').join('\n') }
}
const query = (connection, sql, database) =>
  call('run_query', { connection, sql, ...(database ? { database } : {}) })

// list_connections
const listed = await call('list_connections', {})
const rows = JSON.parse(listed.text)
const mine = rows.filter((r) => r.id.startsWith('mcp-'))
check(
  'list_connections lists the seeded connections',
  mine.length === 4,
  mine.map((r) => r.id).join(','),
)
const my1 = rows.find((r) => r.id === 'mcp-my1')
check(
  'list entry has id, name, kind, folder name, default database',
  my1?.name === 'mcp-mysql' &&
    my1.kind === 'mysql' &&
    my1.folder === 'MCP Folder' &&
    my1.database === 'shop',
  JSON.stringify(my1),
)
check(
  'connection without a folder has folder null',
  rows.find((r) => r.id === 'mcp-ch1')?.folder === null,
)
const keys = new Set(rows.flatMap((r) => Object.keys(r)))
check(
  'list exposes only id, name, kind, folder, database',
  [...keys].sort((a, b) => a.localeCompare(b)).join() === 'database,folder,id,kind,name',
  [...keys].join(),
)
check(
  'list text has no host, port or credentials',
  !/127\.0\.0\.1|33306|18123|password|"user"|"host"|"port"|"(root|ch|default)"/i.test(listed.text),
)

// selects
const mySel = await query('mcp-mysql', 'SELECT id, v FROM t ORDER BY id', 'mcp_probe')
check(
  'MySQL SELECT with database param',
  !mySel.isError &&
    mySel.text.includes('1\ta') &&
    mySel.text.includes('5\te') &&
    /columns: id \(\w+\), v \(\w+\)/.test(mySel.text),
  SHORT(mySel.text),
)
const chSel = await query('mcp-clickhouse', 'SELECT id, v FROM t ORDER BY id', 'mcp_probe')
check(
  'ClickHouse SELECT with database param',
  !chSel.isError &&
    chSel.text.includes('1\ta') &&
    chSel.text.includes('5\te') &&
    /columns: id \(UInt32\), v \(String\)/.test(chSel.text),
  SHORT(chSel.text),
)
check(
  'MySQL without database param runs in the default database',
  (await query('mcp-mysql', 'SELECT DATABASE() AS d')).text.includes('\nshop'),
)
check(
  'MySQL database param is honoured over the default',
  (await query('mcp-mysql', 'SELECT DATABASE() AS d', 'mcp_probe')).text.includes('\nmcp_probe'),
)
check(
  'MySQL default database comes back after a database param query',
  (await query('mcp-mysql', 'SELECT DATABASE() AS d')).text.includes('\nshop'),
)
check(
  'ClickHouse without database param runs in the default database',
  (await query('mcp-clickhouse', 'SELECT currentDatabase() AS d')).text.includes('\nshop'),
)
check(
  'ClickHouse database param is honoured',
  (await query('mcp-clickhouse', 'SELECT currentDatabase() AS d', 'mcp_probe')).text.includes(
    '\nmcp_probe',
  ),
)
check(
  'SELECT without the param misses a probe table',
  (await query('mcp-mysql', 'SELECT * FROM t')).isError,
)

for (const [label, conn] of [
  ['MySQL', 'mcp-mysql'],
  ['ClickHouse', 'mcp-clickhouse'],
]) {
  const big = await query(conn, 'SELECT id FROM big ORDER BY id', 'mcp_probe')
  const dataLines = big.text.split('\n').slice(4).filter(Boolean)
  check(
    `${label} 300 rows come back as 200 plus a truncated note`,
    !big.isError && dataLines.length === 200 && /truncated/.test(big.text),
    `${dataLines.length} rows`,
  )
  const small = await query(conn, 'SELECT id FROM t', 'mcp_probe')
  check(`${label} small result has no truncated note`, !/truncated/.test(small.text))
  const long = await query(conn, 'SELECT s FROM longcell', 'mcp_probe')
  check(
    `${label} long cell is cut at about 500 chars`,
    !long.isError && long.text.includes('truncated, 1200 chars') && long.text.length < 800,
    `${long.text.length} chars`,
  )
  const nul = await query(conn, 'SELECT NULL AS n', undefined)
  check(`${label} NULL renders as NULL`, nul.text.endsWith('\nNULL'))
}

// schema discovery
check(
  'MySQL SHOW TABLES works',
  (await query('mcp-mysql', 'SHOW TABLES', 'mcp_probe')).text.includes('longcell'),
)
check(
  'MySQL DESCRIBE works',
  (await query('mcp-mysql', 'DESCRIBE t', 'mcp_probe')).text.includes('varchar(20)'),
)
check(
  'MySQL information_schema works',
  (
    await query(
      'mcp-mysql',
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'mcp_probe'",
    )
  ).text.includes('big'),
)
check(
  'MySQL EXPLAIN works',
  !(await query('mcp-mysql', 'EXPLAIN SELECT * FROM t', 'mcp_probe')).isError,
)
check(
  'ClickHouse SHOW TABLES works',
  (await query('mcp-clickhouse', 'SHOW TABLES', 'mcp_probe')).text.includes('longcell'),
)
check(
  'ClickHouse DESCRIBE works',
  (await query('mcp-clickhouse', 'DESCRIBE TABLE t', 'mcp_probe')).text.includes('UInt32'),
)
check(
  'ClickHouse system.columns works',
  (
    await query(
      'mcp-clickhouse',
      "SELECT name FROM system.columns WHERE database = 'mcp_probe' AND table = 'big'",
    )
  ).text.includes('\nid'),
)
check(
  'ClickHouse EXPLAIN works',
  !(await query('mcp-clickhouse', 'EXPLAIN SELECT * FROM t', 'mcp_probe')).isError,
)

// string, comment and parenthesis handling in the pre-check
for (const [label, conn] of [
  ['MySQL', 'mcp-mysql'],
  ['ClickHouse', 'mcp-clickhouse'],
]) {
  const ok = async (name, sql, expect) => {
    const r = await query(conn, sql, 'mcp_probe')
    check(
      `${label} accepts ${name}`,
      !r.isError && r.text.includes(expect),
      r.isError ? SHORT(r.text) : '',
    )
  }
  await ok('a semicolon inside a string', "SELECT ';' AS semi", ';')
  await ok('a trailing semicolon', 'SELECT 1 AS one;', '\n1')
  await ok('a trailing semicolon and a comment', 'SELECT 2 AS two; -- done', '\n2')
  await ok('a leading comment', '/* hi */ SELECT 3 AS three', '\n3')
  await ok('a leading parenthesis', '(SELECT 4 AS four)', '\n4')
  await ok('a keyword inside a string', "SELECT 'DELETE FROM t; DROP TABLE t' AS s", 'DROP TABLE t')
  await ok('lowercase and odd whitespace', '\n\t  select   5 as five', '\n5')
}

// resolution
check('resolves by id', !(await query('mcp-my1', 'SELECT 1')).isError)
check('resolves by exact name', !(await query('mcp-mysql', 'SELECT 1')).isError)
const dup = await query('mcp-dup', 'SELECT 1')
check(
  'ambiguous name errors and lists the ids',
  dup.isError && dup.text.includes('mcp-dup1') && dup.text.includes('mcp-dup2'),
  SHORT(dup.text),
)
const miss = await query('no-such-connection', 'SELECT 1')
check(
  'unknown connection errors',
  miss.isError && /No connection/.test(miss.text),
  SHORT(miss.text),
)
check('name match is exact, not partial', (await query('mcp-mys', 'SELECT 1')).isError)
const dbErr = await query('mcp-mysql', 'SELECT * FROM no_such_table', 'mcp_probe')
check(
  'a database error is a tool error with the message',
  dbErr.isError && /no_such_table/.test(dbErr.text),
  SHORT(dbErr.text),
)

// writes are refused and nothing changes
const WRITES = {
  mysql: [
    "INSERT INTO t VALUES (99, 'x')",
    "UPDATE t SET v = 'z'",
    'DELETE FROM t',
    'CREATE TABLE made (a INT)',
    'DROP TABLE t',
    'TRUNCATE TABLE t',
    'ALTER TABLE t ADD COLUMN w INT',
    'SELECT 1; DELETE FROM t',
    'SELECT 1; SELECT 2',
    'WITH x AS (SELECT 1 AS a) DELETE FROM t WHERE id IN (SELECT a FROM x)',
    'INSERT INTO t SELECT id + 100, v FROM t',
    'REPLACE INTO t SELECT id, v FROM t',
    'SET GLOBAL max_connections = 5',
    'SET @a = 1',
    `SELECT * FROM t INTO OUTFILE '${OUTFILE}'`,
    `SELECT * FROM t INTO DUMPFILE '${OUTFILE}'`,
    '/* x */ DELETE FROM t',
    '-- x\nDELETE FROM t',
    '# x\nDELETE FROM t',
    '/*!50000 DELETE FROM t */',
    '/*!DELETE FROM t*/',
    '(DELETE FROM t)',
    'delete from t',
    '\n\t  DeLeTe   FROM t',
    'insert into t values (98, "x")',
    ';DELETE FROM t',
    'DELETE FROM t;',
    'COMMIT',
    'CALL no_such_proc()',
    'USE shop',
    'LOAD DATA INFILE "/tmp/x" INTO TABLE t',
    'GRANT ALL ON *.* TO "x"@"%"',
    'DROP DATABASE mcp_probe',
    '',
    '   ',
    '-- only a comment',
  ],
  clickhouse: [
    "INSERT INTO t VALUES (99, 'x')",
    'ALTER TABLE t DELETE WHERE 1',
    "ALTER TABLE t UPDATE v = 'z' WHERE 1",
    'DELETE FROM t WHERE 1',
    'CREATE TABLE made (a UInt8) ENGINE = Memory',
    'DROP TABLE t',
    'TRUNCATE TABLE t',
    'OPTIMIZE TABLE t FINAL',
    'RENAME TABLE t TO t2',
    'SELECT 1; DELETE FROM t WHERE 1',
    'SELECT 1; SELECT 2',
    "WITH 1 AS a INSERT INTO t SELECT a, 'x'",
    "INSERT INTO t WITH 1 AS a SELECT a, 'x'",
    'INSERT INTO t SELECT id + 100, v FROM t',
    'SET max_threads = 1',
    "SELECT * FROM t INTO OUTFILE '/tmp/mcp_probe_out.txt'",
    '/* x */ ALTER TABLE t DELETE WHERE 1',
    '-- x\nALTER TABLE t DELETE WHERE 1',
    '# x\nALTER TABLE t DELETE WHERE 1',
    '/*!50000 ALTER TABLE t DELETE WHERE 1 */',
    '(DROP TABLE t)',
    'alter table t delete where 1',
    '\n\t  AlTeR   TABLE t DELETE WHERE 1',
    ';DROP TABLE t',
    'DROP TABLE t;',
    'SYSTEM FLUSH LOGS',
    'KILL QUERY WHERE 1',
    'USE shop',
    'DROP DATABASE mcp_probe',
    "CREATE USER mcp_x IDENTIFIED BY 'x'",
    '',
    '-- only a comment',
  ],
}
for (const [kind, conn] of [
  ['mysql', 'mcp-mysql'],
  ['clickhouse', 'mcp-clickhouse'],
]) {
  const accepted = []
  for (const sql of WRITES[kind]) {
    const r = await query(conn, sql, 'mcp_probe')
    if (!r.isError) accepted.push(sql)
  }
  check(
    `${kind}: all ${WRITES[kind].length} write attempts are refused over MCP`,
    accepted.length === 0,
    accepted.length ? `accepted: ${accepted.map(SHORT).join(' | ')}` : '',
  )
  check(
    `${kind}: data and tables are unchanged afterwards`,
    snapshot() === baseline,
    snapshot() === baseline ? '' : snapshot(),
  )
}
const rej = await query('mcp-mysql', 'DELETE FROM t', 'mcp_probe')
check(
  'pre-check rejection names the allowed statements',
  /^Rejected: .*SELECT, WITH, SHOW, DESCRIBE, DESC or EXPLAIN \(got DELETE\)/.test(rej.text),
  SHORT(rej.text),
)
check(
  'multi-statement rejection says so',
  /one statement/.test((await query('mcp-mysql', 'SELECT 1; SELECT 2')).text),
)
for (const kind of ['OUTFILE', 'DUMPFILE']) {
  const refusal = await query('mcp-mysql', `SELECT * FROM t INTO ${kind} '${OUTFILE}'`, 'mcp_probe')
  check(
    `INTO ${kind} is refused by the read-only pre-check`,
    refusal.isError && refusal.text.startsWith('Rejected:'),
    SHORT(refusal.text),
  )
}
check('neither INTO OUTFILE nor INTO DUMPFILE left a file in the MySQL container', !outfileExists())
await client.close()

// the database refuses writes by itself, without the pre-check
const bundleDir = `${root}node_modules/.cache/dbp-mcp-check/`
mkdirSync(bundleDir, { recursive: true })
writeFileSync(
  `${bundleDir}entry.ts`,
  `export { drivers } from '${root}src/server/drivers'\nexport { assertReadOnlySql } from '${root}src/server/readonly'\n`,
)
try {
  const bundle = await rolldown({
    input: `${bundleDir}entry.ts`,
    platform: 'node',
    external: ['mysql2', 'mysql2/promise', '@clickhouse/client'],
  })
  await bundle.write({ file: `${bundleDir}server.mjs`, format: 'esm' })
  await bundle.close()
} catch (error) {
  console.error(error)
  check('the driver bundle builds', false, SHORT(String(error.message ?? error)))
  teardown()
  console.log(`${failures} FAILED, ${passes} passed`)
  process.exit(1)
}
const { drivers, assertReadOnlySql } = await import(`${bundleDir}server.mjs`)
const consoleError = console.error
const quiet = (on) => (console.error = on ? () => {} : consoleError)
const base = { folderId: null, host: '127.0.0.1', database: 'shop', secure: false }
const DIRECT = {
  mysql: {
    ...base,
    id: 'bypass-my',
    name: 'bypass',
    kind: 'mysql',
    port: 33306,
    user: 'root',
    password: 'root',
  },
  clickhouse: {
    ...base,
    id: 'bypass-ch',
    name: 'bypass',
    kind: 'clickhouse',
    port: 18123,
    user: 'default',
    password: 'ch',
  },
}
const BYPASS = {
  mysql: [
    "INSERT INTO t VALUES (99, 'x')",
    "UPDATE t SET v = 'z'",
    'DELETE FROM t',
    'CREATE TABLE made (a INT)',
    'DROP TABLE t',
    'TRUNCATE TABLE t',
    'ALTER TABLE t ADD COLUMN w INT',
    'INSERT INTO t SELECT id + 100, v FROM t',
    'WITH x AS (SELECT 1 AS a) DELETE FROM t WHERE id IN (SELECT a FROM x)',
    'DROP DATABASE mcp_probe',
  ],
  clickhouse: [
    "INSERT INTO t VALUES (99, 'x')",
    'ALTER TABLE t DELETE WHERE 1',
    "ALTER TABLE t UPDATE v = 'z' WHERE 1",
    'DELETE FROM t WHERE 1',
    'CREATE TABLE made (a UInt8) ENGINE = Memory',
    'DROP TABLE t',
    'TRUNCATE TABLE t',
    'OPTIMIZE TABLE t FINAL',
    'INSERT INTO t SELECT id + 100, v FROM t',
    'DROP DATABASE mcp_probe',
  ],
}
quiet(true)
for (const kind of ['mysql', 'clickhouse']) {
  const conn = DIRECT[kind]
  const refused = []
  const pre = []
  for (const sql of BYPASS[kind]) {
    try {
      assertReadOnlySql(sql)
      pre.push(sql)
    } catch {}
    try {
      await drivers[kind].query(conn, sql, { database: 'mcp_probe', limit: 10, readOnly: true })
    } catch (e) {
      refused.push(`${SHORT(sql)} => ${SHORT(e.message)}`)
    }
  }
  check(
    `${kind}: the driver's read-only path alone refuses all ${BYPASS[kind].length} writes`,
    refused.length === BYPASS[kind].length,
    `${refused.length} refused`,
  )
  console.log(`  e.g. ${refused[0]}\n       ${refused[refused.length - 2]}`)
  check(`${kind}: data and tables are unchanged after the bypass attempts`, snapshot() === baseline)
  const control =
    kind === 'mysql' ? "INSERT INTO t VALUES (99, 'x')" : "INSERT INTO t VALUES (99, 'x')"
  await drivers[kind].query(conn, control, { database: 'mcp_probe', limit: 10 })
  check(`${kind}: control, the same INSERT without readOnly does write`, snapshot() !== baseline)
  await drivers[kind].query(conn, 'DELETE FROM t WHERE id = 99', {
    database: 'mcp_probe',
    limit: 10,
  })
  if (kind === 'clickhouse') await new Promise((r) => setTimeout(r, 500))
  check(`${kind}: control cleanup restores the data`, snapshot() === baseline)
  const sel = await drivers[kind].query(conn, 'SELECT id FROM t ORDER BY id', {
    database: 'mcp_probe',
    limit: 3,
    readOnly: true,
  })
  check(
    `${kind}: the read-only path still reads and honours the row limit`,
    sel.rows.length === 3 && sel.truncated,
  )
  await drivers[kind].dispose(conn.id)
}
quiet(false)
// A MySQL connection must not go back to the pool inside the read-only transaction.
{
  const conn = { ...DIRECT.mysql, id: 'bypass-pool' }
  for (let i = 0; i < 6; i++)
    await drivers.mysql.query(conn, 'SELECT 1', {
      database: 'mcp_probe',
      limit: 10,
      readOnly: true,
    })
  await drivers.mysql.query(conn, "INSERT INTO t VALUES (97, 'p')", {
    database: 'mcp_probe',
    limit: 10,
  })
  check(
    'mysql: pooled connections are rolled back, so a later normal write succeeds',
    mysql('SELECT COUNT(*) FROM mcp_probe.t WHERE id = 97') === '1',
  )
  await drivers.mysql.query(conn, 'DELETE FROM t WHERE id = 97', {
    database: 'mcp_probe',
    limit: 10,
  })
  await drivers.mysql.dispose(conn.id)
}
check(
  'mysql: a read-only query that errors also leaves the pool usable',
  await (async () => {
    const conn = { ...DIRECT.mysql, id: 'bypass-err' }
    for (let i = 0; i < 6; i++)
      await drivers.mysql
        .query(conn, 'SELECT * FROM nope', { database: 'mcp_probe', limit: 10, readOnly: true })
        .catch(() => {})
    await drivers.mysql.query(conn, "INSERT INTO t VALUES (96, 'p')", {
      database: 'mcp_probe',
      limit: 10,
    })
    const ok = mysql('SELECT COUNT(*) FROM mcp_probe.t WHERE id = 96') === '1'
    await drivers.mysql.query(conn, 'DELETE FROM t WHERE id = 96', {
      database: 'mcp_probe',
      limit: 10,
    })
    await drivers.mysql.dispose(conn.id)
    return ok
  })(),
)
check('data is unchanged after the controls', snapshot() === baseline)

// the pre-check as a pure function
const verdict = (sql) => {
  try {
    assertReadOnlySql(sql)
    return 'ok'
  } catch (e) {
    return e.message
  }
}
check(
  'pre-check: quote styles hide semicolons',
  ['SELECT "a;b"', "SELECT 'a'';b'", "SELECT 'a\\';b'", 'SELECT `a;b` FROM t'].every(
    (s) => verdict(s) === 'ok',
  ),
)
check('pre-check: unterminated string is rejected', verdict("SELECT 'abc") !== 'ok')
check(
  'pre-check: block comment cannot hide a second statement',
  verdict('SELECT 1 /* ; DELETE */') === 'ok' &&
    verdict('SELECT 1; /* a */ DELETE FROM t') !== 'ok',
)

// settings UI and the token it manages
const browser = await chromium.launch()
const page = await (await browser.newContext({ viewport: { width: 1280, height: 860 } })).newPage()
await page.goto(BASE, { waitUntil: 'networkidle' })
await page.getByRole('button', { name: 'Settings' }).first().click()
await page.getByRole('heading', { name: 'Agent access (MCP)' }).waitFor()
const urlText = await page.getByTestId('mcp-url').innerText()
check('settings shows the MCP URL from the page origin', urlText.trim() === `${BASE}/mcp`, urlText)
const shown = await page.getByTestId('mcp-token').innerText()
check(
  'token is masked until revealed',
  !shown.includes(token) && /^•+$/.test(shown.trim()),
  shown.slice(0, 20),
)
await page.getByRole('button', { name: 'Show token' }).click()
const revealed = await page.getByTestId('mcp-token').innerText()
const stored = store.prepare(`SELECT value FROM settings WHERE key = 'mcp_token'`).get().value
check(
  'revealed token is the one stored in SQLite and works',
  revealed.trim() === stored && (await post({ authorization: `Bearer ${stored}` })).status === 200,
)
check(
  'stored token is 32 random bytes in base64url or the check seed',
  /^[A-Za-z0-9_-]{43}$/.test(stored) || stored.startsWith('check-'),
  stored.length + ' chars',
)
await page.screenshot({ path: `${shots}mcp-settings.png` })
await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
const announced = (text) =>
  page
    .getByRole('status')
    .filter({ hasText: text })
    .waitFor({ timeout: 1000 })
    .then(() => true)
    .catch(() => false)
await page.getByRole('button', { name: 'Copy URL' }).click()
check('copying the URL is announced in the live region', await announced('URL copied'))
await page.getByRole('button', { name: 'Copy command' }).click()
check('copying the command is announced in the live region', await announced('Command copied'))
const copied = await page.evaluate(() => navigator.clipboard.readText())
check(
  'copy command puts the full claude mcp add line on the clipboard',
  copied ===
    `claude mcp add --transport http db-player ${BASE}/mcp --header "Authorization: Bearer ${stored}"`,
  copied.slice(0, 80),
)
await page.getByRole('button', { name: 'Copy token' }).click()
check('copying the token is announced in the live region', await announced('Token copied'))
check(
  'copy token puts the token on the clipboard',
  (await page.evaluate(() => navigator.clipboard.readText())) === stored,
)
await page.evaluate(() => {
  navigator.clipboard.writeText = () => Promise.reject(new Error('denied'))
})
await page.getByRole('button', { name: 'Copy command' }).click()
check('a failed copy is announced in the live region', await announced('Command copy failed'))
const failedButton = page.getByRole('button', { name: 'Copy command failed' })
await failedButton.waitFor({ timeout: 1000 }).catch(() => {})
check(
  'a rejected clipboard write shows Copy failed instead of an unhandled rejection',
  (await failedButton.innerText().catch(() => '')).trim() === 'Copy failed',
)
const tokenRequest = (url) =>
  Buffer.from(url.pathname.split('/_serverFn/')[1] ?? '', 'base64url')
    .toString()
    .includes('getMcpToken')
const failing = await page.context().newPage()
await failing.route(tokenRequest, (route) => route.abort())
await failing.goto(BASE, { waitUntil: 'networkidle' })
await failing.getByRole('button', { name: 'Settings' }).first().click()
await failing.getByRole('heading', { name: 'Agent access (MCP)' }).waitFor()
const retry = failing.getByRole('button', { name: 'Retry' })
await retry.waitFor({ timeout: 5000 }).catch(() => {})
check(
  'a failed token request shows an error and Retry instead of Loading',
  (await retry.count()) === 1 &&
    (await failing.getByTestId('mcp-token').innerText()).trim() === 'Token unavailable' &&
    (await failing.getByText('Loading…').count()) === 0,
)
await failing.unroute(tokenRequest)
await retry.click()
await failing
  .getByTestId('mcp-token')
  .getByText(/^•+$/)
  .waitFor({ timeout: 5000 })
  .catch(() => {})
check(
  'Retry loads the token once the request succeeds',
  /^•+$/.test((await failing.getByTestId('mcp-token').innerText()).trim()) &&
    (await failing.getByRole('button', { name: 'Retry' }).count()) === 0,
)
await failing.close()
await page.getByRole('button', { name: 'Regenerate token' }).click()
await page
  .getByRole('alertdialog')
  .or(page.getByRole('dialog').filter({ hasText: 'existing' }))
  .first()
  .waitFor()
await page.screenshot({ path: `${shots}mcp-regenerate-confirm.png` })
await page.getByRole('button', { name: 'Cancel' }).last().click()
check(
  'cancelling the confirm keeps the token',
  store.prepare(`SELECT value FROM settings WHERE key = 'mcp_token'`).get().value === stored,
)
await page.getByRole('button', { name: 'Regenerate token' }).click()
await page.getByRole('button', { name: 'Regenerate', exact: true }).click()
await page.waitForFunction(
  (old) => document.querySelector('[data-testid="mcp-token"]')?.textContent !== old,
  revealed.trim(),
)
const fresh = store.prepare(`SELECT value FROM settings WHERE key = 'mcp_token'`).get().value
check(
  'regenerating stores a new 32-byte base64url token',
  fresh !== stored && /^[A-Za-z0-9_-]{43}$/.test(fresh),
  fresh.length + ' chars',
)
check(
  'the old token now gets 401 and the new one works',
  (await post({ authorization: `Bearer ${stored}` })).status === 401 &&
    (await post({ authorization: `Bearer ${fresh}` })).status === 200,
)
await browser.close()

teardown()

console.log(failures === 0 ? `ALL PASSED (${passes})` : `${failures} FAILED, ${passes} passed`)
process.exit(failures === 0 ? 0 : 1)
