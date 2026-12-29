import type { HelpTopic } from '../databaseHelpContent'

/** SQLite 基础对象操作：建库文件、建表、改表、索引、联表查询与基础数据变更 */
export const sqliteBasicTopic: HelpTopic = {
  id: 'basic',
  title: '基础对象操作',
  statements: [
    {
      title: '建库（创建数据库文件）',
      sql: `ATTACH DATABASE 'D:/data/shop.db' AS shop;
SELECT name, file FROM pragma_database_list;
PRAGMA encoding;`,
      description: `1) SQLite 没有 CREATE DATABASE 语句，一个数据库就是一个文件；文件不存在时会被自动创建。
2) 本工具连接时选择或新建 .db 文件即完成建库；ATTACH 用于在当前连接中挂载其他库文件。
3) 编码默认 UTF-8，只能在空库首次写入前通过 PRAGMA encoding 指定。
4) page_size、auto_vacuum 等数据库级设置也需在建库阶段确定，之后修改需要重建库。`,
    },
    {
      title: '查看库、表与结构',
      sql: `PRAGMA database_list;
SELECT name, type FROM sqlite_master WHERE type IN ('table', 'view', 'index') ORDER BY type, name;
PRAGMA table_info('orders');`,
      description: `1) SQLite 没有 USE 语句，通过 schema 前缀（main、temp、ATTACH 的别名）区分不同库文件。
2) sqlite_master（别名 sqlite_schema）保存库内全部对象定义，是查看表、视图与索引的统一入口。
3) PRAGMA table_info 相当于其他数据库的 DESC，可查看列类型、是否非空与主键信息。`,
    },
    {
      title: '创建表',
      sql: `CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL,
  order_no TEXT NOT NULL COLLATE NOCASE UNIQUE,
  amount NUMERIC NOT NULL DEFAULT 0,
  status INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);`,
      description: `1) 只有 INTEGER PRIMARY KEY 是自增行 ID 的别名，其他类型的主键不会自增。
2) SQLite 采用动态类型，声明类型只决定类型亲和性，但建模时仍应明确写出。
3) 金额可用 NUMERIC，或使用 INTEGER 存最小单位（分）以避免浮点误差。
4) SQLite 没有列注释语法，字段含义需通过命名规范或外部文档维护。`,
    },
    {
      title: '修改表结构',
      sql: `ALTER TABLE orders ADD COLUMN remark TEXT;
ALTER TABLE orders RENAME COLUMN remark TO memo;
ALTER TABLE orders DROP COLUMN memo;
ALTER TABLE orders RENAME TO orders_archive;`,
      description: `1) SQLite 的 ALTER TABLE 只支持加列、改列名、删列（3.35.0+）与改表名，不支持改列类型、加约束。
2) 需要改列类型或加约束时，按「建新表 → 复制数据 → 改名 → 重建索引」的流程在事务中完成。
3) DROP COLUMN 在旧版本不可用，执行前先通过 SELECT sqlite_version(); 确认版本。`,
    },
    {
      title: '索引管理',
      sql: `CREATE INDEX IF NOT EXISTS idx_orders_customer_created ON orders (customer_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS uk_orders_order_no ON orders (order_no);
PRAGMA index_list('orders');
PRAGMA index_info('idx_orders_customer_created');`,
      description: `1) 联合索引同样遵循最左前缀；SQLite 单个查询通常只用一个索引，更需要合适的联合索引设计。
2) 加 IF NOT EXISTS 可让初始化脚本重复执行，便于在多个库文件上建表。
3) PRAGMA index_list / index_info 可查看索引及其列顺序，EXPLAIN QUERY PLAN 可确认是否命中。`,
    },
    {
      title: '联表查询',
      sql: `SELECT o.order_no, o.amount, c.name AS customer_name
FROM orders o
JOIN customers c ON c.id = o.customer_id
WHERE o.status = 1
ORDER BY o.created_at DESC
LIMIT 100;

SELECT c.id, c.name, COUNT(o.id) AS order_count
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id
GROUP BY c.id, c.name
ORDER BY order_count DESC;`,
      description: `1) SQLite 支持 INNER JOIN 与 LEFT JOIN，RIGHT JOIN、FULL OUTER JOIN 需要 3.39.0 及以上版本。
2) 关联列建议建立索引，并通过 EXPLAIN QUERY PLAN 确认没有对大表做全表扫描的嵌套循环。
3) 深分页使用 LIMIT ... OFFSET ... 会逐行跳过，数据量大时改用游标字段翻页，如 WHERE id > 上一页最大 id。`,
    },
    {
      title: '基础数据写入与清理',
      sql: `INSERT INTO orders (customer_id, order_no, amount) VALUES (1001, 'NO20260101001', 199.00);
UPDATE orders SET status = 2 WHERE order_no = 'NO20260101001';
DELETE FROM orders WHERE status = 2 AND created_at < '2025-01-01';
DELETE FROM order_log;`,
      description: `1) SQLite 不支持 TRUNCATE，清空表使用不带 WHERE 的 DELETE FROM。
2) 批量写入建议包在单个事务中（BEGIN ... COMMIT），避免每次写入都触发磁盘同步。
3) 大量删除后数据库文件不会自动变小，可执行 VACUUM 回收空间，但需要等值的额外磁盘空间。`,
    },
  ],
}
