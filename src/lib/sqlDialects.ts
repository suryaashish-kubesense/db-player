import type { Completion } from '@codemirror/autocomplete'
import { MySQL, SQLDialect, sql } from '@codemirror/lang-sql'
import type { SQLNamespace } from '@codemirror/lang-sql'
import type { SqlKind, SqlSchemaResult } from './types'

const words = (list: string) => list.split(/\s+/).filter(Boolean)

const CLICKHOUSE_KEYWORDS = words(`
  add after alias all alter and anti any array as asc ascending asof assume attach between by
  case cast check cluster codec collate column columns comment cross cube database databases
  default delete desc descending describe detach dictionary distinct distributed drop else
  end engine except exchange exists explain extract fetch fill final first for format from
  full global grant group having ilike in index inner insert interval into is join key kill
  last left like limit live materialized modify move mutation natural not null nulls offset on
  optimize option or order outer outfile over partition populate prewhere primary projection
  qualify query refresh rename replace right rollup sample select semi set settings show
  step system table tables temporary then to top totals truncate ttl union unique update use
  using values view volume watch when where window with
`)

const CLICKHOUSE_TYPES = words(`
  AggregateFunction Array Bool Date Date32 DateTime DateTime64 Decimal Decimal32 Decimal64
  Decimal128 Decimal256 Dynamic Enum Enum8 Enum16 FixedString Float32 Float64 IPv4 IPv6 Int8
  Int16 Int32 Int64 Int128 Int256 JSON LowCardinality Map Nested Nullable Point Polygon Ring
  SimpleAggregateFunction String Tuple UInt8 UInt16 UInt32 UInt64 UInt128 UInt256 UUID Variant
`)

const CLICKHOUSE_FUNCTIONS = words(`
  abs acos any anyHeavy anyLast argMax argMin array arrayAll arrayAvg arrayConcat arrayCount
  arrayCumSum arrayDistinct arrayElement arrayEnumerate arrayExists arrayFill arrayFilter
  arrayFirst arrayFlatten arrayIntersect arrayJoin arrayMap arrayMax arrayMin arrayPopBack
  arrayPopFront arrayProduct arrayPushBack arrayPushFront arrayReduce arrayResize arrayReverse
  arraySlice arraySort arraySplit arraySum arrayUniq arrayZip asin atan avg avgIf avgWeighted
  base64Decode base64Encode bitAnd bitCount bitOr bitShiftLeft bitShiftRight bitXor bar
  ceil coalesce concat concatWithSeparator corr cos count countDistinct countIf countSubstrings
  covarPop covarSamp cutQueryString cutURLParameter dateDiff dateName dateTrunc date_trunc
  decodeURLComponent dictGet dictGetOrDefault dictHas domain domainWithoutWWW dumpColumnStructure
  empty emptyArrayString encodeURLComponent endsWith exp extract extractAll extractGroups
  extractURLParameter extractURLParameters firstSignificantSubdomain floor formatDateTime
  formatReadableQuantity formatReadableSize formatReadableTimeDelta fromUnixTimestamp
  fromUnixTimestamp64Milli generateUUIDv4 greatest groupArray groupArrayInsertAt groupArrayMovingAvg
  groupArraySample groupBitAnd groupBitOr groupBitXor groupUniqArray has hasAll hasAny hasToken
  hex hostName if ifNull indexOf intDiv intDivOrZero isFinite isInfinite isNaN isNotNull isNull
  isValidUTF8 JSONExtract JSONExtractArrayRaw JSONExtractBool JSONExtractFloat JSONExtractInt
  JSONExtractKeys JSONExtractKeysAndValues JSONExtractRaw JSONExtractString JSONExtractUInt
  JSONHas JSONLength JSONType JSON_VALUE JSON_QUERY kurtPop kurtSamp lagInFrame
  last_value leadInFrame least left leftPad length lengthUTF8 log log10 log2 lower lowerUTF8
  map mapKeys mapValues match materialize max maxIf median min minIf modulo multiIf
  multiMatchAny murmurHash3_64 neighbor not notEmpty notLike now now64 nullIf numbers
  parseDateTime parseDateTimeBestEffort parseDateTimeBestEffortOrNull parseURL path
  position positionCaseInsensitive pow protocol quantile quantileDeterministic quantileExact
  quantileExactWeighted quantileTDigest quantileTiming quantiles quantilesExact
  quantilesTDigest quantilesTiming rand rand64 range rank regexpExtract regexpReplaceAll
  regexpReplaceOne replace replaceAll replaceOne replaceRegexpAll replaceRegexpOne reverse right
  rightPad round roundBankers row_number rowNumberInBlock runningDifference sin skewPop skewSamp
  splitByChar splitByRegexp splitByString sqrt startsWith stddevPop stddevSamp substring
  substringUTF8 sum sumIf sumMap sumWithOverflow tan today toDate toDate32 toDateOrNull
  toDateOrZero toDateTime toDateTime64 toDayOfMonth toDayOfWeek toDayOfYear toDecimal32
  toDecimal64 toDecimal128 toFloat32 toFloat64 toFloat64OrNull toHour toInt8 toInt16 toInt32
  toInt64 toInt32OrNull toInt64OrNull toIntervalDay toIntervalHour toIntervalMinute
  toIntervalMonth toIntervalSecond toIntervalWeek toIntervalYear toISOWeek toISOYear toJSONString
  toLastDayOfMonth toLowCardinality toMinute toMonday toMonth toNullable toQuarter toRelativeDayNum
  toRelativeHourNum toRelativeMonthNum toSecond toStartOfDay toStartOfFifteenMinutes
  toStartOfFiveMinutes toStartOfHour toStartOfInterval toStartOfMinute toStartOfMonth
  toStartOfQuarter toStartOfTenMinutes toStartOfWeek toStartOfYear toString toTime toTimeZone
  toTypeName toUInt8 toUInt16 toUInt32 toUInt64 toUInt32OrNull toUInt64OrNull toUnixTimestamp
  toUnixTimestamp64Milli toUUID toWeek toYYYYMM toYYYYMMDD toYYYYMMDDhhmmss toYear
  topK topKWeighted trim trimBoth trimLeft trimRight tuple tupleElement uniq uniqCombined
  uniqCombined64 uniqExact uniqHLL12 uniqTheta upper upperUTF8 uptime
  varPop varSamp version yesterday
`)

const CANONICAL = new Map(
  [...CLICKHOUSE_TYPES, ...CLICKHOUSE_FUNCTIONS].map((name) => [name.toLowerCase(), name]),
)

/** lang-sql looks words up lowercased, so the dialect holds lowercase and CANONICAL restores case. */
const clickhouse = SQLDialect.define({
  keywords: CLICKHOUSE_KEYWORDS.join(' '),
  types: CLICKHOUSE_TYPES.join(' ').toLowerCase(),
  builtin: CLICKHOUSE_FUNCTIONS.join(' ').toLowerCase(),
  backslashEscapes: true,
  hashComments: true,
  identifierQuotes: '`"',
  charSetCasts: false,
  operatorChars: '*+-%<>!=&|^/',
})

export const dialects: Record<SqlKind, SQLDialect> = {
  mysql: MySQL,
  clickhouse,
}

/** Keywords come out upper-case; built-ins and types keep their own case and get the function icon. */
const keywordCompletions: Record<SqlKind, (label: string, type: string) => Completion> = {
  mysql: (label, type) => ({ label, type: type === 'variable' ? 'function' : type }),
  clickhouse: (label, type) => ({
    label: CANONICAL.get(label.toLowerCase()) ?? label,
    type: type === 'variable' ? 'function' : type,
  }),
}

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/

function named(label: string, type: string, detail: string): Completion {
  return {
    label,
    type,
    detail,
    ...(IDENTIFIER.test(label) ? {} : { apply: `\`${label.replaceAll('`', '``')}\`` }),
  }
}

/** lang-sql splits namespace keys on `.`, so a literal dot in a name is escaped. */
const key = (name: string) => name.replaceAll('.', '\\.')

function namespace(data: SqlSchemaResult | undefined): SQLNamespace {
  const out: Record<string, SQLNamespace> = Object.create(null)
  for (const [db, tables] of Object.entries(data?.schema ?? {})) {
    const children: Record<string, SQLNamespace> = Object.create(null)
    for (const [table, columns] of Object.entries(tables)) {
      children[key(table)] = {
        self: named(table, 'class', 'table'),
        children: columns.map((c) => named(c.name, 'property', c.type)),
      }
    }
    out[key(db)] = { self: named(db, 'namespace', 'database'), children }
  }
  return out
}

export function sqlLanguage(kind: SqlKind, data: SqlSchemaResult | undefined) {
  return sql({
    dialect: dialects[kind],
    schema: namespace(data),
    defaultSchema: data?.defaultDatabase ?? undefined,
    upperCaseKeywords: true,
    keywordCompletion: keywordCompletions[kind],
  })
}
