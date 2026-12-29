import type { HelpTopic } from '../databaseHelpContent'

/** MySQL 基础对象操作：建库、建表、改表、索引、联表查询与基础数据变更 */
export const mysqlBasicTopic: HelpTopic = {
  id: 'basic',
  title: '基础对象操作',
  statements: [
    {
      title: '创建数据库',
      sql: `CREATE DATABASE IF NOT EXISTS shop DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
SHOW CREATE DATABASE shop;`,
      description: `1) 建库时显式指定字符集与排序规则，避免继承实例默认值后与其他库不一致。
2) utf8mb4 支持 emoji 与生僻字；排序规则可用 utf8mb4_general_ci，MySQL 8.0 也可选 utf8mb4_0900_ai_ci。
3) 库名建议使用小写字母与下划线，跨平台迁移时不受 lower_case_table_names 影响。`,
    },
    {
      title: '查看与切换数据库',
      sql: `SHOW DATABASES;
USE shop;
SELECT DATABASE() AS current_db;`,
      description: `1) SHOW DATABASES 只列出当前账号有权限的库。
2) USE 切换当前会话的默认库，本工具的查询窗口同样按会话生效。
3) 脚本中建议始终用「库名.表名」限定，避免默认库被切换后误操作其他库。`,
    },
    {
      title: '创建表',
      sql: `CREATE TABLE shop.orders (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '主键',
  customer_id BIGINT UNSIGNED NOT NULL COMMENT '客户ID',
  order_no VARCHAR(32) NOT NULL COMMENT '订单号',
  amount DECIMAL(12,2) NOT NULL DEFAULT 0.00 COMMENT '订单金额',
  status TINYINT NOT NULL DEFAULT 0 COMMENT '状态：0待支付 1已支付 2已取消',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (id),
  UNIQUE KEY uk_order_no (order_no),
  KEY idx_customer_created (customer_id, created_at)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '订单表';`,
      description: `1) 金额使用 DECIMAL，不要用 FLOAT / DOUBLE，避免精度误差。
2) 每张表都应定义主键，InnoDB 以主键组织数据，无主键会影响维护与复制效率。
3) 列与表都写 COMMENT，后续查看表结构与数据字典时更直观。
4) 只在经常出现在 WHERE、JOIN、ORDER BY 中的列上建索引。`,
    },
    {
      title: '修改表结构',
      sql: `ALTER TABLE shop.orders
  ADD COLUMN remark VARCHAR(255) NULL COMMENT '备注' AFTER status,
  MODIFY COLUMN amount DECIMAL(14,2) NOT NULL DEFAULT 0.00 COMMENT '订单金额';
ALTER TABLE shop.orders DROP COLUMN remark;
ALTER TABLE shop.orders RENAME TO orders_archive;`,
      description: `1) 一次 ALTER 写多个变更，MySQL 只做一次表结构调整，比逐条执行更快。
2) 改表期间会持有元数据锁，大表建议在业务低峰执行，必要时使用 gh-ost 或 pt-online-schema-change。
3) 修改列类型前先确认数据能无损转换并做好备份；改列名使用 CHANGE COLUMN 旧名 新名 类型。`,
    },
    {
      title: '索引管理',
      sql: `CREATE INDEX idx_status_created ON shop.orders (status, created_at);
SHOW INDEX FROM shop.orders;
DROP INDEX idx_status_created ON shop.orders;`,
      description: `1) 联合索引遵循最左前缀，(status, created_at) 可支撑 status 与 status + created_at 两类条件。
2) SHOW INDEX 中 Cardinality 偏低说明该列区分度差，索引收益有限。
3) 索引会增加写入开销与空间占用，避免保留重复索引；调整后可用 EXPLAIN 确认是否命中。`,
    },
    {
      title: '联表查询',
      sql: `SELECT o.order_no, o.amount, c.name AS customer_name
FROM shop.orders o
INNER JOIN shop.customers c ON c.id = o.customer_id
WHERE o.status = 1
  AND o.created_at >= '2026-01-01'
ORDER BY o.created_at DESC
LIMIT 100;

SELECT c.id, c.name, COUNT(o.id) AS order_count
FROM shop.customers c
LEFT JOIN shop.orders o ON o.customer_id = c.id
GROUP BY c.id, c.name
ORDER BY order_count DESC
LIMIT 20;`,
      description: `1) INNER JOIN 只保留两表都匹配的行；需要保留主表全部记录（如没有订单的客户）时使用 LEFT JOIN。
2) 关联列的类型与字符集必须一致，否则会隐式转换导致索引失效。
3) 多表关联时用别名区分同名列，避免 Column in field list is ambiguous 报错。
4) 漏写 ON 条件会产生笛卡尔积，执行前建议用 EXPLAIN 确认关联方式与扫描行数。`,
    },
    {
      title: '基础数据写入与清理',
      sql: `INSERT INTO shop.orders (customer_id, order_no, amount) VALUES (1001, 'NO20260101001', 199.00);
UPDATE shop.orders SET status = 2 WHERE order_no = 'NO20260101001';
DELETE FROM shop.orders WHERE status = 2 AND created_at < '2025-01-01';
TRUNCATE TABLE shop.order_log;`,
      description: `1) UPDATE / DELETE 必须带 WHERE，执行前先用相同条件 SELECT 确认影响范围。
2) 大批量删除建议按主键分页执行，避免长事务与 undo 日志膨胀。
3) TRUNCATE 会清空整表并重置自增值，不能带 WHERE 且无法回滚；DROP TABLE 还会删除表结构与索引，执行前务必确认。`,
    },
  ],
}
