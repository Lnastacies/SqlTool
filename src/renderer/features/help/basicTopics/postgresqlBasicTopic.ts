import type { HelpTopic } from '../databaseHelpContent'

/** PostgreSQL 基础对象操作：建库、建表、改表、索引、联表查询与基础数据变更 */
export const postgresqlBasicTopic: HelpTopic = {
  id: 'basic',
  title: '基础对象操作',
  statements: [
    {
      title: '创建数据库',
      sql: `CREATE DATABASE shop WITH ENCODING 'UTF8' TEMPLATE template0;
SELECT datname, pg_encoding_to_char(encoding) AS encoding FROM pg_database ORDER BY datname;`,
      description: `1) CREATE DATABASE 不能放在事务块中执行，需作为独立语句提交。
2) 编码与排序规则创建后不可修改，建模前需确认；指定 TEMPLATE template0 可避免继承模板库的排序规则冲突。
3) 从 PostgreSQL 15 起 public schema 默认收紧权限，新建库后需按需授予 USAGE 与 CREATE。`,
    },
    {
      title: '查看库、schema 与搜索路径',
      sql: `SELECT current_database() AS db, current_schema() AS schema, current_user AS user_name;
CREATE SCHEMA IF NOT EXISTS app;
SET search_path TO app, public;`,
      description: `1) PostgreSQL 的连接绑定到具体库，切换数据库需重新连接（psql 中使用 \\c 库名）。
2) 表归属到 schema，未加前缀的对象名按 search_path 顺序解析；建议业务表放在独立 schema，而不是全部堆在 public。
3) 脚本中建议显式写「schema.表名」，避免执行环境 search_path 不同导致找不到对象。`,
    },
    {
      title: '创建表',
      sql: `CREATE TABLE app.orders (
  id BIGSERIAL PRIMARY KEY,
  customer_id BIGINT NOT NULL,
  order_no VARCHAR(32) NOT NULL UNIQUE,
  amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  status SMALLINT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT now()
);
COMMENT ON TABLE app.orders IS '订单表';
COMMENT ON COLUMN app.orders.status IS '状态：0待支付 1已支付 2已取消';`,
      description: `1) BIGSERIAL 会隐式创建序列；PostgreSQL 10+ 也可使用 GENERATED ALWAYS AS IDENTITY。
2) 未加引号的标识符会被折叠为小写，建议统一使用小写字母与下划线，避免大小写引号混用。
3) 金额使用 NUMERIC，不要使用浮点类型。
4) 注释需单独执行 COMMENT ON，与 MySQL 写在列定义中的 COMMENT 不同。`,
    },
    {
      title: '修改表结构',
      sql: `ALTER TABLE app.orders ADD COLUMN remark VARCHAR(255);
ALTER TABLE app.orders ALTER COLUMN amount TYPE NUMERIC(14,2);
ALTER TABLE app.orders RENAME COLUMN remark TO memo;
ALTER TABLE app.orders DROP COLUMN memo;`,
      description: `1) 修改列类型时数据无法自动转换会报错，可用 USING 指定转换表达式，如 ALTER COLUMN amount TYPE TEXT USING amount::TEXT。
2) PostgreSQL 11+ 增加带默认值的列不再重写全表，但改列类型仍可能重写数据，需评估锁时间与磁盘空间。
3) 大表变更建议先设置 lock_timeout，避免长时间等待锁阻塞业务。`,
    },
    {
      title: '索引管理',
      sql: `CREATE INDEX idx_orders_customer_created ON app.orders (customer_id, created_at DESC);
CREATE INDEX idx_orders_paid ON app.orders (order_no) WHERE status = 1;
SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'app' AND tablename = 'orders';`,
      description: `1) 联合索引按最左前缀命中，(customer_id, created_at DESC) 适合按客户查最近订单。
2) 部分索引（WHERE status = 1）只索引满足条件的数据，体积更小，适合状态分布不均的场景。
3) 大表建索引可加 CONCURRENTLY 避免长时间阻塞写入，但会消耗更多时间且不能在事务块中执行。
4) 函数条件可建表达式索引，如 CREATE INDEX ON app.orders (lower(order_no))。`,
    },
    {
      title: '联表查询',
      sql: `SELECT o.order_no, o.amount, c.name AS customer_name
FROM app.orders o
JOIN app.customers c ON c.id = o.customer_id
WHERE o.status = 1
ORDER BY o.created_at DESC
LIMIT 100;

SELECT c.id, c.name, COUNT(o.id) AS order_count
FROM app.customers c
LEFT JOIN app.orders o ON o.customer_id = c.id AND o.status = 1
GROUP BY c.id, c.name
ORDER BY order_count DESC
LIMIT 20;`,
      description: `1) LEFT JOIN 时把右表的过滤条件写在 ON 中可保留左表全部记录；写到 WHERE 中会退化为 INNER JOIN。
2) 关联列类型不一致会带来隐式转换，可能导致索引失效。
3) 多表关联后出现重复行时，先检查关联条件是否为一对多，再考虑 DISTINCT 或改用 EXISTS。`,
    },
    {
      title: '基础数据写入与清理',
      sql: `INSERT INTO app.orders (customer_id, order_no, amount) VALUES (1001, 'NO20260101001', 199.00);
UPDATE app.orders SET status = 2 WHERE order_no = 'NO20260101001';
DELETE FROM app.orders WHERE status = 2 AND created_at < '2025-01-01';
TRUNCATE TABLE app.order_log;`,
      description: `1) UPDATE / DELETE 务必带 WHERE，可先用事务包裹并 SELECT 验证，确认后再 COMMIT。
2) TRUNCATE 会加排他锁且不可回滚，需要重置自增序列时使用 TRUNCATE ... RESTART IDENTITY。
3) 大批量删除建议按主键分页执行，并关注 autovacuum 是否跟得上，避免表膨胀。`,
    },
  ],
}
