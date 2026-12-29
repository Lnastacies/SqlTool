import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Input, Modal, message } from 'antd'
import { SearchOutlined } from '@ant-design/icons'
import type { DatabaseType } from '../../types'
import {
  DATABASE_HELP_DOCS,
  HELP_TOPIC_LABELS,
  type HelpTopicId,
} from './databaseHelpContent'

/** 文档覆盖的数据库类型，与项目支持的连接类型保持一致 */
const DATABASE_TYPES: DatabaseType[] = [
  'MySQL',
  'PostgreSQL',
  'SQL Server',
  'SQLite',
  'TDSQL',
]

interface DatabaseHelpDialogProps {
  onClose: () => void
}

/**
 * 数据库操作指南。
 * 顶部切换数据库类型，左侧为固定主题导航（用户管理/授权/参数配置/连接性能/问题排查），
 * 右侧展示当前数据库类型下的执行语句与说明，语句支持一键复制。
 */
function DatabaseHelpDialog({ onClose }: DatabaseHelpDialogProps) {
  const [activeType, setActiveType] = useState<DatabaseType>('MySQL')
  const [activeTopic, setActiveTopic] = useState<HelpTopicId>('user')
  const [keyword, setKeyword] = useState('')
  // 记录已上报的搜索词，避免输入过程中逐字刷日志
  const lastLoggedKeyword = useRef('')

  // 关键操作埋点：记录文档打开，便于后续排查
  useEffect(() => {
    void window.logger?.write('info', 'HelpGuide', '打开操作指南文档')
  }, [])

  const doc = DATABASE_HELP_DOCS[activeType]

  const activeTopicData = useMemo(
    () => doc.topics.find(topic => topic.id === activeTopic) ?? doc.topics[0],
    [doc, activeTopic],
  )

  const normalizedKeyword = keyword.trim().toLowerCase()
  const isSearching = normalizedKeyword.length > 0

  // 搜索：标题、说明、SQL 和主题名均参与匹配，并按主题归类结果
  const matchedTopics = useMemo(() => {
    if (!normalizedKeyword) return []
    return doc.topics
      .map(topic => ({
        topic,
        statements: topic.statements.filter(statement =>
          [
            HELP_TOPIC_LABELS[topic.id],
            statement.title,
            statement.description,
            statement.sql ?? '',
          ]
            .join('\n')
            .toLowerCase()
            .includes(normalizedKeyword),
        ),
      }))
      .filter(entry => entry.statements.length > 0)
  }, [doc, normalizedKeyword])

  // 搜索时跨主题汇总匹配项，未搜索时仅展示当前主题
  const visibleEntries = useMemo(() => {
    if (!isSearching) {
      return activeTopicData.statements.map(statement => ({
        statement,
        topicId: activeTopicData.id,
      }))
    }
    return matchedTopics.flatMap(entry =>
      entry.statements.map(statement => ({
        statement,
        topicId: entry.topic.id,
      })),
    )
  }, [isSearching, activeTopicData, matchedTopics])

  // 搜索埋点：输入停止 500ms 后记录一次
  useEffect(() => {
    if (!normalizedKeyword) return
    const timer = window.setTimeout(() => {
      if (lastLoggedKeyword.current === normalizedKeyword) return
      lastLoggedKeyword.current = normalizedKeyword
      void window.logger?.write(
        'info',
        'HelpGuide',
        `搜索操作指南: 类型=${activeType}, 关键词=${normalizedKeyword}, 结果=${visibleEntries.length}`,
      )
    }, 500)
    return () => window.clearTimeout(timer)
  }, [normalizedKeyword, activeType, visibleEntries.length])

  const handleSelectType = (nextType: DatabaseType) => {
    setActiveType(nextType)
    // 切换数据库时清空搜索，避免残留上一类型的关键词
    setKeyword('')
    lastLoggedKeyword.current = ''
    void window.logger?.write(
      'info',
      'HelpGuide',
      `切换帮助文档数据库类型: ${activeType} -> ${nextType}`,
    )
  }

  // 点击左侧主题退出搜索，回到主题浏览模式
  const handleSelectTopic = (topicId: HelpTopicId) => {
    setKeyword('')
    setActiveTopic(topicId)
  }

  const handleCopy = useCallback(async (sql: string, title: string) => {
    try {
      await navigator.clipboard.writeText(sql)
      message.success('语句已复制到剪贴板')
      void window.logger?.write(
        'info',
        'HelpGuide',
        `复制帮助文档语句: 类型=${activeType}, 标题=${title}`,
      )
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      message.error('复制失败，请手动选中语句复制')
      void window.logger?.write(
        'error',
        'HelpGuide',
        `复制帮助文档语句失败: 类型=${activeType}, 标题=${title}, 原因=${detail}`,
      )
    }
  }, [activeType])

  return (
    <Modal
      open
      onCancel={onClose}
      footer={null}
      width={960}
      className="help-guide-dialog"
      closeIcon={null}
      maskClosable
    >
      <div className="help-guide-content">
        <button
          type="button"
          className="help-guide-close"
          onClick={onClose}
          title="关闭"
        >
          ✕
        </button>

        <div className="help-guide-header">
          <div className="help-guide-title">操作指南</div>
          <div className="help-guide-subtitle">
            数据库常见操作与问题排查：按数据库类型查看建库建表、索引与联表查询、用户管理、权限授权与故障处理步骤
          </div>
          <div className="help-guide-search">
            <Input
              allowClear
              value={keyword}
              onChange={event => setKeyword(event.target.value)}
              prefix={<SearchOutlined />}
              placeholder="搜索场景、参数或 SQL，如：连接数、锁、密码"
              aria-label="搜索操作指南"
            />
          </div>
        </div>

        <div className="help-guide-types">
          {DATABASE_TYPES.map(item => (
            <button
              type="button"
              key={item}
              className={`help-guide-type${
                item === activeType ? ' help-guide-type--active' : ''
              }`}
              onClick={() => handleSelectType(item)}
            >
              {item}
            </button>
          ))}
        </div>

        <div className="help-guide-body">
          <nav className="help-guide-nav" aria-label="帮助主题">
            {doc.topics.map(topic => {
              const matchedCount =
                matchedTopics.find(entry => entry.topic.id === topic.id)?.statements
                  .length ?? 0
              const isActive = !isSearching && topic.id === activeTopicData.id
              return (
                <button
                  type="button"
                  key={topic.id}
                  className={`help-guide-nav-item${
                    isActive ? ' help-guide-nav-item--active' : ''
                  }`}
                  onClick={() => handleSelectTopic(topic.id)}
                >
                  <span>{HELP_TOPIC_LABELS[topic.id]}</span>
                  <span className="help-guide-nav-count">
                    {isSearching ? matchedCount : topic.statements.length}
                  </span>
                </button>
              )
            })}
          </nav>

          <div className="help-guide-panel">
            <div className="help-guide-intro">
              {isSearching
                ? `搜索「${keyword.trim()}」：在 ${activeType} 指南中找到 ${visibleEntries.length} 条匹配内容，点击左侧主题可退出搜索。`
                : doc.intro}
            </div>
            <div className="help-guide-statements">
              {visibleEntries.map(({ statement, topicId }, index) => (
                <div
                  className="help-guide-statement"
                  key={`${activeType}-${topicId}-${index}`}
                >
                  <div className="help-guide-statement-head">
                    <span className="help-guide-statement-title">
                      {isSearching && (
                        <span className="help-guide-statement-topic">
                          {HELP_TOPIC_LABELS[topicId]}
                        </span>
                      )}
                      {statement.title}
                    </span>
                    {statement.sql && (
                      <button
                        type="button"
                        className="help-guide-copy"
                        onClick={() => handleCopy(statement.sql as string, statement.title)}
                      >
                        复制
                      </button>
                    )}
                  </div>
                  <div className="help-guide-statement-desc">
                    {statement.description}
                  </div>
                  {statement.sql && (
                    <pre className="help-guide-code">
                      <code>{statement.sql}</code>
                    </pre>
                  )}
                </div>
              ))}
              {visibleEntries.length === 0 && (
                <div className="help-guide-empty">
                  未找到与「{keyword.trim()}」相关的内容，可尝试「连接数」「锁」「密码」等关键词。
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </Modal>
  )
}

export default DatabaseHelpDialog
