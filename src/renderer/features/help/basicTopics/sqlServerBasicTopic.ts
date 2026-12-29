import type { HelpTopic } from '../databaseHelpContent'

/** SQL Server 基础对象操作：建库、建表、改表、索引、联表查询与基础数据变更 */
export const sqlServerBasicTopic: HelpTopic = {
  id: 'basic',
  title: '基础对象操作',
  statements: [
    {
      title: '创建数据库',
      sql: `CREATE DATABASE shop ON PRIMARY
(
    NAME = N'shop_data',
    FILENAME = N'D:\\SQLData\\shop_data.mdf',
    SIZE = 512MB,
    FILEGROWTH = 256MB
)
LOG ON
(
    NAME = N'shop_log',
    FILENAME = N'D:\\SQLLog\\shop_log.ldf',
    SIZE = 256MB,
    FILEGROWTH = 128MB
);`,
      description: `1) 显式指定数据文件与日志文件的位置、初始大小与增长方式，避免默认百分比增长造成文件碎片。
2) 生产库建议使用固定增长量（如 256MB），并按业务量预估初始大小。
3) 需要时间点恢复时，创建后设置 ALTER DATABASE shop SET RECOVERY FULL; 并配置日志备份。`,
    },
    {
      title: '查看与切换数据库',
      sql: `SELECT name, state_desc, recovery_model_desc, compatibility_level FROM sys.databases ORDER BY name;
USE shop;
SELECT DB_NAME() AS current_db, SCHEMA_NAME() AS current_schema;`,
      description: `1) USE 只切换当前会话的默认库，不影响其他连接与其他会话。
2) 表归属到 schema，默认 dbo，完整写法为「库名.dbo.表名」。
3) 生产脚本建议写三段式名称，避免依赖当前默认库导致误操作。`,
    },
    {
      title: '创建表',
      sql: `CREATE TABLE dbo.orders (
    id BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_orders PRIMARY KEY,
    customer_id BIGINT NOT NULL,
    order_no NVARCHAR(32) NOT NULL,
    amount DECIMAL(12,2) NOT NULL CONSTRAINT DF_orders_amount DEFAULT 0,
    status TINYINT NOT NULL CONSTRAINT DF_orders_status DEFAULT 0,
    created_at DATETIME2(0) NOT NULL CONSTRAINT DF_orders_created_at DEFAULT SYSDATETIME()
);
CREATE UNIQUE INDEX uk_orders_order_no ON dbo.orders (order_no);`,
      description: `1) 中文与多语言文本使用 NVARCHAR，VARCHAR 在非当前代码页字符上会乱码。
2) IDENTITY(1,1) 为自增列，需要手工写入时使用 SET IDENTITY_INSERT dbo.orders ON。
3) 时间列推荐 DATETIME2，精度高于 DATETIME；默认值使用 SYSDATETIME()。
4) 主键与默认值约束显式命名，后续变更与排查更容易定位。`,
    },
    {
      title: '修改表结构',
      sql: `ALTER TABLE dbo.orders ADD remark NVARCHAR(255) NULL;
ALTER TABLE dbo.orders ALTER COLUMN amount DECIMAL(14,2) NOT NULL;
EXEC sp_rename 'dbo.orders.remark', 'memo', 'COLUMN';
ALTER TABLE dbo.orders DROP COLUMN memo;`,
      description: `1) 改列类型前需确认该列上没有依赖的索引与约束，必要时先删除再重建。
2) sp_rename 只修改对象名称，不会更新视图、存储过程中的引用，重命名后需同步调整。
3) 大表增加 NOT NULL 且带默认值的列应评估锁范围与日志增长，建议在业务低峰执行。`,
    },
    {
      title: '索引管理',
      sql: `CREATE NONCLUSTERED INDEX idx_orders_customer_created ON dbo.orders (customer_id, created_at DESC) INCLUDE (amount);
SELECT i.name, i.type_desc, i.is_unique, c.name AS column_name, ic.key_ordinal
FROM sys.indexes i
JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
WHERE i.object_id = OBJECT_ID('dbo.orders')
ORDER BY i.index_id, ic.key_ordinal;`,
      description: `1) 聚簇索引决定数据物理顺序，主键默认创建聚簇索引；避免使用宽列或随机值（如 GUID）作为聚簇键。
2) INCLUDE 把非键列附加到叶子节点，可覆盖查询、减少回表。
3) 碎片率 5%~30% 可用 ALTER INDEX ... REORGANIZE，超过 30% 再考虑 REBUILD。`,
    },
    {
      title: '联表查询',
      sql: `SELECT o.order_no, o.amount, c.name AS customer_name
FROM dbo.orders o
INNER JOIN dbo.customers c ON c.id = o.customer_id
WHERE o.status = 1
ORDER BY o.created_at DESC
OFFSET 0 ROWS FETCH NEXT 100 ROWS ONLY;

SELECT c.id, c.name, COUNT(o.id) AS order_count
FROM dbo.customers c
LEFT JOIN dbo.orders o ON o.customer_id = c.id AND o.status = 1
GROUP BY c.id, c.name
ORDER BY order_count DESC;`,
      description: `1) SQL Server 2012+ 使用 ORDER BY ... OFFSET ... FETCH 分页，旧版本可用 TOP 或 ROW_NUMBER()。
2) 需要保留左表全部记录时使用 LEFT JOIN，并把右表过滤条件写在 ON 中。
3) 关联列类型不一致会触发隐式转换，可能导致索引失效。
4) 关联后查看实际执行计划，重点确认预估行数与实际行数偏差较大的运算符。`,
    },
    {
      title: '基础数据写入与清理',
      sql: `INSERT INTO dbo.orders (customer_id, order_no, amount) VALUES (1001, N'NO20260101001', 199.00);
UPDATE dbo.orders SET status = 2 WHERE order_no = N'NO20260101001';
DELETE FROM dbo.orders WHERE status = 2 AND created_at < '2025-01-01';
TRUNCATE TABLE dbo.order_log;`,
      description: `1) 字符串常量加 N 前缀表示 Unicode，写入 NVARCHAR 列时必须带上。
2) UPDATE / DELETE 建议先在同一事务中执行并用 SELECT 核对影响行数，确认后再 COMMIT。
3) TRUNCATE 需要更高权限且不能带 WHERE，会重置 IDENTITY 种子。`,
    },
  ],
}
