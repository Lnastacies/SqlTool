/**
 * SQL 补全静态词库。
 *
 * 说明：
 * - 关键字、常用函数、语句片段集中维护，避免散落在补全逻辑中；
 * - 词库覆盖 MySQL / PostgreSQL / SQL Server 的高频语法，具体方言差异不影响提示，
 *   仅作为「可输入内容」提示使用，不参与语法校验。
 */

/** SQL 关键字（按常用程度粗排，展示时统一大写）。 */
export const SQL_KEYWORDS: string[] = [
  'SELECT', 'FROM', 'WHERE', 'GROUP BY', 'ORDER BY', 'HAVING',
  'LIMIT', 'OFFSET', 'FETCH', 'DISTINCT', 'AS',
  'JOIN', 'LEFT JOIN', 'RIGHT JOIN', 'INNER JOIN', 'OUTER JOIN',
  'FULL JOIN', 'CROSS JOIN', 'ON', 'USING',
  'UNION', 'UNION ALL', 'INTERSECT', 'EXCEPT',
  'AND', 'OR', 'NOT', 'NULL', 'IS', 'IN', 'EXISTS', 'BETWEEN', 'LIKE',
  'CASE', 'WHEN', 'THEN', 'ELSE', 'END',
  'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE', 'REPLACE',
  'CREATE', 'TABLE', 'VIEW', 'INDEX', 'DATABASE', 'SCHEMA',
  'ALTER', 'DROP', 'TRUNCATE', 'ADD', 'COLUMN', 'MODIFY', 'CHANGE', 'RENAME',
  'PRIMARY', 'KEY', 'FOREIGN', 'REFERENCES', 'UNIQUE', 'DEFAULT',
  'AUTO_INCREMENT', 'COMMENT', 'CONSTRAINT', 'CHECK', 'CASCADE',
  'BEGIN', 'START TRANSACTION', 'COMMIT', 'ROLLBACK', 'SAVEPOINT',
  'EXPLAIN', 'ANALYZE', 'SHOW', 'DESCRIBE', 'USE',
  'WITH', 'RECURSIVE', 'RETURNING', 'OVER', 'PARTITION BY', 'WINDOW',
  'ASC', 'DESC', 'TRUE', 'FALSE', 'CAST', 'CONVERT', 'INTERVAL',
  'TOP', 'MERGE', 'LOCK', 'UNLOCK', 'GRANT', 'REVOKE',
  'DECLARE', 'CURSOR', 'PROCEDURE', 'FUNCTION', 'TRIGGER', 'EVENT', 'CALL',
  'IF', 'ELSEIF', 'WHILE', 'LOOP', 'RETURN', 'DELIMITER',
]

/** 常用内置函数。 */
export const SQL_FUNCTIONS: string[] = [
  'COUNT', 'SUM', 'AVG', 'MIN', 'MAX',
  'ROUND', 'CEIL', 'FLOOR', 'ABS', 'MOD', 'RAND',
  'CONCAT', 'CONCAT_WS', 'GROUP_CONCAT', 'STRING_AGG',
  'LENGTH', 'CHAR_LENGTH', 'SUBSTRING', 'SUBSTR', 'LEFT', 'RIGHT',
  'TRIM', 'LTRIM', 'RTRIM', 'REPLACE', 'UPPER', 'LOWER',
  'LPAD', 'RPAD', 'INSTR', 'LOCATE', 'REVERSE', 'FORMAT',
  'NOW', 'CURDATE', 'CURTIME', 'CURRENT_DATE', 'CURRENT_TIMESTAMP',
  'DATE_FORMAT', 'STR_TO_DATE', 'DATE_ADD', 'DATE_SUB',
  'DATEDIFF', 'TIMESTAMPDIFF', 'YEAR', 'MONTH', 'DAY', 'HOUR', 'MINUTE', 'SECOND',
  'UNIX_TIMESTAMP', 'FROM_UNIXTIME',
  'IFNULL', 'NULLIF', 'COALESCE', 'GREATEST', 'LEAST', 'IF',
  'ROW_NUMBER', 'RANK', 'DENSE_RANK', 'LAG', 'LEAD',
  'JSON_EXTRACT', 'JSON_UNQUOTE', 'TO_CHAR', 'TO_DATE', 'EXTRACT',
]

/** 语句片段：插入后可通过 Tab 在占位符间跳转。 */
export interface SqlSnippet {
  label: string
  detail: string
  body: string
}

export const SQL_SNIPPETS: SqlSnippet[] = [
  {
    label: '查询语句片段',
    detail: 'SELECT ... FROM ... WHERE',
    body: 'SELECT ${1:*}\nFROM ${2:table_name}\nWHERE ${3:1 = 1};',
  },
  {
    label: '关联查询片段',
    detail: 'SELECT ... INNER JOIN ...',
    body: [
      'SELECT ${1:a.*}',
      'FROM ${2:table_a} ${3:a}',
      'INNER JOIN ${4:table_b} ${5:b} ON ${6:b.id = a.id}',
      'WHERE ${7:1 = 1};',
    ].join('\n'),
  },
  {
    label: '插入语句片段',
    detail: 'INSERT INTO ... VALUES',
    body: 'INSERT INTO ${1:table_name} (${2:column1, column2})\nVALUES (${3:value1, value2});',
  },
  {
    label: '更新语句片段',
    detail: 'UPDATE ... SET ... WHERE',
    body: 'UPDATE ${1:table_name}\nSET ${2:column1 = value1}\nWHERE ${3:1 = 1};',
  },
  {
    label: '删除语句片段',
    detail: 'DELETE FROM ... WHERE',
    body: 'DELETE FROM ${1:table_name}\nWHERE ${2:1 = 1};',
  },
  {
    label: '建表语句片段',
    detail: 'CREATE TABLE ...',
    body: [
      'CREATE TABLE ${1:table_name} (',
      '  ${2:id} BIGINT NOT NULL AUTO_INCREMENT,',
      '  ${3:created_at} DATETIME DEFAULT CURRENT_TIMESTAMP,',
      '  PRIMARY KEY (${2:id})',
      ');',
    ].join('\n'),
  },
  {
    label: '新增字段片段',
    detail: 'ALTER TABLE ... ADD COLUMN',
    body: 'ALTER TABLE ${1:table_name}\nADD COLUMN ${2:column_name} ${3:VARCHAR(255)} DEFAULT NULL;',
  },
  {
    label: '条件表达式片段',
    detail: 'CASE WHEN ... END',
    body: [
      'CASE',
      '  WHEN ${1:condition} THEN ${2:result}',
      '  ELSE ${3:default_result}',
      'END',
    ].join('\n'),
  },
  {
    label: '事务控制片段',
    detail: 'BEGIN ... COMMIT',
    body: 'BEGIN;\n${1:-- 事务内的语句}\nCOMMIT;',
  },
]
