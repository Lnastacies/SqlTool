import { logger } from '../logger'
import type { ActiveConnection } from './databaseConnectionRegistry'
import type {
  DatabaseBackupProgressReporter,
  RestoreDatabaseBackupRequest,
  RestoreDatabaseBackupResult,
} from './databaseBackupTypes'
import type { BackupSqlSource } from './databaseBackupSqlStream'

function backupDatabaseType(sql: string): string {
  return sql.match(/^-- 类型:\s*(.+)$/mi)?.[1]?.trim() || ''
}

async function executeControlSql(
  active: ActiveConnection,
  database: string,
  statement: string,
): Promise<void> {
  const result = await active.adapter.executeSQL(
    active.connection,
    active.connData.type === 'PostgreSQL' ? '' : database,
    statement,
  )
  if (!result.success) throw new Error(result.message)
}

function foreignKeyStatement(
  active: ActiveConnection,
  enabled: boolean,
): string {
  if (active.connData.type === 'MySQL') {
    return `SET FOREIGN_KEY_CHECKS = ${enabled ? 1 : 0}`
  }
  if (active.connData.type === 'SQLite') {
    return `PRAGMA foreign_keys = ${enabled ? 'ON' : 'OFF'}`
  }
  if (active.connData.type === 'PostgreSQL') {
    return `SET session_replication_role = ${enabled ? 'origin' : 'replica'}`
  }
  return enabled
    ? "EXEC sp_MSforeachtable 'ALTER TABLE ? WITH CHECK CHECK CONSTRAINT ALL'"
    : "EXEC sp_MSforeachtable 'ALTER TABLE ? NOCHECK CONSTRAINT ALL'"
}

function transactionStatement(
  active: ActiveConnection,
  action: 'begin' | 'commit' | 'rollback',
): string {
  if (action === 'begin') {
    return active.connData.type === 'PostgreSQL'
      ? 'BEGIN'
      : 'BEGIN TRANSACTION'
  }
  return action === 'commit' ? 'COMMIT' : 'ROLLBACK'
}

function scriptControlsTransaction(statements: string[]): boolean {
  return statements.some(statement => (
    /^(?:BEGIN(?:\s+TRANSACTION)?|START\s+TRANSACTION|COMMIT|ROLLBACK)\b/i
      .test(statement.trim())
  ))
}

function executableSql(statement: string): string {
  return statement.replace(
    /^\s*(?:(?:--|#)[^\r\n]*(?:\r?\n|$)|\/\*[\s\S]*?\*\/\s*)*/,
    '',
  ).trim()
}

function isManagedForeignKeyStatement(statement: string): boolean {
  const sql = executableSql(statement)
  return (
    /^SET\s+FOREIGN_KEY_CHECKS\s*=/i.test(sql)
    || /^PRAGMA\s+foreign_keys\s*=/i.test(sql)
    || /^SET\s+session_replication_role\s*=/i.test(sql)
    || (
      /^ALTER\s+TABLE\b/i.test(sql)
      && /\b(?:NOCHECK|WITH\s+CHECK\s+CHECK)\s+CONSTRAINT\s+ALL\s*$/i
        .test(sql)
    )
  )
}

/**
 * mysqldump 会在文件头写入 GTID / 二进制日志开关等"记账语句"。
 * 它们不影响导入结果，但 MariaDB 等服务端没有这些系统变量，
 * 执行会直接报错（如 Unknown system variable 'GTID_PURGED'），
 * 默认"遇错即停"时会导致整份备份在第 3 条就中断，因此统一跳过。
 */
function isMysqlDumpHousekeepingStatement(statement: string): boolean {
  const sql = executableSql(statement)
  if (!sql) return false
  return (
    /^SET\s+@@(?:GLOBAL\.|SESSION\.)?(?:GTID_PURGED|GTID_EXECUTED|GTID_NEXT)\b/i
      .test(sql)
    || /^SET\s+@@(?:GLOBAL\.|SESSION\.)?SQL_LOG_BIN\b/i.test(sql)
    || /^SET\s+@MYSQLDUMP_TEMP_LOG_BIN\b/i.test(sql)
  )
}

function identityInsertState(
  statement: string,
): { key: string; offStatement: string; enabled: boolean } | undefined {
  const match = executableSql(statement).match(
    /^SET\s+IDENTITY_INSERT\s+(.+?)\s+(ON|OFF)\s*$/i,
  )
  if (!match) return undefined
  const tableRef = match[1].trim()
  return {
    key: tableRef.toLocaleLowerCase(),
    offStatement: `SET IDENTITY_INSERT ${tableRef} OFF`,
    enabled: match[2].toUpperCase() === 'ON',
  }
}

async function prepareDatabaseContext(
  active: ActiveConnection,
  database: string,
): Promise<void> {
  if (active.connData.type !== 'SQL Server') return
  const databaseRef = `[${database.replace(/]/g, ']]')}]`
  await executeControlSql(active, database, `USE ${databaseRef}`)
}

export async function executeDatabaseBackupRestore(
  active: ActiveConnection,
  database: string,
  fileName: string,
  source: BackupSqlSource,
  request: RestoreDatabaseBackupRequest,
  report: DatabaseBackupProgressReporter,
): Promise<RestoreDatabaseBackupResult> {
  const sourceType = backupDatabaseType(source.head)
  if (sourceType && sourceType !== active.connData.type) {
    throw new Error(
      `备份类型为 ${sourceType}，不能还原到 ${active.connData.type} 数据库`,
    )
  }
  // 大文件改为流式解析后无法预先扫描全文，用文件头判断脚本是否自带事务控制
  const useTransaction = request.useTransaction !== false
    && !request.continueOnError
    && active.connData.type !== 'MySQL'
    && !scriptControlsTransaction([source.head])

  logger.info(
    'DatabaseBackup',
    `开始还原备份（流式）: 数据库=${database}, 文件=${fileName}, 大小=${source.totalBytes}, 遇错继续=${request.continueOnError}, 事务=${useTransaction}`,
  )
  report({
    operationId: request.operationId,
    phase: 'restore',
    percent: 2,
    level: 'info',
    message: '正在流式读取并执行备份 SQL',
  })

  let completedStatements = 0
  let failedStatements = 0
  let skippedHousekeeping = 0
  let managedForeignKeys = 0
  let processedStatements = 0
  let firstSkippedSample = ''
  let transactionStarted = false
  let contextPrepared = false
  const pendingIdentityInsert = new Map<string, string>()
  // 流式读取时总语句数未知，进度按已读字节占比估算
  const progressPercent = () => {
    if (source.totalBytes <= 0) return 50
    const ratio = Math.min(1, source.bytesRead() / source.totalBytes)
    return Math.min(95, 2 + Math.round(ratio * 93))
  }
  try {
    await prepareDatabaseContext(active, database)
    contextPrepared = true
    try {
      await executeControlSql(
        active,
        database,
        foreignKeyStatement(active, false),
      )
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      logger.warn(
        'DatabaseBackup',
        `还原前暂停外键检查失败，将按原约束继续: 数据库=${database}, 原因=${detail}`,
      )
      report({
        operationId: request.operationId,
        phase: 'restore',
        percent: 3,
        level: 'warn',
        message: `未能暂停外键检查：${detail}`,
      })
    }
    if (useTransaction) {
      await executeControlSql(
        active,
        database,
        transactionStatement(active, 'begin'),
      )
      transactionStarted = true
    }

    for await (const statement of source.statements) {
      // 托管外键语句与 mysqldump 记账语句在执行前过滤，计数用于日志观测
      if (isManagedForeignKeyStatement(statement)) {
        managedForeignKeys += 1
        continue
      }
      if (isMysqlDumpHousekeepingStatement(statement)) {
        skippedHousekeeping += 1
        if (!firstSkippedSample) firstSkippedSample = statement
        continue
      }
      processedStatements += 1
      const statementIndex = processedStatements
      const result = await active.adapter.executeSQL(
        active.connection,
        active.connData.type === 'PostgreSQL' ? '' : database,
        statement,
      )
      if (!result.success) {
        failedStatements += 1
        logger.error(
          'DatabaseBackup',
          `还原 SQL 执行失败: 数据库=${database}, 序号=${statementIndex}, 原因=${result.message}`,
        )
        report({
          operationId: request.operationId,
          phase: 'restore',
          percent: progressPercent(),
          level: 'error',
          message: `第 ${statementIndex} 条 SQL 执行失败：${result.message}`,
        })
        if (!request.continueOnError) throw new Error(result.message)
      } else {
        completedStatements += 1
        const identityState = identityInsertState(statement)
        if (identityState?.enabled) {
          pendingIdentityInsert.set(
            identityState.key,
            identityState.offStatement,
          )
        } else if (identityState) {
          pendingIdentityInsert.delete(identityState.key)
        }
      }
      // 大文件语句数多，按 200 条汇报一次，避免进度事件本身拖慢还原
      if (statementIndex % 200 === 0) {
        report({
          operationId: request.operationId,
          phase: 'restore',
          percent: progressPercent(),
          level: 'info',
          message: `还原进度 ${statementIndex} 条`,
        })
      }
    }
    if (processedStatements === 0) throw new Error('备份文件中没有可执行 SQL')
    if (skippedHousekeeping > 0) {
      logger.info(
        'DatabaseBackup',
        `已跳过 mysqldump 兼容语句: 数据库=${database}, 数量=${skippedHousekeeping}, 样例=${executableSql(firstSkippedSample).slice(0, 120).replace(/\s+/g, ' ')}`,
      )
    }
    if (transactionStarted) {
      await executeControlSql(
        active,
        database,
        transactionStatement(active, 'commit'),
      )
      transactionStarted = false
    }
    if (typeof active.connection.saveToDisk === 'function') {
      active.connection.saveToDisk()
    }
  } catch (error) {
    if (transactionStarted) {
      try {
        await executeControlSql(
          active,
          database,
          transactionStatement(active, 'rollback'),
        )
        transactionStarted = false
        if (typeof active.connection.saveToDisk === 'function') {
          active.connection.saveToDisk()
        }
        logger.info(
          'DatabaseBackup',
          `备份还原失败，事务已回滚: 数据库=${database}`,
        )
      } catch (rollbackError) {
        logger.error(
          'DatabaseBackup',
          `备份还原事务回滚失败: 数据库=${database}`,
          rollbackError instanceof Error ? rollbackError : undefined,
        )
      }
    }
    const detail = error instanceof Error ? error.message : String(error)
    report({
      operationId: request.operationId,
      phase: 'restore',
      percent: 0,
      level: 'error',
      message: `还原失败：${detail}`,
    })
    logger.error(
      'DatabaseBackup',
      `备份还原失败: 数据库=${database}, 成功=${completedStatements}, 失败=${failedStatements}, 原因=${detail}`,
      error instanceof Error ? error : undefined,
    )
    throw error
  } finally {
    for (const offStatement of pendingIdentityInsert.values()) {
      try {
        await executeControlSql(active, database, offStatement)
        logger.info(
          'DatabaseBackup',
          `已清理未关闭的 IDENTITY_INSERT: 数据库=${database}`,
        )
      } catch (error) {
        logger.error(
          'DatabaseBackup',
          `清理 IDENTITY_INSERT 失败: 数据库=${database}`,
          error instanceof Error ? error : undefined,
        )
      }
    }
    if (contextPrepared) {
      try {
        await executeControlSql(
          active,
          database,
          foreignKeyStatement(active, true),
        )
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error)
        logger.error(
          'DatabaseBackup',
          `恢复外键检查失败: 数据库=${database}, 原因=${detail}`,
          error instanceof Error ? error : undefined,
        )
        report({
          operationId: request.operationId,
          phase: 'restore',
          percent: 99,
          level: 'warn',
          message: `恢复外键检查失败，请手动检查：${detail}`,
        })
      }
    }
  }

  logger.info(
    'DatabaseBackup',
    `备份还原完成: 数据库=${database}, 语句=${processedStatements}, 成功=${completedStatements}, 失败=${failedStatements}, 跳过兼容语句=${skippedHousekeeping}, 托管外键语句=${managedForeignKeys}`,
  )
  report({
    operationId: request.operationId,
    phase: 'complete',
    percent: 100,
    level: failedStatements > 0 ? 'warn' : 'info',
    message: `还原完成：成功 ${completedStatements} 条，失败 ${failedStatements} 条`,
  })
  return {
    cancelled: false,
    fileName,
    statementCount: processedStatements,
    completedStatements,
    failedStatements,
  }
}
