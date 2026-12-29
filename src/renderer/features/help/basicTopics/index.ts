import type { DatabaseType } from '../../../types'
import type { HelpTopic } from '../databaseHelpContent'
import { mysqlBasicTopic } from './mysqlBasicTopic'
import { postgresqlBasicTopic } from './postgresqlBasicTopic'
import { sqlServerBasicTopic } from './sqlServerBasicTopic'
import { sqliteBasicTopic } from './sqliteBasicTopic'
import { tdsqlBasicTopic } from './tdsqlBasicTopic'

/**
 * 各数据库类型的基础对象操作主题。
 * 帮助文档按「安装与配置参数 → 基础对象操作 → 用户管理 …」的固定顺序组装，
 * 这里只负责按数据库类型提供内容，避免主内容文件继续膨胀。
 */
export const BASIC_HELP_TOPICS: Record<DatabaseType, HelpTopic> = {
  MySQL: mysqlBasicTopic,
  PostgreSQL: postgresqlBasicTopic,
  'SQL Server': sqlServerBasicTopic,
  SQLite: sqliteBasicTopic,
  TDSQL: tdsqlBasicTopic,
}
