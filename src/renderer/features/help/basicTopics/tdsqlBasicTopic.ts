import type { HelpTopic } from '../databaseHelpContent'

/** TDSQL（MySQL 版）基础对象操作：建库、分片表、改表、索引、联表查询与基础数据变更 */
export const tdsqlBasicTopic: HelpTopic = {
  id: 'basic',
  title: '基础对象操作',
  statements: [
    {
      title: '创建数据库',
      sql: `CREATE DATABASE IF NOT EXISTS shop DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
SHOW DATABASES;`,
      description: `1) TDSQL MySQL 版的建库语法与 MySQL 一致，库会在各分片节点创建，账号需具备对应权限。
2) 建议库名带业务前缀，便于在管控台与其他实例、其他业务区分。
3) 创建后在管控台确认库在各 SET 节点上的创建状态是否一致。`,
    },
    {
      title: '创建分片表',
      sql: `CREATE TABLE shop.orders (
  id BIGINT NOT NULL AUTO_INCREMENT COMMENT '主键',
  customer_id BIGINT NOT NULL COMMENT '分片键',
  order_no VARCHAR(32) NOT NULL COMMENT '订单号',
  amount DECIMAL(12,2) NOT NULL DEFAULT 0.00 COMMENT '订单金额',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (id),
  KEY idx_customer_created (customer_id, created_at)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '订单表'
SHARDKEY = customer_id;`,
      description: `1) 分片表必须指定分片键（SHARDKEY），分片键决定数据分布与查询路由。
2) 分片键应选择区分度高、且大部分业务查询都会携带的列；分片键确定后一般不可修改。
3) 分片键之外的高频查询列，建议与分片键组合成联合索引，让过滤尽量在分片内完成。
4) 数据量小且不随业务增长的表可建为广播表（通过管控台创建），与分片表关联时无需重复下发。`,
    },
    {
      title: '修改表结构',
      sql: `ALTER TABLE shop.orders
  ADD COLUMN remark VARCHAR(255) NULL COMMENT '备注' AFTER created_at,
  MODIFY COLUMN amount DECIMAL(14,2) NOT NULL DEFAULT 0.00 COMMENT '订单金额';`,
      description: `1) 分布式 DDL 会下发到所有分片执行，整体耗时取决于最慢分片，建议在业务低峰执行。
2) 把多个变更写在一条 ALTER 中，可减少下发次数与表重建开销。
3) 修改或删除分片键列会触发数据重分布，需先在管控台评估影响再执行。
4) 执行后通过管控台或本工具的 TDSQL 监控面板确认各分片结构一致。`,
    },
    {
      title: '索引管理',
      sql: `ALTER TABLE shop.orders ADD UNIQUE KEY uk_order_no (order_no);
ALTER TABLE shop.orders ADD KEY idx_status_created (status, created_at);
SHOW INDEX FROM shop.orders;
ALTER TABLE shop.orders DROP INDEX idx_status_created;`,
      description: `1) 唯一索引只在单个分片内保证唯一；需要全局唯一时，唯一索引应包含分片键，或由应用层、序列服务生成唯一编号。
2) 索引定义会下发到所有分片，建议把分片键作为索引首列，便于路由后本地过滤。
3) SHOW INDEX 只反映当前节点，各分片索引是否一致需在管控台核对。`,
    },
    {
      title: '联表查询',
      sql: `SELECT o.order_no, o.amount, d.detail
FROM shop.orders o
JOIN shop.order_detail d ON d.order_id = o.id AND d.customer_id = o.customer_id
WHERE o.customer_id = 1001
ORDER BY o.created_at DESC
LIMIT 100;

SELECT status, COUNT(*) AS cnt FROM shop.orders GROUP BY status;`,
      description: `1) 参与关联的表使用相同分片键，且条件中带分片键时，proxy 可将整个查询下推到单个分片执行。
2) 缺少分片键条件、或关联列与分片键无关时会产生跨分片查询，需要汇总各分片结果，性能明显下降。
3) 不带分片键的 GROUP BY、ORDER BY 与聚合会在所有分片执行后汇总，需关注返回行数与内存开销。
4) 可结合 EXPLAIN 与管控台慢查询分析，确认查询实际下发的分片数量。`,
    },
    {
      title: '基础数据写入与清理',
      sql: `INSERT INTO shop.orders (customer_id, order_no, amount) VALUES (1001, 'NO20260101001', 199.00);
UPDATE shop.orders SET amount = 209.00 WHERE customer_id = 1001 AND order_no = 'NO20260101001';
DELETE FROM shop.orders WHERE customer_id = 1001 AND status = 2;`,
      description: `1) 带分片键条件的写入与更新会路由到单个分片，性能最好。
2) 不带分片键的 UPDATE / DELETE 会下发到所有分片，执行前先用相同条件 SELECT 确认影响范围。
3) 跨分片事务由分布式事务保证一致性，开销高于单分片事务；同一业务操作尽量保持分片键一致。
4) 批量导入建议按分片键分批提交，避免大事务长时间占用节点资源。`,
    },
    {
      title: '查看表结构与分片定义',
      sql: `USE shop;
SHOW TABLES;
SHOW CREATE TABLE shop.orders;
SHOW FULL COLUMNS FROM shop.orders;`,
      description: `1) SHOW CREATE TABLE 会输出分片键定义（shardkey），是判断查询能否路由到单分片的基础。
2) SHOW TABLES 只列出当前默认库下的表，切换库需先执行 USE。
3) 表结构的权威信息以管控台的分布式元数据为准，个别节点不一致说明结构同步未完成。`,
    },
  ],
}
