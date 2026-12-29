import React, { useEffect, useState } from 'react'
import { Modal } from 'antd'

export interface ChangelogItem {
  version: string
  date: string
  changes: string[]
}

interface ChangelogDialogProps {
  open: boolean
  currentVersion?: string
  onClose: () => void
}

// 版本更新记录数据（最新版本排在最前）
const CHANGELOG_VERSIONS: ChangelogItem[] = [
  {
    version: 'v2.0.5',
    date: '2026-12-28',
    changes: [
      '新增：连接环境标识色扩展到左侧连接树、工作区标题栏、查询与数据工具条、页签及状态栏，降低生产环境误操作风险',
      '优化：连接下拉项增加环境色圆点，切换连接时可直接识别当前环境',
    ],
  },
  {
    version: 'v2.0.4',
    date: '2026-12-26',
    changes: [
      '优化：MySQL 元数据与连通性查询统一使用文本协议，避免部分环境预处理协议挂起',
      '修复：SQL 执行增加语句超时兜底，长时间无响应时及时结束等待并提示',
    ],
  },
  {
    version: 'v2.0.3',
    date: '2026-12-26',
    changes: [
      '新增：32 位安装包改用支持 Windows 7 的 Electron 22.3.27，64 位版本继续使用 Electron 28',
      '修复：Windows 7 32 位环境渲染进程启动失败，仅在该环境启用兼容启动参数',
      '修复：连接配置深拷贝改用兼容 Node 16 的实现，避免 Win7 运行时缺少 structuredClone',
      '优化：启动日志输出 Electron、Chromium、Node、架构与系统版本，便于排查兼容问题',
    ],
  },
  {
    version: 'v2.0.2',
    date: '2026-12-26',
    changes: [
      '修复：统一应用日志目录与文件命名，排查问题时可直接按时间定位最新日志',
      '修复：删除数据库失败时展示数据库返回的具体原因，不再统一提示权限不足',
      '修复：连接超时增加兜底处理，连接异常时及时结束等待并提示重试',
    ],
  },
  {
    version: 'v2.0.1',
    date: '2026-12-14',
    changes: [
      '新增：每次发版同时生成 32 位与 64 位安装包，文件名带架构标识，便于按系统选择',
      '优化：发版流程自动执行双架构打包，并分别校验两个安装包与更新清单版本',
    ],
  },
  {
    version: 'v2.0.0',
    date: '2026-12-12',
    changes: [
      '新增：数据库连接保活巡检，连接被服务端或网络回收后自动复位并提示重新连接',
      '修复：深色主题下弹窗、下拉菜单等 Portal 组件未继承主题，界面颜色与边框恢复一致',
      '优化：查询结果为空时横向滚动条固定在结果区底部，避免悬空',
    ],
  },
  {
    version: 'v1.1.18',
    date: '2026-12-01',
    changes: [
      '优化：SQL 查询编辑器输入不再卡顿，长语句与多标签场景下输入即时响应',
      '新增：输入 SQL 时自动提示关键字、常用函数与语句片段，并支持当前连接下的表名、列名补全',
      '优化：执行查询与保存文件始终使用编辑器中的最新内容，避免刚输入的语句未被执行或保存',
      '修复：修改 SQL 后立即关闭标签页时，能够正确提示保存未保存的内容',
      '优化：导出表遇到 InnoDB 表损坏或表空间缺失时，提示具体原因与修复建议',
    ],
  },
  {
    version: 'v1.1.17',
    date: '2026-11-30',
    changes: [
      '修复：导出格式卡片选中态因弹窗主题变量缺失而不可见，补齐弹窗主题变量并强化选中底纹、描边与勾选角标',
    ],
  },
  {
    version: 'v1.1.16',
    date: '2026-11-30',
    changes: [
      '修复：导出格式选择卡片的选中态不明显，增加主色底纹、内描边、加粗标题与勾选角标',
    ],
  },
  {
    version: 'v1.1.15',
    date: '2026-11-30',
    changes: [
      '优化：按入口区分表数据导出——右键具体表只导出该表，树「表」节点默认全量并允许勾选',
      '优化：表清单顶部导入/导出向导可直接进入全量对象选择，无需先选中表',
      '优化：已勾选表时执行导出仅显示勾选表，其他表不再出现在向导中',
    ],
  },
  {
    version: 'v1.1.14',
    date: '2026-11-29',
    changes: [
      '新增：操作指南对话框增加搜索框，可按场景、参数或 SQL 关键词跨主题检索',
      '优化：搜索结果标注来源主题，点击左侧主题可退出搜索恢复浏览',
    ],
  },
  {
    version: 'v1.1.13',
    date: '2026-11-29',
    changes: [
      '优化：「帮助」菜单下合并为单一「操作指南」入口，数据库类型在文档内切换',
      '新增：操作指南补充「安装与配置参数」主题，覆盖 5 种数据库的配置文件、关键参数与推荐配置',
      '优化：问题排查细化为连接数占满、锁表、耗时 SQL、密码重置等分步处理流程',
    ],
  },
  {
    version: 'v1.1.12',
    date: '2026-11-29',
    changes: [
      '新增：顶部「关于」菜单调整为「帮助」菜单',
      '新增：帮助菜单下增加「数据库常见操作与问题排查」子菜单，按 MySQL、PostgreSQL、SQL Server、SQLite、TDSQL 分类',
      '新增：帮助文档覆盖用户管理、权限授权、参数配置、连接与性能、问题排查等常用语句与说明，支持一键复制',
    ],
  },
  {
    version: 'v1.1.11',
    date: '2026-11-29',
    changes: [
      '新增：表数据表头支持拖拽调整列宽，双击列分隔线可恢复默认宽度',
      '新增：单元格内容过长时，悬停可查看全文，双击单元格可弹窗完整查看',
    ],
  },
  {
    version: 'v1.1.10',
    date: '2026-11-29',
    changes: [
      '修复：表清单勾选多张表后，点击工具栏的「删除表」或「清空表」会按已选集合批量执行，不再只处理最后点选的一张',
    ],
  },
  {
    version: 'v1.1.9',
    date: '2026-11-29',
    changes: [
      '修复：在表数据中勾选行时勾选框与行高亮不更新的问题，选中状态现在会立即显示',
    ],
  },
  {
    version: 'v1.1.8',
    date: '2026-11-29',
    changes: [
      '新增：还原大型备份文件不再受 1 GB 限制，改为流式读取、边读边还原，GB 级 SQL 与压缩备份也能正常导入',
      '修复：还原过程中部分 SQL 执行失败时不再提示「还原成功」，会明确显示成功与失败条数',
      '修复：还原、导入等任务执行期间再次点击连接（或展开、选中连接节点）不再中断正在执行的任务',
      '优化：空数据库导入文件数据时给出明确引导，提示先创建表，或使用「备份 → 还原」直接导入整库',
      '优化：SQL 文件编辑器单文件上限由 5 MB 提升到 16 MB，超出时提示改用备份还原或命令行执行',
    ],
  },
  {
    version: 'v1.1.7',
    date: '2026-11-29',
    changes: [
      '优化：导出向导三个步骤的排版统一，切换步骤时弹窗尺寸不再跳动',
      '修复：导出向导「文件格式」步骤的格式卡片排版错乱，图标、名称与说明恢复完整显示，选项区复选框与文字对齐',
      '修复：窗口较小或系统缩放较大时，导出向导弹窗不再超出屏幕，底部按钮始终可见',
    ],
  },
  {
    version: 'v1.1.6',
    date: '2026-11-28',
    changes: [
      '优化：打开表数据更快，首屏立即显示数据，不再等待全表记录数统计完成',
      '优化：打开表时只读取必要的字段信息，减少等待时间',
      '优化：宽表打开与横向滚动明显更流畅，列较多的表不再卡顿',
      '优化：表清单勾选即时响应，勾选框、已选数量与批量操作区同步出现',
      '优化：批量导出向导立即弹出，字段在后台分批加载，加载完成后即可继续下一步',
    ],
  },
  {
    version: 'v1.1.5',
    date: '2026-11-28',
    changes: [
      '新增：双击表在右侧以新标签页打开表数据，表清单作为常驻标签保留，切换后搜索、筛选与滚动位置不丢失',
      '新增：标签栏支持鼠标滚轮横向滚动，标签较多时可快速切换，同时保留「更多」下拉作为兜底',
      '新增：表清单支持批量删除、批量清空与批量导出，选中后显示批量操作区，删除与清空需二次确认并列出影响表名',
      '增强：批量操作逐表执行并显示进度，单表失败不中断整体，完成后汇总成功/失败数量与失败原因',
      '修复：MySQL、PostgreSQL 连接失效后关闭时的异常处理，断开连接不再因底层连接已断开而报错',
      '修复：连接测试完成后清理连接的异常可能覆盖测试结果，现优先返回真实测试结论',
      '增强：TDSQL 分布式表设计与实例监控体验完善，分表配置与监控面板展示更清晰',
      '增强：数据库备份导出改为流式处理，降低大库备份过程中的内存占用',
    ],
  },
  {
    version: 'v1.1.4',
    date: '2026-10-13',
    changes: [
      '优化：数据库概览与表概览面板样式，标题栏图标/字号、工具栏按钮、搜索框统一为紧凑规格',
      '优化：概览面板数据表格行高与汇总条高度调整，提升列表信息密度',
      '新增：概览面板错误提示条样式，异常信息展示更清晰',
    ],
  },
  {
    version: 'v1.1.3',
    date: '2026-10-13',
    changes: [
      '新增：数据库对象内存缓存，表清单与表元数据本地缓存，大幅缓解 800+ 表数据库切换/重选时的卡顿',
      '新增：缓存自动失效策略，断开连接、单表结构变更（保存设计/删除/重命名）、右键刷新数据库时自动清理对应缓存',
      '增强：数据库对象树刷新链路接入缓存，减少重复 IPC 往返与整树重建',
      '增强：缓存读写与清理均输出本地日志，便于后续问题跟踪排查',
    ],
  },
  {
    version: 'v1.1.2',
    date: '2026-10-13',
    changes: [
      '新增：数据库备份表数据读取器（databaseBackupTableReader），支持逐表提取备份数据',
      '增强：备份创建服务、数据 SQL 生成与 dump 服务链路优化',
      '增强：备份失败处理、生命周期与 SQL 生成测试脚本完善',
      '增强：数据库管理与备份相关测试脚本更新',
    ],
  },
  {
    version: 'v1.1.1',
    date: '2026-10-13',
    changes: [
      '新增：TDSQL 分布式数据库专用表选项编辑控件（TDSQLTableOptionsControls）',
      '新增：MySQL 兼容层（mysqlCompat），统一 MySQL 系数据库行为差异',
      '新增：Monaco 编辑器注册中心（editorRegistry），集中管理编辑器实例',
      '增强：TDSQL 主进程适配模块与前端功能面板完善',
      '增强：表设计器、数据类型目录与校验逻辑优化',
      '增强：备份高级选项、数据库还原对话框与用户管理界面改进',
      '增强：连接对话框、新建/编辑数据库对话框交互细节完善',
      '新增：自动化发版脚本（npm run release），支持版本递增、引用同步、产物版本闭环校验',
      '修复：版本号硬编码统一收敛至 package.json，更新记录对话框自动读取运行时版本',
    ],
  },
  {
    version: 'v1.1.0',
    date: '2026-09-07',
    changes: [
      '新增：TDSQL 分布式数据库支持，含实例监控、会话列表、分片分布与 DDL 任务面板',
      '新增：数据传输向导，支持 Excel、CSV、JSON 等多种格式的表数据导入导出',
      '新增：结构同步功能，支持跨库结构比对与安全校验执行',
      '新增：数据库备份与还原完整流程，支持对象选择、高级选项与执行日志面板',
      '新增：自动化任务、数据库模型、用户管理与数据库搜索对话框',
      '新增：命令行对话框与连接颜色标识，便于多连接区分管理',
      '增强：表设计器支持字段类型/长度/精度/小数位拆分编辑，支持 ENUM/SET、NVARCHAR(MAX)、无符号类型',
      '增强：新建数据库动态展示 40 种字符集与 322 种排序规则，编辑时显示实际字符集',
      '增强：数据面板紧凑布局，结果分页与滚动区域自适应填充',
      '修复：MySQL 切换数据库后表名缓存失效、连接超时单位换算等问题',
    ],
  },
  {
    version: 'v1.0.0',
    date: '2026-04-30',
    changes: [
      '新增：多数据库连接管理（MySQL、PostgreSQL、SQL Server、SQLite）',
      '新增：SQL 编辑器与查询结果面板',
      '新增：表结构设计与编辑',
      '新增：数据导入导出、数据传输、数据同步、结构同步',
      '新增：数据库备份与还原',
      '新增：关于对话框与版本更新记录',
    ],
  },
]

// 兜底版本号（IPC 获取失败时使用），需与 package.json 版本保持一致
const FALLBACK_VERSION = 'v2.0.5'

function ChangelogDialog({ open, currentVersion, onClose }: ChangelogDialogProps) {
  // 运行时版本号：优先使用外部传入，否则从主进程拉取 package.json 版本
  const [runtimeVersion, setRuntimeVersion] = useState<string>('')

  useEffect(() => {
    if (!open || currentVersion) return
    let cancelled = false
    const loadVersion = async () => {
      try {
        const result = await (window as any).sys?.appInfo?.()
        if (!cancelled && result?.success && result.data?.version) {
          // 主进程返回纯数字版本号（如 1.1.0），展示时统一补 v 前缀
          const version = String(result.data.version)
          setRuntimeVersion(version.startsWith('v') ? version : `v${version}`)
        }
      } catch (error) {
        console.warn('[sqltool] 获取应用版本失败，使用默认值:', error)
      }
    }
    void loadVersion()
    return () => {
      cancelled = true
    }
  }, [open, currentVersion])

  const displayVersion = currentVersion || runtimeVersion || FALLBACK_VERSION

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      width={560}
      className="changelog-dialog"
      closeIcon={null}
      maskClosable
    >
      <div className="changelog-content">
        <button
          type="button"
          className="changelog-close"
          onClick={onClose}
          title="关闭"
        >
          ✕
        </button>

        <div className="changelog-header">
          <div className="changelog-title">📦 版本更新记录</div>
          <div className="changelog-subtitle">查看 SQLTool 的版本更新内容</div>
        </div>

        <div className="changelog-divider" />

        <div className="changelog-list">
          {CHANGELOG_VERSIONS.map(item => (
            <div className="changelog-item" key={item.version}>
              <div className="changelog-version">
                {item.version}
                <span className="changelog-date">{item.date}</span>
              </div>
              <div className="changelog-changes">
                {item.changes.map((change, index) => (
                  <div className="changelog-change" key={`${item.version}-${index}`}>
                    • {change}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="changelog-footer">
          <div className="changelog-current">
            当前版本：{displayVersion}
          </div>
        </div>
      </div>
    </Modal>
  )
}

export default ChangelogDialog
