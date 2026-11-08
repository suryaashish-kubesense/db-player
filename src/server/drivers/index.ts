import type { DbKind } from '~/lib/types'
import { clickhouseDriver } from './clickhouse'
import { mysqlDriver } from './mysql'
import type { Driver } from './types'

export const drivers: Record<DbKind, Driver> = {
  mysql: mysqlDriver,
  clickhouse: clickhouseDriver,
}
