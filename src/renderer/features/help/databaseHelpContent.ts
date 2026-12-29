import type { DatabaseType } from '../../types'
import { BASIC_HELP_TOPICS } from './basicTopics'

/** 帮助文档主题，各数据库统一使用同一套主题顺序，便于左侧导航保持一致 */
export type HelpTopicId =
  | 'install'
  | 'basic'
  | 'user'
  | 'grant'
  | 'config'
  | 'performance'
  | 'troubleshoot'

export interface HelpStatement {
  /** 语句标题，描述这条语句的用途 */
  title: string
  /** 可直接复制执行的 SQL；部分说明型条目没有 SQL */
  sql?: string
  /** 语句说明、注意事项或排查思路 */
  description: string
}

export interface HelpTopic {
  id: HelpTopicId
  title: string
  statements: HelpStatement[]
}

export interface DatabaseHelpDoc {
  type: DatabaseType
  /** 数据库能力概述 */
  intro: string
  topics: HelpTopic[]
}

export const HELP_TOPIC_LABELS: Record<HelpTopicId, string> = {
  install: '安装与配置参数',
  basic: '基础对象操作',
  user: '用户管理',
  grant: '权限授权',
  config: '参数配置',
  performance: '连接与性能',
  troubleshoot: '问题排查',
}

const mysqlDoc: DatabaseHelpDoc = {
  type: 'MySQL',
  intro:
    'MySQL 通过 mysql 系统库管理账号与授权，参数分为全局与会话两级，连接排查主要依赖 PROCESSLIST、INNODB_TRX 与 performance_schema。',
  topics: [
    {
      id: 'install',
      title: '安装与配置参数',
      statements: [
        {
          title: '配置文件位置与生效方式',
          description: `Linux 常见路径：/etc/my.cnf、/etc/mysql/my.cnf、$MYSQL_HOME/my.cnf；Windows 为安装目录下的 my.ini。
1) 可通过 mysqld --verbose --help 查看实际加载的配置文件顺序。
2) 动态参数可用 SET GLOBAL 或 SET PERSIST 生效；静态参数需写入配置文件并重启。
3) 修改配置文件后务必重启实例，并确认启动日志无参数错误。`,
        },
        {
          title: '查看关键安装参数',
          sql: `SHOW VARIABLES WHERE Variable_name IN ('datadir', 'port', 'socket', 'character_set_server', 'collation_server', 'max_connections', 'innodb_buffer_pool_size', 'innodb_log_file_size', 'time_zone', 'lower_case_table_names');`,
          description: `datadir 为数据目录，迁移或备份前必须确认；lower_case_table_names 在初始化后不可修改，跨平台迁移时需特别注意。`,
        },
        {
          title: 'my.cnf 常用配置示例',
          sql: `[mysqld]
port = 3306
character-set-server = utf8mb4
collation-server = utf8mb4_general_ci
max_connections = 500
innodb_buffer_pool_size = 8G
innodb_log_file_size = 1G
innodb_flush_log_at_trx_commit = 1
sync_binlog = 1
slow_query_log = ON
long_query_time = 1
default-time-zone = '+08:00'`,
          description: `1) innodb_buffer_pool_size 建议为物理内存的 50%~70%，是 InnoDB 最重要的性能参数。
2) innodb_flush_log_at_trx_commit=1 与 sync_binlog=1 保证崩溃安全，对写入性能敏感的场景可评估后放宽。
3) 字符集统一使用 utf8mb4，避免 emoji 与生僻字写入失败。`,
        },
        {
          title: '安装后基础检查',
          sql: `SELECT VERSION() AS version, @@sql_mode AS sql_mode;
SHOW VARIABLES LIKE 'max_connections';
SHOW STATUS LIKE 'Uptime';`,
          description: `安装完成后确认版本、SQL 模式、连接上限与服务运行时长；建议同时检查防火墙端口、远程访问权限与备份任务是否已配置。`,
        },
      ],
    },
    BASIC_HELP_TOPICS.MySQL,
    {
      id: 'user',
      title: '用户管理',
      statements: [
        {
          title: '查看所有用户',
          sql: 'SELECT User, Host, account_locked, password_expired FROM mysql.user ORDER BY User, Host;',
          description: '账号由「用户名 + 主机」共同确定，同一用户名不同 Host 属于不同账号。',
        },
        {
          title: '创建用户',
          sql: "CREATE USER 'app_user'@'%' IDENTIFIED BY 'StrongPass!2026';",
          description: 'Host 为 % 表示允许任意主机连接；生产环境建议限定为具体网段或主机名。',
        },
        {
          title: '修改密码',
          sql: "ALTER USER 'app_user'@'%' IDENTIFIED BY 'NewPass!2026';",
          description: 'MySQL 5.7.6+ 与 8.x 推荐使用 ALTER USER，会同步更新认证信息。',
        },
        {
          title: '锁定 / 解锁账号',
          sql: "ALTER USER 'app_user'@'%' ACCOUNT LOCK;\nALTER USER 'app_user'@'%' ACCOUNT UNLOCK;",
          description: '临时停用账号但保留授权，恢复时无需重新配置权限。',
        },
        {
          title: '删除用户',
          sql: "DROP USER IF EXISTS 'app_user'@'%';",
          description: '删除账号会同时移除其授权记录，操作前请确认没有业务仍在使用。',
        },
      ],
    },
    {
      id: 'grant',
      title: '权限授权',
      statements: [
        {
          title: '查看账号现有权限',
          sql: "SHOW GRANTS FOR 'app_user'@'%';",
          description: '输出包含全局、库级、表级与列级授权，排查权限问题时优先确认这里。',
        },
        {
          title: '授予库级读写权限',
          sql: "GRANT SELECT, INSERT, UPDATE, DELETE ON `shop`.* TO 'app_user'@'%';",
          description: '按最小权限原则只授予业务需要的语句类型，避免直接授予 ALL PRIVILEGES。',
        },
        {
          title: '授予只读权限',
          sql: "GRANT SELECT ON `shop`.* TO 'ro_user'@'%';",
          description: '报表、离线分析等场景建议使用独立只读账号。',
        },
        {
          title: '回收权限',
          sql: "REVOKE DELETE ON `shop`.* FROM 'app_user'@'%';",
          description: '回收后可用 SHOW GRANTS 再次确认；若使用旧版授权表手工改表，需要执行 FLUSH PRIVILEGES。',
        },
        {
          title: '刷新权限缓存',
          sql: 'FLUSH PRIVILEGES;',
          description: '直接操作 mysql 系统授权表后必须执行，正常 GRANT/REVOKE 会自动生效。',
        },
      ],
    },
    {
      id: 'config',
      title: '参数配置',
      statements: [
        {
          title: '查看参数当前值',
          sql: "SHOW VARIABLES LIKE 'max_connections';",
          description: '也可使用 SHOW VARIABLES LIKE 前缀批量查看同类参数。',
        },
        {
          title: '会话级临时调整',
          sql: 'SET SESSION long_query_time = 1;',
          description: '仅对当前连接生效，连接断开后自动恢复。',
        },
        {
          title: '全局动态调整',
          sql: 'SET GLOBAL max_connections = 500;',
          description: '立即生效但重启失效；确认参数是否可动态修改可查看其 Variables 属性。',
        },
        {
          title: '持久化参数（8.0+）',
          sql: 'SET PERSIST max_connections = 500;',
          description: '写入 mysqld-auto.cnf，重启后仍生效；可用 RESET PERSIST 撤销。',
        },
        {
          title: '查看连接与线程状态',
          sql: "SHOW STATUS LIKE 'Threads_%';",
          description: 'Threads_connected 表示当前连接数，Threads_running 表示正在执行的线程数。',
        },
        {
          title: '开启慢查询日志',
          sql: "SET GLOBAL slow_query_log = ON;\nSET GLOBAL long_query_time = 1;\nSHOW VARIABLES LIKE 'slow_query_log_file';",
          description: '长时间慢查询会写入日志文件，可结合 performance_schema 进一步分析。',
        },
      ],
    },
    {
      id: 'performance',
      title: '连接与性能',
      statements: [
        {
          title: '查看当前连接与执行中语句',
          sql: 'SHOW FULL PROCESSLIST;',
          description: '关注 Time 较大、State 为 Locked 或 Sending data 的会话。',
        },
        {
          title: '按用户统计连接数',
          sql: 'SELECT USER, COUNT(*) AS connections FROM information_schema.PROCESSLIST GROUP BY USER ORDER BY connections DESC;',
          description: '连接数异常升高时，先定位是哪个应用账号占用。',
        },
        {
          title: '查看长时间未提交事务',
          sql: 'SELECT trx_id, trx_state, trx_started, trx_mysql_thread_id, trx_query FROM information_schema.INNODB_TRX ORDER BY trx_started;',
          description: '长事务会持有锁并阻碍 purge，必要时确认业务后终止对应会话。',
        },
        {
          title: '查看锁等待（8.0）',
          sql: 'SELECT * FROM performance_schema.data_lock_waits;',
          description: '结合 performance_schema.data_locks 定位阻塞方与被阻塞方。',
        },
        {
          title: '查看表数据与索引大小',
          sql: "SELECT TABLE_NAME, TABLE_ROWS, ROUND(DATA_LENGTH/1024/1024, 2) AS data_mb, ROUND(INDEX_LENGTH/1024/1024, 2) AS index_mb FROM information_schema.TABLES WHERE TABLE_SCHEMA = 'shop' ORDER BY DATA_LENGTH DESC;",
          description: '用于排查空间增长异常、大表统计信息偏差等问题。',
        },
        {
          title: '终止会话',
          sql: 'KILL 12345;',
          description: '12345 为 PROCESSLIST 中的 Id；生产环境请确认会话归属后再执行。',
        },
      ],
    },
    {
      id: 'troubleshoot',
      title: '问题排查',
      statements: [
        {
          title: '连接数占满：确认上限与当前连接',
          sql: `SHOW VARIABLES LIKE 'max_connections';
SHOW STATUS LIKE 'Threads_connected';
SHOW STATUS LIKE 'Threads_running';
SHOW STATUS LIKE 'Max_used_connections';`,
          description: `Threads_connected 接近 max_connections 时，新连接会报 1040 Too many connections。
1) 先比较当前连接数与上限，Max_used_connections 可判断历史峰值。
2) Threads_running 很高说明是并发执行压力，而不仅是连接堆积。`,
        },
        {
          title: '连接数占满：按账号与来源定位占用方',
          sql: `SELECT USER, HOST, COUNT(*) AS cnt FROM information_schema.PROCESSLIST GROUP BY USER, HOST ORDER BY cnt DESC;
SELECT COMMAND, COUNT(*) AS cnt FROM information_schema.PROCESSLIST GROUP BY COMMAND;`,
          description: `1) 按账号与来源地址聚合，快速看出是哪个应用或主机占用最多。
2) COMMAND 分布中 Sleep 占比高通常是连接池过大或连接未回收；Query 占比高则更像并发压力。`,
        },
        {
          title: '连接数占满：清理长时间空闲连接',
          sql: `SELECT ID, USER, HOST, DB, COMMAND, TIME, STATE FROM information_schema.PROCESSLIST WHERE COMMAND = 'Sleep' AND TIME > 300 ORDER BY TIME DESC;
KILL 12345;`,
          description: `Sleep 且 TIME 很大一般是连接池未回收或应用未关闭连接。
1) 先抽样确认这些会话是否可以安全清理，再逐个 KILL。
2) 同时检查 wait_timeout、interactive_timeout 是否过大，避免空闲连接长期占用。`,
        },
        {
          title: '连接数占满：应急放行与根因处理',
          sql: `SET GLOBAL max_connections = 1000;
SHOW VARIABLES LIKE 'wait_timeout';
SHOW VARIABLES LIKE 'max_connections';`,
          description: `临时调大上限只能争取处理时间，重启后会失效，建议同时写入配置文件或使用 SET PERSIST。
根因排查方向：
1) 应用连接池最大连接数是否超过数据库承载能力。
2) 是否存在连接泄漏、重连风暴或慢 SQL 长时间占用连接。
3) 是否有大量未提交事务导致连接无法释放。`,
        },
        {
          title: '锁表排查：定位锁等待与阻塞来源',
          sql: `SELECT * FROM performance_schema.data_lock_waits;
SELECT waiting_pid, waiting_query, blocking_pid, blocking_query FROM sys.innodb_lock_waits;`,
          description: `1) data_lock_waits 适合 MySQL 8.0，直接给出等待关系。
2) sys.innodb_lock_waits 会同时展示阻塞方与被阻塞方的 SQL，便于快速定位。
3) 若查询卡在 DDL，可继续查看 performance_schema.metadata_locks 是否被元数据锁阻塞。`,
        },
        {
          title: '锁表排查：长事务与表级锁',
          sql: `SELECT trx_id, trx_state, trx_started, TIMESTAMPDIFF(SECOND, trx_started, NOW()) AS seconds, trx_mysql_thread_id, trx_query FROM information_schema.INNODB_TRX ORDER BY trx_started;
SHOW OPEN TABLES WHERE In_use > 0;
SELECT * FROM performance_schema.metadata_locks WHERE lock_status = 'PENDING';`,
          description: `行锁等待大多来自长事务：事务未提交、事务内包含远程调用或大批量操作。
1) INNODB_TRX 中 seconds 很大的事务是重点怀疑对象，记下 trx_mysql_thread_id。
2) SHOW OPEN TABLES 可发现表级锁占用，常见于 MyISAM 或显式 LOCK TABLES。
3) metadata_locks 可定位 DDL 被谁阻塞，避免盲目重试。`,
        },
        {
          title: '锁表排查：解除阻塞并预防复发',
          sql: 'KILL 12345;',
          description: `1) 确认阻塞会话归属后，通过 KILL 终止，或在业务侧提交/回滚长事务。
2) 预防措施：缩短事务、避免事务内调用外部接口、为条件列补充索引以减少锁范围。
3) 大表 DDL 放到低峰执行，并设置 lock_wait_timeout，避免长时间排队。`,
        },
        {
          title: '耗时过长 SQL：先找正在执行的慢语句',
          sql: `SELECT ID, USER, HOST, DB, TIME, STATE, LEFT(INFO, 200) AS sql_text FROM information_schema.PROCESSLIST WHERE COMMAND <> 'Sleep' AND TIME > 5 ORDER BY TIME DESC;`,
          description: `按 TIME 倒序可以直接看到当前执行最久的语句。
重点关注 STATE：Sending data、Copying to tmp table、Creating sort index、Waiting for table metadata lock 等状态分别对应不同瓶颈。`,
        },
        {
          title: '耗时过长 SQL：开启慢查询日志留痕',
          sql: `SET GLOBAL slow_query_log = ON;
SET GLOBAL long_query_time = 1;
SHOW VARIABLES LIKE 'slow_query_log_file';`,
          description: `当前慢 SQL 只能反映瞬时情况，慢查询日志才能保留历史。
1) long_query_time 建议先设为 1 秒，稳定后再按业务调整。
2) 日志文件可使用 mysqldumpslow 或 pt-query-digest 聚合分析，找出 TOP 耗时与扫描行数最多的语句。`,
        },
        {
          title: '耗时过长 SQL：分析执行计划',
          sql: `EXPLAIN SELECT * FROM orders WHERE customer_id = 100;
EXPLAIN ANALYZE SELECT * FROM orders WHERE customer_id = 100;`,
          description: `1) 关注 type（ALL 为全表扫描）、key（是否命中索引）、rows（预估扫描行数）、Extra（Using temporary / Using filesort 表示额外排序或临时表）。
2) EXPLAIN ANALYZE 会给出实际执行时间与真实行数，可对比预估偏差。
3) 常见原因：缺索引、索引列被函数包裹、隐式类型转换、LIKE '%xxx' 前置通配、返回列过多。`,
        },
        {
          title: '密码重置：常规账号改密',
          sql: "ALTER USER 'app_user'@'%' IDENTIFIED BY 'NewPass!2026';",
          description: `MySQL 5.7.6+ 与 8.x 推荐使用 ALTER USER；更早版本使用 SET PASSWORD FOR 'app_user'@'%' = PASSWORD('新密码')。
1) 改密后同步更新应用连接串，并执行 SHOW GRANTS FOR 'app_user'@'%' 复核权限。
2) 8.0 默认 caching_sha2_password，旧客户端可能需要升级驱动或改用 mysql_native_password。`,
        },
        {
          title: '密码重置：忘记 root 密码的恢复流程',
          sql: `-- 1) 停止 MySQL 服务后，以跳过权限表方式启动
mysqld --skip-grant-tables --skip-networking
-- 2) 本地登录后执行
FLUSH PRIVILEGES;
ALTER USER 'root'@'localhost' IDENTIFIED BY 'NewPass!2026';
-- 3) 关闭实例，去掉启动参数后正常启动`,
          description: `1) 在维护窗口停止 MySQL 服务。
2) 使用 --skip-grant-tables --skip-networking 启动，期间禁止远程连接。
3) 本地登录后先 FLUSH PRIVILEGES，再执行 ALTER USER 修改密码。
4) 关闭实例，去掉参数正常启动，并用新密码验证。
注意：该模式下没有鉴权，操作完成后必须立即恢复正常启动。`,
        },
        {
          title: '认证失败（1045）',
          sql: "SELECT User, Host, plugin FROM mysql.user WHERE User = 'app_user';",
          description: `依次核对：
1) 账号 Host 是否匹配来源地址（localhost / 127.0.0.1 / % 含义不同）。
2) 密码是否正确、是否刚修改但应用仍在用旧密码。
3) 认证插件与客户端是否兼容，必要时调整 plugin 后重置密码。`,
        },
        {
          title: '表疑似损坏',
          sql: 'CHECK TABLE orders;\nREPAIR TABLE orders;',
          description: 'CHECK 用于检测，REPAIR 仅适用于 MyISAM 等引擎；InnoDB 建议通过备份恢复，避免直接 REPAIR 造成二次损坏。',
        },
        {
          title: '时区与时间不一致',
          sql: 'SELECT @@global.time_zone, @@session.time_zone, NOW();',
          description: '应用与数据库时区不一致会导致时间字段偏移，建议统一使用 UTC 或固定时区，并在连接串中显式指定时区。',
        },
      ],
    },
  ],
}

const postgresqlDoc: DatabaseHelpDoc = {
  type: 'PostgreSQL',
  intro:
    'PostgreSQL 使用角色（Role）统一管理账号与权限，参数通过 pg_settings 查看，会话与锁排查主要依赖 pg_stat_activity 与 pg_locks。',
  topics: [
    {
      id: 'install',
      title: '安装与配置参数',
      statements: [
        {
          title: '配置文件与认证文件',
          description: `1) postgresql.conf 控制实例参数，默认位于数据目录（PGDATA）。
2) pg_hba.conf 控制客户端来源与认证方式，决定谁能以什么方式连接。
3) 修改 postgresql.conf 后大部分参数可 RELOAD 生效，shared_buffers、max_connections、wal_level 等需要重启。`,
        },
        {
          title: '查看关键参数与生效方式',
          sql: `SELECT name, setting, unit, context, pending_restart FROM pg_settings WHERE name IN ('listen_addresses', 'port', 'max_connections', 'shared_buffers', 'work_mem', 'maintenance_work_mem', 'effective_cache_size', 'wal_level', 'password_encryption', 'log_min_duration_statement');`,
          description: `context 表示参数可修改的级别（internal、postmaster、sighup、user 等）；pending_restart 为 true 说明需要重启实例。`,
        },
        {
          title: 'postgresql.conf 常用配置示例',
          sql: `listen_addresses = '*'
port = 5432
max_connections = 300
shared_buffers = 4GB
effective_cache_size = 12GB
work_mem = 16MB
maintenance_work_mem = 512MB
wal_level = replica
max_wal_size = 4GB
checkpoint_timeout = 15min
log_min_duration_statement = 1000
password_encryption = scram-sha-256
timezone = 'Asia/Shanghai'`,
          description: `1) shared_buffers 建议为物理内存的 25% 左右，effective_cache_size 可按内存的 50%~75% 估算。
2) work_mem 是每个排序/哈希操作的内存，不宜设置过大，避免高并发时内存放大。
3) log_min_duration_statement 单位为毫秒，1000 表示记录超过 1 秒的语句。`,
        },
        {
          title: 'pg_hba.conf 认证配置示例',
          sql: `# TYPE  DATABASE  USER  ADDRESS        METHOD
host    all       all   10.0.0.0/24    scram-sha-256
host    all       all   127.0.0.1/32   scram-sha-256
local   all       all                   peer`,
          description: `1) 规则自上而下匹配，越具体的来源应越靠前。
2) 生产环境避免使用 trust，优先 scram-sha-256。
3) 修改后执行 SELECT pg_reload_conf(); 使其生效。`,
        },
      ],
    },
    BASIC_HELP_TOPICS.PostgreSQL,
    {
      id: 'user',
      title: '用户管理',
      statements: [
        {
          title: '查看所有角色',
          sql: 'SELECT rolname, rolsuper, rolcanlogin, rolvaliduntil FROM pg_roles ORDER BY rolname;',
          description: 'rolcanlogin 为 true 的角色才能作为登录账号使用。',
        },
        {
          title: '创建登录角色',
          sql: "CREATE ROLE app_user LOGIN PASSWORD 'StrongPass!2026';",
          description: 'PostgreSQL 中用户与角色统一为 Role，LOGIN 表示允许连接数据库。',
        },
        {
          title: '修改密码',
          sql: "ALTER ROLE app_user WITH PASSWORD 'NewPass!2026';",
          description: '修改后新连接立即生效，已建立的连接不受影响。',
        },
        {
          title: '禁用登录',
          sql: 'ALTER ROLE app_user NOLOGIN;',
          description: '保留角色及其权限，仅禁止建立新连接。',
        },
        {
          title: '删除角色',
          sql: 'DROP ROLE IF EXISTS app_user;',
          description: '角色仍拥有对象或权限时需先 REASSIGN OWNED / DROP OWNED 处理依赖。',
        },
      ],
    },
    {
      id: 'grant',
      title: '权限授权',
      statements: [
        {
          title: '允许连接数据库',
          sql: 'GRANT CONNECT ON DATABASE shop TO app_user;',
          description: '连接权限按数据库授予，未授权时会在连接阶段被拒绝。',
        },
        {
          title: '授予 schema 使用权限',
          sql: 'GRANT USAGE ON SCHEMA public TO app_user;',
          description: '访问 schema 内对象前必须先具备 USAGE 权限。',
        },
        {
          title: '授予现有表权限',
          sql: 'GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_user;',
          description: '只影响执行时刻已存在的表。',
        },
        {
          title: '授予序列权限',
          sql: 'GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_user;',
          description: '使用 serial / identity 自增列写入时需要序列权限。',
        },
        {
          title: '设置默认权限',
          sql: 'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO ro_user;',
          description: '让后续新建的表自动继承权限，避免每次建表后重新授权。',
        },
        {
          title: '查看表级授权',
          sql: "SELECT grantee, table_name, privilege_type FROM information_schema.table_privileges WHERE table_schema = 'public' ORDER BY grantee, table_name;",
          description: '也可在 psql 客户端使用 \\dp 命令查看。',
        },
      ],
    },
    {
      id: 'config',
      title: '参数配置',
      statements: [
        {
          title: '查看参数详情',
          sql: "SELECT name, setting, unit, context, source, pending_restart FROM pg_settings WHERE name = 'max_connections';",
          description: 'context 说明参数可在会话、用户还是服务级别修改，pending_restart 表示是否需重启。',
        },
        {
          title: '会话级临时调整',
          sql: "SET statement_timeout = '30s';\nSHOW statement_timeout;",
          description: '仅对当前会话生效，适合临时限制慢 SQL 执行时长。',
        },
        {
          title: '全局参数调整',
          sql: 'ALTER SYSTEM SET max_connections = 500;\nSELECT pg_reload_conf();',
          description: 'ALTER SYSTEM 写入 postgresql.auto.conf；需要重启的参数修改后必须重启实例。',
        },
        {
          title: '查看当前连接数',
          sql: 'SELECT count(*) AS connections, (SELECT setting::int FROM pg_settings WHERE name = \'max_connections\') AS max_connections FROM pg_stat_activity;',
          description: '连接数接近上限时，新连接会报 too many clients already。',
        },
      ],
    },
    {
      id: 'performance',
      title: '连接与性能',
      statements: [
        {
          title: '查看活动会话',
          sql: "SELECT pid, usename, state, query_start, wait_event_type, wait_event, query FROM pg_stat_activity WHERE state <> 'idle' ORDER BY query_start;",
          description: '重点关注 state 为 active、idle in transaction 的会话。',
        },
        {
          title: '按用户统计连接数',
          sql: 'SELECT usename, count(*) AS connections FROM pg_stat_activity GROUP BY usename ORDER BY connections DESC;',
          description: '排查连接池配置是否过大或存在连接泄漏。',
        },
        {
          title: '查看阻塞关系',
          sql: 'SELECT blocked.pid AS blocked_pid, blocked.query AS blocked_query, blocking.pid AS blocking_pid, blocking.query AS blocking_query FROM pg_stat_activity blocked JOIN pg_stat_activity blocking ON blocking.pid = ANY(pg_blocking_pids(blocked.pid));',
          description: '确认阻塞源头后，可终止阻塞会话或优化其 SQL。',
        },
        {
          title: '终止会话',
          sql: 'SELECT pg_terminate_backend(12345);',
          description: '12345 为 pg_stat_activity.pid；pg_cancel_backend 仅取消当前查询。',
        },
        {
          title: '查看表大小',
          sql: 'SELECT relname, pg_size_pretty(pg_total_relation_size(relid)) AS total_size FROM pg_catalog.pg_statio_user_tables ORDER BY pg_total_relation_size(relid) DESC LIMIT 20;',
          description: '包含表数据与索引的总占用，用于容量评估。',
        },
      ],
    },
    {
      id: 'troubleshoot',
      title: '问题排查',
      statements: [
        {
          title: '连接数占满：确认上限与当前连接',
          sql: `SHOW max_connections;
SELECT count(*) AS connections FROM pg_stat_activity;
SELECT state, count(*) AS cnt FROM pg_stat_activity GROUP BY state ORDER BY cnt DESC;`,
          description: `1) connections 接近 max_connections 时，新连接会报 too many clients already。
2) 按 state 分组可区分 active、idle、idle in transaction，其中 idle in transaction 危害最大，会持锁并阻止 vacuum。`,
        },
        {
          title: '连接数占满：按账号、应用与来源定位',
          sql: `SELECT usename, application_name, client_addr, state, count(*) AS cnt FROM pg_stat_activity GROUP BY usename, application_name, client_addr, state ORDER BY cnt DESC;`,
          description: `通过账号、应用名与客户端地址组合判断占用来源。
1) 某应用连接数异常偏高，通常是连接池配置过大或应用未正确关闭连接。
2) 来源地址集中时，还需排查重连风暴或代理层连接复用问题。`,
        },
        {
          title: '连接数占满：处理空闲与悬挂事务',
          sql: `SELECT pid, usename, state, now() - state_change AS idle_duration, query FROM pg_stat_activity WHERE state LIKE 'idle%' ORDER BY idle_duration DESC;
SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE state = 'idle' AND state_change < now() - interval '30 minutes';`,
          description: `1) 先确认长时间 idle 的会话确实可以清理，再批量终止。
2) state 为 idle in transaction 的会话必须优先处理，可先 pg_cancel_backend 取消当前语句，再终止会话。
3) 调整连接池空闲回收策略，避免连接长期占用。`,
        },
        {
          title: '连接数占满：参数调整与连接池建议',
          sql: `ALTER SYSTEM SET max_connections = 500;
SELECT pg_reload_conf();
SHOW max_connections;
SELECT name, setting, pending_restart FROM pg_settings WHERE name = 'max_connections';`,
          description: `max_connections 需要重启实例才能完全生效，pending_restart 可确认是否需要重启。
1) 提升上限会消耗更多共享内存，需同步评估内存。
2) 更推荐在应用与数据库之间引入 PgBouncer 等连接池，控制真实连接数。
3) 预留 superuser_reserved_connections，确保故障时管理员仍可登录。`,
        },
        {
          title: '锁表排查：定位阻塞链',
          sql: `SELECT blocked.pid AS blocked_pid, blocked.query AS blocked_query, blocking.pid AS blocking_pid, blocking.query AS blocking_query FROM pg_stat_activity blocked JOIN pg_stat_activity blocking ON blocking.pid = ANY(pg_blocking_pids(blocked.pid));`,
          description: `pg_blocking_pids 直接给出阻塞方列表，是排查锁等待最快的入口。
1) 记录阻塞方 pid 与其 SQL，判断是业务事务还是 DDL。
2) 若阻塞方处于 idle in transaction，说明事务开启后未提交。`,
        },
        {
          title: '锁表排查：未授予锁与长事务',
          sql: `SELECT locktype, relation::regclass AS relation, mode, granted, pid FROM pg_locks WHERE NOT granted ORDER BY pid;
SELECT pid, state, xact_start, now() - xact_start AS xact_age, query FROM pg_stat_activity WHERE xact_start IS NOT NULL ORDER BY xact_start;`,
          description: `1) pg_locks 中 granted = false 的记录就是正在等待的锁请求。
2) 对照 xact_start 找出运行时间最长的事务，长事务是锁等待与表膨胀的共同根因。
3) DDL 通常申请 ACCESS EXCLUSIVE 锁，会与所有读写互斥。`,
        },
        {
          title: '锁表排查：解除阻塞与预防',
          sql: `SELECT pg_terminate_backend(12345);
SET lock_timeout = '5s';`,
          description: `1) 确认阻塞方归属后，使用 pg_terminate_backend 终止会话，pg_cancel_backend 只取消当前语句。
2) 为 DDL 或关键操作设置 lock_timeout，避免长时间排队拖垮连接。
3) 预防：缩短事务、避免事务内等待人工操作、业务低峰执行 DDL。`,
        },
        {
          title: '耗时过长 SQL：定位当前慢语句',
          sql: `SELECT pid, now() - query_start AS duration, state, wait_event_type, wait_event, query FROM pg_stat_activity WHERE state = 'active' AND now() - query_start > interval '5 seconds' ORDER BY duration DESC;`,
          description: `按执行时长倒序查看当前活跃 SQL。
wait_event_type / wait_event 可区分是在等锁、等 IO 还是等客户端，避免把所有慢都归因于 SQL 本身。`,
        },
        {
          title: '耗时过长 SQL：历史统计与 TOP 语句',
          sql: `CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
SELECT query, calls, total_exec_time, mean_exec_time, rows FROM pg_stat_statements ORDER BY total_exec_time DESC LIMIT 20;`,
          description: `pg_stat_statements 需要先在 shared_preload_libraries 中加载并重启实例。
1) 按 total_exec_time 排序找整体耗时最高的语句。
2) 按 mean_exec_time 找单次最慢的语句，结合 rows 判断是否扫描了过多数据。`,
        },
        {
          title: '耗时过长 SQL：分析执行计划',
          sql: `EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM orders WHERE customer_id = 100;
ANALYZE orders;`,
          description: `1) 重点看 Seq Scan（大表全扫描）、Nested Loop（驱动行数过大）、rows 预估与实际行数偏差。
2) 偏差大时执行 ANALYZE 更新统计信息。
3) 常见优化：补充合适索引、避免在索引列上使用函数或隐式转换、减少 SELECT * 返回列。`,
        },
        {
          title: '密码重置：常规账号改密',
          sql: "ALTER ROLE app_user WITH PASSWORD 'NewPass!2026';",
          description: `PostgreSQL 中用户即角色，使用 ALTER ROLE 修改密码。
1) 修改后新连接立即使用新密码，已建立的连接不受影响。
2) 密码存储算法由 password_encryption 控制，默认 scram-sha-256，旧客户端需确认兼容性。`,
        },
        {
          title: '密码重置：忘记 postgres 密码的恢复流程',
          sql: `-- 1) 编辑 pg_hba.conf，将本地连接 method 临时改为 trust
-- 2) 重载配置
SELECT pg_reload_conf();
-- 3) 本地登录后修改密码
ALTER ROLE postgres WITH PASSWORD 'NewPass!2026';
-- 4) 将 pg_hba.conf 恢复为 scram-sha-256 后再次重载
SELECT pg_reload_conf();`,
          description: `1) 在维护窗口修改 pg_hba.conf，仅对本地连接临时放开为 trust。
2) 执行 pg_reload_conf() 使配置生效，然后本地登录修改密码。
3) 立即把 pg_hba.conf 恢复为 scram-sha-256，并再次 pg_reload_conf()。
4) trust 期间任何本地用户都可登录，务必限制访问并尽快恢复。`,
        },
        {
          title: '认证失败',
          sql: "SELECT rolname, rolcanlogin, rolvaliduntil FROM pg_roles WHERE rolname = 'app_user';",
          description: `1) 检查 pg_hba.conf 中来源地址、数据库与认证方式是否匹配。
2) 确认角色 rolcanlogin 为 true、密码未过期。
3) 修改 pg_hba.conf 后执行 SELECT pg_reload_conf(); 重新加载。`,
        },
        {
          title: '表膨胀与 autovacuum 滞后',
          sql: "SELECT relname, n_live_tup, n_dead_tup, last_autovacuum FROM pg_stat_user_tables ORDER BY n_dead_tup DESC;",
          description: '死元组过多会影响查询性能并占用磁盘，必要时手动执行 VACUUM (ANALYZE) 表名，并检查 autovacuum 参数是否过于保守。',
        },
      ],
    },
  ],
}

const sqlServerDoc: DatabaseHelpDoc = {
  type: 'SQL Server',
  intro:
    'SQL Server 区分服务器级登录名（Login）与数据库级用户（User），参数通过 sp_configure 调整，性能排查主要使用 sys.dm_exec_requests 等动态管理视图。',
  topics: [
    {
      id: 'install',
      title: '安装与配置参数',
      statements: [
        {
          title: '安装时需要确认的选项',
          description: `1) 实例类型：默认实例（端口 1433）或命名实例（需 SQL Server Browser 解析）。
2) 身份验证模式：仅 Windows 身份验证，或混合模式（需同时配置 sa 密码）。
3) 排序规则：安装后修改代价很高，需要重建库，务必按业务要求选择。
4) 服务账号、数据与日志目录、备份目录、tempdb 文件数量与大小。
5) 安装完成后在 SQL Server 配置管理器中确认 TCP/IP 协议与端口已启用。`,
        },
        {
          title: '查看关键配置参数',
          sql: `SELECT name, value, value_in_use, is_dynamic, description FROM sys.configurations WHERE name IN ('max server memory (MB)', 'min server memory (MB)', 'max degree of parallelism', 'cost threshold for parallelism', 'max worker threads', 'remote admin connections') ORDER BY name;`,
          description: `value_in_use 为当前运行值，is_dynamic 为 1 表示修改后无需重启即可生效。`,
        },
        {
          title: '推荐参数配置',
          sql: `EXEC sp_configure 'show advanced options', 1;
RECONFIGURE;
EXEC sp_configure 'max server memory (MB)', 12288;
RECONFIGURE;
EXEC sp_configure 'min server memory (MB)', 4096;
RECONFIGURE;
EXEC sp_configure 'max degree of parallelism', 4;
RECONFIGURE;
EXEC sp_configure 'cost threshold for parallelism', 50;
RECONFIGURE;`,
          description: `1) max server memory 需为操作系统预留 4~8 GB，避免挤占系统内存。
2) MAXDOP 建议按 NUMA 节点与 CPU 核数设置，OLTP 场景常设为 2~8。
3) cost threshold for parallelism 默认 5 偏低，建议提高到 25~50，减少小查询并行带来的开销。`,
        },
        {
          title: 'tempdb 与数据文件检查',
          sql: `SELECT name, physical_name, size * 8 / 1024 AS size_mb, growth, is_percent_growth FROM tempdb.sys.database_files;
SELECT @@SERVERNAME AS server_name, @@VERSION AS version, SERVERPROPERTY('InstanceName') AS instance_name;`,
          description: `1) tempdb 建议按 CPU 核数创建多个等大小数据文件（通常 4~8 个），并关闭百分比增长。
2) 确认实例名、版本与补丁级别，便于排查兼容性问题。`,
        },
      ],
    },
    BASIC_HELP_TOPICS['SQL Server'],
    {
      id: 'user',
      title: '用户管理',
      statements: [
        {
          title: '查看服务器登录名',
          sql: "SELECT name, type_desc, is_disabled, create_date FROM sys.server_principals WHERE type IN ('S', 'U', 'G') ORDER BY name;",
          description: 'S 为 SQL 登录名，U 为 Windows 用户，G 为 Windows 组。',
        },
        {
          title: '创建登录名',
          sql: "CREATE LOGIN app_user WITH PASSWORD = 'StrongPass!2026';",
          description: '登录名属于服务器级对象，创建后还需在目标数据库中创建对应用户。',
        },
        {
          title: '创建数据库用户',
          sql: 'USE shop;\nCREATE USER app_user FOR LOGIN app_user;',
          description: '数据库用户是登录名在具体数据库内的映射。',
        },
        {
          title: '禁用 / 启用登录名',
          sql: 'ALTER LOGIN app_user DISABLE;\nALTER LOGIN app_user ENABLE;',
          description: '禁用后立即无法登录，已建立的会话不受影响。',
        },
        {
          title: '删除用户与登录名',
          sql: 'USE shop;\nDROP USER app_user;\nDROP LOGIN app_user;',
          description: '先删除数据库用户，再删除服务器登录名，顺序不能颠倒。',
        },
      ],
    },
    {
      id: 'grant',
      title: '权限授权',
      statements: [
        {
          title: '加入内置数据库角色',
          sql: 'USE shop;\nALTER ROLE db_datareader ADD MEMBER app_user;\nALTER ROLE db_datawriter ADD MEMBER app_user;',
          description: 'db_datareader 可读全部表，db_datawriter 可写全部表。',
        },
        {
          title: '授予单表权限',
          sql: 'USE shop;\nGRANT SELECT, INSERT, UPDATE, DELETE ON dbo.orders TO app_user;',
          description: '生产环境建议按表授权，避免直接使用 db_owner。',
        },
        {
          title: '回收权限',
          sql: 'USE shop;\nREVOKE DELETE ON dbo.orders FROM app_user;',
          description: '回收后可用 sys.database_permissions 再次核对。',
        },
        {
          title: '查看数据库用户权限',
          sql: "USE shop;\nSELECT USER_NAME(grantee_principal_id) AS grantee, permission_name, state_desc, OBJECT_NAME(major_id) AS object_name FROM sys.database_permissions WHERE grantee_principal_id = USER_ID('app_user');",
          description: '同时可查询 sys.database_role_members 查看角色成员关系。',
        },
      ],
    },
    {
      id: 'config',
      title: '参数配置',
      statements: [
        {
          title: '查看全部参数',
          sql: 'SELECT name, value, value_in_use, is_dynamic, description FROM sys.configurations ORDER BY name;',
          description: 'value 为配置值，value_in_use 为当前运行值。',
        },
        {
          title: '开启高级选项',
          sql: "EXEC sp_configure 'show advanced options', 1;\nRECONFIGURE;",
          description: '部分参数需要先开启 show advanced options 才能修改。',
        },
        {
          title: '限制最大服务器内存',
          sql: "EXEC sp_configure 'max server memory (MB)', 8192;\nRECONFIGURE;",
          description: '为操作系统预留足够内存，避免 SQL Server 占用过高。',
        },
        {
          title: '设置最大并行度',
          sql: "EXEC sp_configure 'max degree of parallelism', 4;\nRECONFIGURE;",
          description: '并行度过高可能引发 CPU 争用，需结合负载压测确定。',
        },
      ],
    },
    {
      id: 'performance',
      title: '连接与性能',
      statements: [
        {
          title: '查看活动请求',
          sql: "SELECT r.session_id, r.status, r.blocking_session_id, r.wait_type, r.wait_time, r.cpu_time, r.total_elapsed_time, t.text AS sql_text FROM sys.dm_exec_requests r CROSS APPLY sys.dm_exec_sql_text(r.sql_handle) t WHERE r.status <> 'background';",
          description: 'blocking_session_id 非 0 表示被该会话阻塞。',
        },
        {
          title: '统计各数据库连接数',
          sql: 'SELECT DB_NAME(database_id) AS database_name, COUNT(*) AS connections FROM sys.dm_exec_sessions WHERE is_user_process = 1 GROUP BY database_id ORDER BY connections DESC;',
          description: '用于识别连接来源集中的数据库或应用。',
        },
        {
          title: '查看当前锁信息',
          sql: "SELECT request_session_id, resource_type, resource_database_id, resource_description, request_mode, request_status FROM sys.dm_tran_locks WHERE request_status = 'WAIT';",
          description: '只筛选等待中的锁请求，便于快速定位阻塞。',
        },
        {
          title: '查看表空间占用',
          sql: "SELECT OBJECT_NAME(p.object_id) AS table_name, SUM(p.rows) AS row_count, SUM(a.total_pages) * 8 / 1024 AS total_mb FROM sys.partitions p JOIN sys.allocation_units a ON p.partition_id = a.container_id WHERE p.index_id IN (0, 1) GROUP BY p.object_id ORDER BY total_mb DESC;",
          description: '按数据页估算各表占用空间。',
        },
        {
          title: '终止会话',
          sql: 'KILL 123;',
          description: '123 为 session_id；执行前请确认会话归属，避免误杀关键业务。',
        },
      ],
    },
    {
      id: 'troubleshoot',
      title: '问题排查',
      statements: [
        {
          title: '连接数占满：确认当前连接与并发能力',
          sql: `SELECT COUNT(*) AS connections FROM sys.dm_exec_sessions WHERE is_user_process = 1;
SELECT name, value_in_use FROM sys.configurations WHERE name = 'max worker threads';
SELECT COUNT(*) AS workers FROM sys.dm_os_workers;`,
          description: `SQL Server 不像 MySQL 有 max_connections 参数，连接数主要受许可、内存与 worker 线程限制。
1) is_user_process = 1 可排除系统会话，只统计业务连接。
2) worker 接近 max worker threads 时，新请求会等待线程，表现为连接可用但响应变慢。`,
        },
        {
          title: '连接数占满：按应用、主机与登录名定位',
          sql: `SELECT DB_NAME(database_id) AS db, program_name, host_name, login_name, status, COUNT(*) AS cnt FROM sys.dm_exec_sessions WHERE is_user_process = 1 GROUP BY database_id, program_name, host_name, login_name, status ORDER BY cnt DESC;`,
          description: `通过 program_name（应用名）、host_name（客户端主机）与 login_name 组合判断占用来源。
某应用连接数异常偏高时，优先检查连接池最大连接数、连接是否及时关闭以及是否存在重连风暴。`,
        },
        {
          title: '连接数占满：处理空闲会话',
          sql: `SELECT session_id, login_name, host_name, program_name, status, last_request_end_time FROM sys.dm_exec_sessions WHERE is_user_process = 1 AND status = 'sleeping';
KILL 123;`,
          description: `sleeping 会话表示连接仍存在但当前没有请求。
1) 先确认会话归属与空闲时长，再决定是否 KILL。
2) 根因通常是连接池空闲回收策略不合理或应用未关闭连接。
3) 同时检查应用侧连接池配置与数据库最大内存是否不足。`,
        },
        {
          title: '锁表排查：查看阻塞链',
          sql: `EXEC sp_who2;
SELECT session_id, blocking_session_id, wait_type, wait_time, wait_resource, command, DB_NAME(database_id) AS db FROM sys.dm_exec_requests WHERE blocking_session_id <> 0;`,
          description: `1) sp_who2 的 BlkBy 列直接给出阻塞方 session_id。
2) dm_exec_requests 可看到等待类型、等待资源与当前命令，是定位阻塞的关键视图。
3) 沿 blocking_session_id 逐层向上找到源头会话。`,
        },
        {
          title: '锁表排查：定位锁资源',
          sql: `SELECT request_session_id, resource_type, resource_database_id, OBJECT_NAME(resource_associated_entity_id) AS object_name, request_mode, request_status FROM sys.dm_tran_locks WHERE request_status = 'WAIT';`,
          description: `只筛选 WAIT 状态的锁请求，快速看出被阻塞的对象与锁模式。
常见原因：长事务未提交、缺少索引导致扫描并锁定大量行、事务内等待人工操作。`,
        },
        {
          title: '锁表排查：解除阻塞与预防',
          sql: `KILL 123;
SET LOCK_TIMEOUT 5000;`,
          description: `1) 确认阻塞源会话后使用 KILL 终止，或推动业务提交/回滚事务。
2) SET LOCK_TIMEOUT 可避免语句无限期等待锁。
3) 预防：缩短事务、为查询条件补充索引、大表变更放到低峰执行。`,
        },
        {
          title: '耗时过长 SQL：查看当前慢请求',
          sql: `SELECT r.session_id, r.total_elapsed_time, r.cpu_time, r.wait_type, r.blocking_session_id, SUBSTRING(t.text, 1, 300) AS sql_text FROM sys.dm_exec_requests r CROSS APPLY sys.dm_exec_sql_text(r.sql_handle) t WHERE r.status <> 'background' ORDER BY r.total_elapsed_time DESC;`,
          description: `按 total_elapsed_time 倒序查看当前执行最久的请求。
wait_type 可区分是在等锁、等 IO、等内存还是 CPU 压力，blocking_session_id 非 0 时先解决阻塞。`,
        },
        {
          title: '耗时过长 SQL：历史 TOP 语句',
          sql: `SELECT TOP 20 qs.total_elapsed_time / qs.execution_count AS avg_elapsed, qs.execution_count, qs.total_worker_time, SUBSTRING(t.text, 1, 300) AS sql_text FROM sys.dm_exec_query_stats qs CROSS APPLY sys.dm_exec_sql_text(qs.sql_handle) t ORDER BY avg_elapsed DESC;`,
          description: `按平均耗时排序找出最慢的语句；结合 execution_count 判断是高频还是低频慢查询，优先优化影响面大的语句。`,
        },
        {
          title: '耗时过长 SQL：执行计划与统计信息',
          sql: `SET STATISTICS IO ON;
SET STATISTICS TIME ON;
UPDATE STATISTICS dbo.orders;`,
          description: `1) 在 SSMS 中开启实际执行计划，关注表扫描、Key Lookup、排序与并行算子。
2) 隐式类型转换、参数嗅探、统计信息过期都会导致执行计划变差。
3) 统计信息过期时执行 UPDATE STATISTICS；索引缺失时评估新增索引。`,
        },
        {
          title: '密码重置：常规登录名改密',
          sql: "ALTER LOGIN app_user WITH PASSWORD = 'NewPass!2026';",
          description: `1) 执行后同步更新应用连接串。
2) 检查登录名是否被禁用、是否设置了密码过期策略（CHECK_POLICY / CHECK_EXPIRATION）。
3) 如使用 Windows 身份验证，则不涉及 SQL 密码。`,
        },
        {
          title: '密码重置：忘记 sa 密码的恢复流程',
          sql: `-- 1) 停止 SQL Server 服务
-- 2) 以单用户模式启动：sqlservr.exe -m
-- 3) 本地管理员连接后执行
ALTER LOGIN sa WITH PASSWORD = 'NewPass!2026';
ALTER LOGIN sa ENABLE;
-- 4) 正常重启服务`,
          description: `1) 仅在维护窗口操作，单用户模式下只有第一个连接可用。
2) 使用本机管理员身份连接后修改 sa 密码并启用账号。
3) 正常重启服务，确认服务器属性中已启用混合身份验证。
4) 单用户模式期间业务不可用，完成后立即恢复正常启动。`,
        },
        {
          title: '登录失败（18456）',
          sql: "SELECT name, is_disabled, is_policy_checked, is_expiration_checked FROM sys.sql_logins WHERE name = 'app_user';",
          description: `1) 检查登录名是否被禁用、密码是否过期。
2) 确认登录名的默认数据库是否存在。
3) 混合认证模式未开启时，SQL 登录名无法登录。`,
        },
        {
          title: '死锁排查',
          sql: 'DBCC TRACEON (1222, -1);',
          description: '开启死锁详细日志后可在错误日志中查看死锁参与方与资源，定位后使用 DBCC TRACEOFF (1222, -1) 关闭。',
        },
      ],
    },
  ],
}

const sqliteDoc: DatabaseHelpDoc = {
  type: 'SQLite',
  intro:
    'SQLite 是嵌入式文件数据库，没有数据库账号与授权概念，访问控制依赖操作系统文件权限；配置与检查主要通过 PRAGMA 语句完成。',
  topics: [
    {
      id: 'install',
      title: '安装与配置参数',
      statements: [
        {
          title: '嵌入式使用方式',
          description: `1) SQLite 无需安装数据库服务，应用通过驱动直接打开数据库文件。
2) 主要配置项不是服务参数，而是 PRAGMA 与连接参数。
3) 访问安全依赖操作系统文件权限：请限制数据库文件及其所在目录的读写权限。
4) 备份时建议停写或使用在线备份 API，避免直接复制正在写入的文件。`,
        },
        {
          title: '查看版本与编译选项',
          sql: `SELECT sqlite_version() AS version;
PRAGMA compile_options;`,
          description: `compile_options 可确认是否启用 FTS5、JSON1、ICU 等能力，排查语法或函数不支持时优先查看。`,
        },
        {
          title: '常用 PRAGMA 推荐配置',
          sql: `PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA busy_timeout = 5000;
PRAGMA foreign_keys = ON;
PRAGMA cache_size = -64000;
PRAGMA temp_store = MEMORY;
PRAGMA mmap_size = 268435456;`,
          description: `1) WAL 改善读写并发，synchronous=NORMAL 在 WAL 下兼顾性能与安全。
2) busy_timeout 避免并发写入时立即报 database is locked。
3) foreign_keys 默认关闭，需要每个连接显式开启。
4) cache_size 负值单位为 KB，mmap_size 单位为字节。`,
        },
        {
          title: '建库前的关键配置',
          sql: `PRAGMA page_size;
PRAGMA auto_vacuum;
PRAGMA journal_mode;`,
          description: `1) page_size 只能在空库或执行 VACUUM 前修改，默认 4096，通常无需调整。
2) auto_vacuum 需要在建库时设置，或通过 VACUUM 重建生效；写入频繁且删除较多的库可评估 INCREMENTAL。
3) 除 journal_mode、page_size、auto_vacuum 等数据库级设置外，大部分 PRAGMA 仅对当前连接生效，应用每次建立连接后都需要重新设置。`,
        },
      ],
    },
    BASIC_HELP_TOPICS.SQLite,
    {
      id: 'user',
      title: '用户管理',
      statements: [
        {
          title: '不支持数据库用户',
          description:
            'SQLite 没有登录账号与用户表，连接权限由数据库文件的文件系统权限决定。请通过操作系统的用户/用户组与文件 ACL 控制访问。',
        },
      ],
    },
    {
      id: 'grant',
      title: '权限授权',
      statements: [
        {
          title: '不支持 GRANT / REVOKE',
          description:
            'SQLite 不提供库级、表级授权语句。如需隔离读写权限，可将数据库文件放在受限目录，或通过应用层控制访问。',
        },
      ],
    },
    {
      id: 'config',
      title: '参数配置',
      statements: [
        {
          title: '查看日志模式并切换 WAL',
          sql: 'PRAGMA journal_mode;\nPRAGMA journal_mode = WAL;',
          description: 'WAL 模式可显著改善读写并发，读操作不再阻塞写操作。',
        },
        {
          title: '设置同步级别',
          sql: 'PRAGMA synchronous;\nPRAGMA synchronous = NORMAL;',
          description: 'NORMAL 在 WAL 模式下兼顾性能与安全，要求极致安全时使用 FULL。',
        },
        {
          title: '设置忙等待超时',
          sql: 'PRAGMA busy_timeout = 5000;',
          description: '数据库被占用时最多等待 5000 毫秒，避免立即返回 database is locked。',
        },
        {
          title: '调整缓存大小',
          sql: 'PRAGMA cache_size = -64000;',
          description: '负值表示以 KB 为单位，-64000 约等于 64 MB 缓存。',
        },
        {
          title: '开启外键约束',
          sql: 'PRAGMA foreign_keys = ON;',
          description: 'SQLite 默认不启用外键约束，每个连接都需要单独开启。',
        },
      ],
    },
    {
      id: 'performance',
      title: '连接与性能',
      statements: [
        {
          title: '数据库完整性检查',
          sql: 'PRAGMA integrity_check;',
          description: '输出 ok 表示文件结构完整，出现错误时应从备份恢复。',
        },
        {
          title: '快速检查',
          sql: 'PRAGMA quick_check;',
          description: '比 integrity_check 更快，适合定期巡检。',
        },
        {
          title: '查看表结构与索引',
          sql: "PRAGMA table_info('orders');\nPRAGMA index_list('orders');",
          description: '确认列定义、主键与索引是否与预期一致。',
        },
        {
          title: '查看查询执行计划',
          sql: 'EXPLAIN QUERY PLAN SELECT * FROM orders WHERE customer_id = 100;',
          description: '重点关注是否走索引（SEARCH）还是全表扫描（SCAN）。',
        },
        {
          title: '查看数据库文件大小',
          sql: 'SELECT page_count * page_size AS size_bytes FROM pragma_page_count(), pragma_page_size();',
          description: '用于容量评估与 VACUUM 前后对比。',
        },
        {
          title: '回收空间',
          sql: 'VACUUM;',
          description: '重建数据库文件并回收空闲页，执行期间需要独占访问。',
        },
      ],
    },
    {
      id: 'troubleshoot',
      title: '问题排查',
      statements: [
        {
          title: '并发写入受限：确认日志模式与等待策略',
          sql: `PRAGMA journal_mode;
PRAGMA busy_timeout;
PRAGMA locking_mode;`,
          description: `SQLite 没有连接数上限，但同一时刻只允许一个写事务。
1) 多个进程或线程同时写入时会报 database is locked。
2) 建议启用 WAL 并设置 busy_timeout，让写操作在锁释放前等待而不是立即失败。`,
        },
        {
          title: '锁表排查：database is locked',
          sql: `PRAGMA busy_timeout = 5000;
PRAGMA journal_mode = WAL;
PRAGMA wal_checkpoint(TRUNCATE);`,
          description: `1) 写事务持有 RESERVED/EXCLUSIVE 锁，事务越长，其他写入等待越久。
2) 检查应用是否存在长时间未提交事务，或在事务中执行网络请求、文件操作等耗时逻辑。
3) WAL 模式下读不阻塞写，但 checkpoint 仍可能与写入竞争，避免频繁触发全量 checkpoint。
4) 多进程访问同一文件时，尽量减少写并发，必要时改为单写进程。`,
        },
        {
          title: '耗时过长 SQL：分析执行计划',
          sql: `EXPLAIN QUERY PLAN SELECT * FROM orders WHERE customer_id = 100;
PRAGMA index_list('orders');
PRAGMA index_info('idx_orders_customer');
ANALYZE;`,
          description: `1) EXPLAIN QUERY PLAN 中 SCAN 表示全表扫描，SEARCH 表示走索引。
2) 常见慢因：缺少索引、LIKE '%xxx' 前置通配、对索引列使用函数、返回大量列。
3) ANALYZE 更新统计信息；数据变化较大后建议定期执行。`,
        },
        {
          title: '访问控制与密码说明',
          description: `标准 SQLite 没有账号与密码概念，无法通过 SQL 重置密码。
1) 访问控制依赖操作系统文件权限，请限制数据库文件及所在目录的读写权限。
2) 如使用 SQLCipher 等加密扩展，密码由加密扩展的 PRAGMA key 设置，需参照对应扩展文档处理。
3) 应用侧应避免在日志或配置中明文保存连接口令。`,
        },
        {
          title: 'no such table / 打开的是空库',
          sql: 'SELECT name, type FROM sqlite_master WHERE type IN (\'table\', \'index\') ORDER BY name;',
          description: `先确认当前连接指向的数据库文件路径是否正确，相对路径会随工作目录变化；确认无误后检查表是否在 main 或其他 attached 数据库中。`,
        },
        {
          title: '文件损坏',
          sql: 'PRAGMA integrity_check;',
          description: `确认损坏后使用 sqlite3 命令行 .recover 导出数据，再重建数据库文件；恢复前请保留原始文件副本。`,
        },
        {
          title: '写入失败或磁盘空间不足',
          sql: 'PRAGMA max_page_count;\nPRAGMA freelist_count;',
          description: '检查页面上限与空闲页数量，确认磁盘剩余空间是否充足；大量删除后可执行 VACUUM 回收空间。',
        },
      ],
    },
  ],
}

const tdsqlDoc: DatabaseHelpDoc = {
  type: 'TDSQL',
  intro:
    'TDSQL MySQL 版兼容 MySQL 协议与语法，账号、授权、参数语句与 MySQL 基本一致；分布式场景还需关注分片键设计、跨分片查询与实例监控。',
  topics: [
    {
      id: 'install',
      title: '安装与配置参数',
      statements: [
        {
          title: '部署结构与参数管理方式',
          description: `1) TDSQL 由接入层（proxy）与后端分片节点（SET）组成，应用连接的是 proxy 地址。
2) 实例参数统一由管控台管理，部分参数修改后会下发到各分片，建议以管控台展示为准。
3) 部署时需确认分片数量、副本数、字符集、连接上限与慢查询策略。`,
        },
        {
          title: '查看关键参数',
          sql: `SHOW VARIABLES LIKE 'max_connections';
SHOW VARIABLES LIKE 'character_set_server';
SHOW VARIABLES LIKE 'innodb_buffer_pool_size';
SHOW VARIABLES LIKE 'slow_query_log%';
SHOW VARIABLES LIKE 'long_query_time';`,
          description: `1) max_connections 需同时关注 proxy 接入上限与后端 SET 节点上限。
2) 字符集建议统一为 utf8mb4，避免跨分片数据写入异常。`,
        },
        {
          title: '常用参数配置示例',
          sql: `[mysqld]
character-set-server = utf8mb4
collation-server = utf8mb4_general_ci
max_connections = 2000
slow_query_log = ON
long_query_time = 1`,
          description: `1) 以上为 MySQL 兼容参数示例，实际生效方式以管控台参数配置为准。
2) 连接上限需要同时评估 proxy 与后端节点，单方面调大可能把压力转移到分片。
3) 慢查询阈值建议先设为 1 秒，结合管控台慢查询分析定位跨分片慢 SQL。`,
        },
        {
          title: '安装后连接与分片检查',
          sql: `SELECT @@version_comment AS edition, @@version AS version, @@hostname AS node;
SHOW CREATE TABLE orders;`,
          description: `1) 确认实例版本与当前连接节点。
2) SHOW CREATE TABLE 可查看分片键定义（shardkey），是判断查询是否命中分片的基础。
3) 分片分布与副本状态建议在本工具的 TDSQL 实例监控面板或管控台查看。`,
        },
      ],
    },
    BASIC_HELP_TOPICS.TDSQL,
    {
      id: 'user',
      title: '用户管理',
      statements: [
        {
          title: '查看用户',
          sql: 'SELECT User, Host FROM mysql.user ORDER BY User, Host;',
          description: 'TDSQL 兼容 MySQL 账号模型，账号同样由用户名与主机共同确定。',
        },
        {
          title: '创建用户',
          sql: "CREATE USER 'app_user'@'%' IDENTIFIED BY 'StrongPass!2026';",
          description: '生产环境建议通过 TDSQL 管控台或在 proxy 允许的网段内限定 Host。',
        },
        {
          title: '修改密码',
          sql: "ALTER USER 'app_user'@'%' IDENTIFIED BY 'NewPass!2026';",
          description: '修改后请同步更新应用侧连接配置，避免重连持续失败。',
        },
        {
          title: '删除用户',
          sql: "DROP USER IF EXISTS 'app_user'@'%';",
          description: '删除前确认该账号没有被定时任务或数据同步任务使用。',
        },
      ],
    },
    {
      id: 'grant',
      title: '权限授权',
      statements: [
        {
          title: '查看权限',
          sql: "SHOW GRANTS FOR 'app_user'@'%';",
          description: '确认账号在分片库上的实际授权范围。',
        },
        {
          title: '授予库级权限',
          sql: "GRANT SELECT, INSERT, UPDATE, DELETE ON `shop`.* TO 'app_user'@'%';",
          description: 'GRANT 会由 proxy 分发到相关分片，授予后建议在业务库中验证。',
        },
        {
          title: '授予只读权限',
          sql: "GRANT SELECT ON `shop`.* TO 'ro_user'@'%';",
          description: '报表类查询优先使用只读账号，并可路由到只读实例。',
        },
        {
          title: '回收权限',
          sql: "REVOKE DELETE ON `shop`.* FROM 'app_user'@'%';",
          description: '回收后使用 SHOW GRANTS 复核，确认各分片权限一致。',
        },
      ],
    },
    {
      id: 'config',
      title: '参数配置',
      statements: [
        {
          title: '查看参数',
          sql: "SHOW VARIABLES LIKE 'max_connections';",
          description: 'TDSQL 参数受管控台统一管理，部分参数修改需要通过实例参数配置下发。',
        },
        {
          title: '查看分片相关参数',
          sql: "SHOW VARIABLES LIKE '%proxy%';",
          description: '不同版本参数命名可能不同，建议以管控台展示的实例参数为准。',
        },
        {
          title: '会话级临时调整',
          sql: 'SET SESSION long_query_time = 1;',
          description: '仅影响当前会话，适合排查期间临时开启慢日志阈值。',
        },
        {
          title: '查看连接与线程状态',
          sql: "SHOW STATUS LIKE 'Threads_%';",
          description: '需分别关注 proxy 接入层与 SET 节点的连接水位。',
        },
      ],
    },
    {
      id: 'performance',
      title: '连接与性能',
      statements: [
        {
          title: '查看会话列表',
          sql: 'SHOW FULL PROCESSLIST;',
          description: '定位执行时间长的 SQL；也可使用本工具的 TDSQL 实例监控面板查看会话与分片分布。',
        },
        {
          title: '查看表的分片定义',
          sql: 'SHOW CREATE TABLE orders;',
          description: '建表语句中包含分片键（shardkey）定义，是分析跨分片查询的基础。',
        },
        {
          title: '查看长事务与锁等待',
          sql: 'SELECT trx_id, trx_state, trx_started, trx_mysql_thread_id, trx_query FROM information_schema.INNODB_TRX ORDER BY trx_started;',
          description: '分布式事务长时间未提交会同时占用多个分片资源。',
        },
        {
          title: '查看表大小',
          sql: "SELECT TABLE_NAME, ROUND(DATA_LENGTH/1024/1024, 2) AS data_mb FROM information_schema.TABLES WHERE TABLE_SCHEMA = 'shop' ORDER BY DATA_LENGTH DESC;",
          description: '分片表的数据量需结合分片分布判断是否存在热点分片。',
        },
        {
          title: '终止会话',
          sql: 'KILL 12345;',
          description: '12345 为 PROCESSLIST 中的 Id，执行前确认会话归属。',
        },
      ],
    },
    {
      id: 'troubleshoot',
      title: '问题排查',
      statements: [
        {
          title: '连接数占满：确认 proxy 与节点连接水位',
          sql: `SHOW VARIABLES LIKE 'max_connections';
SHOW STATUS LIKE 'Threads_connected';
SHOW STATUS LIKE 'Max_used_connections';`,
          description: `1) TDSQL 需要分别关注接入层 proxy 与后端 SET 节点的连接上限。
2) 控制台或本工具实例监控中的连接数曲线可判断是接入层先满还是后端节点先满。
3) Max_used_connections 可查看历史峰值，辅助判断是否需要扩容。`,
        },
        {
          title: '连接数占满：按账号与来源定位',
          sql: `SELECT USER, HOST, COUNT(*) AS cnt FROM information_schema.PROCESSLIST GROUP BY USER, HOST ORDER BY cnt DESC;
SELECT COMMAND, COUNT(*) AS cnt FROM information_schema.PROCESSLIST GROUP BY COMMAND;`,
          description: `通过账号、来源地址与 COMMAND 分布判断占用来源。
Sleep 占比高多为连接池过大或空闲连接未回收；Query 占比高说明并发执行压力较大。`,
        },
        {
          title: '连接数占满：清理空闲会话与根因处理',
          sql: `SHOW FULL PROCESSLIST;
KILL 12345;`,
          description: `1) 确认长时间 Sleep 会话归属后再 KILL，避免误杀关键任务。
2) 检查应用连接池最大连接数、空闲回收时间与重连策略。
3) 慢 SQL 长时间占用连接也会推高连接数，需结合慢查询分析一起处理。`,
        },
        {
          title: '锁表排查：定位分布式锁等待',
          sql: `SELECT * FROM performance_schema.data_lock_waits;
SELECT waiting_pid, waiting_query, blocking_pid, blocking_query FROM sys.innodb_lock_waits;`,
          description: `1) 分布式事务可能同时持有多个分片的锁，阻塞影响面比单机更大。
2) 先通过 data_lock_waits 找到阻塞关系，再结合 innodb_lock_waits 查看双方 SQL。
3) 重点关注跨分片大事务与热点分片上的长事务。`,
        },
        {
          title: '锁表排查：长事务与解除阻塞',
          sql: `SELECT trx_id, trx_state, trx_started, TIMESTAMPDIFF(SECOND, trx_started, NOW()) AS seconds, trx_mysql_thread_id, trx_query FROM information_schema.INNODB_TRX ORDER BY trx_started;
KILL 12345;`,
          description: `1) 运行时间很长的分布式事务会长时间持锁，确认归属后终止会话或推动业务回滚。
2) 预防：缩短事务、减少跨分片事务、避免事务内等待外部接口。
3) 分片键设计不合理会造成热点分片，锁竞争也会更明显。`,
        },
        {
          title: '耗时过长 SQL：定位当前慢查询',
          sql: `SHOW FULL PROCESSLIST;
SHOW VARIABLES LIKE 'slow_query_log%';
SET GLOBAL long_query_time = 1;`,
          description: `1) SHOW FULL PROCESSLIST 查看当前执行时间较长的 SQL。
2) 开启慢查询日志保留历史，阈值建议先设为 1 秒。
3) 结合管控台慢查询分析，重点关注跨分片聚合与广播查询。`,
        },
        {
          title: '耗时过长 SQL：执行计划与分片键',
          sql: `EXPLAIN SELECT * FROM orders WHERE customer_id = 100;
SHOW CREATE TABLE orders;`,
          description: `1) 查询条件包含分片键时，proxy 可路由到单个分片；未命中分片键会下发到所有分片并聚合，耗时明显放大。
2) EXPLAIN 查看索引命中与扫描行数，SHOW CREATE TABLE 确认分片键定义。
3) 优化方向：按分片键查询、避免跨分片 JOIN、减少全分片聚合、必要时增加冗余表。`,
        },
        {
          title: '密码重置：账号改密流程',
          sql: "ALTER USER 'app_user'@'%' IDENTIFIED BY 'NewPass!2026';",
          description: `1) TDSQL MySQL 版兼容 MySQL 的 ALTER USER 语法。
2) 部分部署的 proxy 账号与后端实例账号由管控台统一管理，改密优先通过管控台执行并同步各分片。
3) 改密后更新应用连接串，并执行 SHOW GRANTS 复核权限。
4) 若应用通过 proxy 连接，还需确认 proxy 侧账号配置已同步。`,
        },
        {
          title: '跨分片查询性能差',
          description:
            '优先检查查询条件是否包含分片键；未命中分片键的查询会被下发到所有分片并聚合，容易放大延迟。可使用 SHOW CREATE TABLE 确认分片键，并评估 SQL 改写或增加冗余表。',
        },
        {
          title: '热点分片',
          sql: 'SELECT TABLE_NAME, TABLE_ROWS, DATA_LENGTH FROM information_schema.TABLES WHERE TABLE_SCHEMA = \'shop\' ORDER BY DATA_LENGTH DESC;',
          description:
            '分片键分布不均会导致单个分片压力过高，可通过本工具实例监控中的分片分布面板确认后调整分片策略。',
        },
        {
          title: 'DDL 执行缓慢或阻塞',
          description:
            '分布式 DDL 需要下发到所有分片，执行时间取决于最慢分片。建议在业务低峰执行，并通过管控台或本工具监控面板查看 DDL 任务进度。',
        },
      ],
    },
  ],
}

export const DATABASE_HELP_DOCS: Record<DatabaseType, DatabaseHelpDoc> = {
  MySQL: mysqlDoc,
  PostgreSQL: postgresqlDoc,
  'SQL Server': sqlServerDoc,
  SQLite: sqliteDoc,
  TDSQL: tdsqlDoc,
}
