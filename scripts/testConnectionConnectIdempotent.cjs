const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {
  ConnectionManager,
} = require('../dist/main/database/connectionManager')

/**
 * 回归场景：还原/导入等长任务开始后，UI 仍可能重复触发 connect
 *（树节点展开、选中、双击等）。旧实现会对已存在连接无条件
 *「先关闭旧会话再重建」，导致长任务持有的连接快照被关闭，
 * 后续语句报 "Can't add new command when connection is in closed state"。
 *
 * 本用例用 SQLite 复现该时序：
 * 1. 建连后取到连接快照（等价于 restore 内部的 resolveActiveConnection 结果）
 * 2. 快照仍在被使用时再次 connect
 * 3. 断言重复 connect 复用同一底层连接，且快照连接仍可执行 SQL
 * 4. 会话真的失效时，connect 应重建并恢复可用
 */

function sqliteDraft(database) {
  return {
    name: '连接重复建立回归',
    type: 'SQLite',
    host: '',
    port: 0,
    username: '',
    password: '',
    database,
    timeout: 30,
    charset: 'utf8mb4',
  }
}

async function probe(activeConn) {
  return activeConn.adapter.executeSQL(
    activeConn.connection,
    'main',
    'SELECT 1 AS ok',
  )
}

async function main() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sqltool-connect-idempotent-'))
  const manager = new ConnectionManager(path.join(root, 'user-data'))
  const databasePath = path.join(root, 'target.sqlite')

  try {
    manager.createSavedConnection(sqliteDraft(databasePath))
    const connectionId = manager.getConnectionCatalog().connections[0].id
    assert.equal((await manager.connect(connectionId)).success, true)

    // 1) 长任务开始时拿到的连接快照（与 restore 一致，直接引用注册表中的对象）
    const snapshot = manager.connections.get(connectionId)
    assert.ok(snapshot, '首次建连后应存在活动连接')

    // 2) 长任务执行期间重复触发 connect
    const repeated = await manager.connect(connectionId)
    assert.equal(repeated.success, true)

    // 3) 必须复用同一底层连接，且快照连接仍能继续执行 SQL
    const afterRepeated = manager.connections.get(connectionId)
    assert.equal(
      afterRepeated.connection,
      snapshot.connection,
      '重复 connect 应复用现有会话，而不是重建',
    )
    const aliveResult = await probe(snapshot)
    assert.equal(
      aliveResult.success,
      true,
      `重复 connect 后原会话必须仍然可用: ${aliveResult.message}`,
    )
    assert.deepEqual(await manager.getDatabases(connectionId), ['main'])

    // 4) 会话真的失效时，connect 应重建并恢复可用
    await snapshot.adapter.close(snapshot.connection)
    const rebuilt = await manager.connect(connectionId)
    assert.equal(rebuilt.success, true)
    assert.notEqual(
      manager.connections.get(connectionId).connection,
      snapshot.connection,
      '会话失效后 connect 应重建底层连接',
    )
    assert.deepEqual(await manager.getDatabases(connectionId), ['main'])

    console.log('[连接重复建立回归测试] 全部通过')
  } finally {
    await manager.closeAll()
    fs.rmSync(root, { recursive: true, force: true })
  }
}

main().catch(error => {
  console.error('[连接重复建立回归测试] 失败', error)
  process.exitCode = 1
})
