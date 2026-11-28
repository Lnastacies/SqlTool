/**
 * SQL 脚本增量解析器。
 *
 * 与一次性 splitSqlScript 的状态机保持一致（引号、注释、dollar quote、
 * DELIMITER/GO、SQLTOOL 语句保护标记），但支持分块推送，
 * 使得超大备份文件可以边读边解析，不必把整份脚本读成一个大字符串。
 */

type Quote = "'" | '"' | '`' | ']' | null

function hasExecutableSql(value: string): boolean {
  const withoutComments = value
    .replace(/--[^\r\n]*(?:\r?\n|$)/g, '')
    .replace(/#[^\r\n]*(?:\r?\n|$)/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
  return Boolean(withoutComments.trim())
}

export class SqlScriptSplitter {
  private buffer = ''

  private delimiter = ';'

  private quote: Quote = null

  private dollarTag = ''

  private lineComment = false

  private blockCommentDepth = 0

  private protectedStatement = false

  private atLineStart = true

  private parts: string[] = []

  push(chunk: string): string[] {
    if (!chunk) return []
    this.buffer += chunk
    return this.drain(false)
  }

  flush(): string[] {
    const statements = this.drain(true)
    const last = this.take()
    if (last) statements.push(last)
    return statements
  }

  private take(): string | undefined {
    if (this.parts.length === 0) return undefined
    const statement = this.parts.join('').trim()
    this.parts = []
    return statement && hasExecutableSql(statement) ? statement : undefined
  }

  private drain(eof: boolean): string[] {
    const text = this.buffer
    const statements: string[] = []
    let index = 0
    let segmentStart = 0
    const cutSegment = (end: number) => {
      this.parts.push(text.slice(segmentStart, end))
    }
    const emit = (end: number) => {
      cutSegment(end)
      const statement = this.take()
      if (statement) statements.push(statement)
    }
    // 跨块的定界符/dollar tag 需要多字符判断，剩余长度不足时保留到下一块
    const needsMore = (start: number, length: number) => (
      !eof && text.length - start < length
    )

    while (index < text.length) {
      const current = text[index]
      const next = text[index + 1]

      if (this.protectedStatement) {
        // 保护块内只按行查找结束标记，避免内部的 ; 被当成语句结束
        const newline = text.indexOf('\n', index)
        if (newline < 0) {
          if (!eof) break
          index = text.length
          continue
        }
        const line = text.slice(index, newline + 1)
        if (/^--\s*SQLTOOL STATEMENT END\s*$/i.test(line.trim())) {
          emit(index)
          this.protectedStatement = false
          index = newline + 1
          segmentStart = index
          this.atLineStart = true
          continue
        }
        index = newline + 1
        this.atLineStart = true
        continue
      }

      // 行首指令：DELIMITER / GO / 语句保护标记
      if (
        this.atLineStart
        && !this.quote
        && !this.dollarTag
        && !this.lineComment
        && this.blockCommentDepth === 0
      ) {
        const newline = text.indexOf('\n', index)
        if (newline < 0 && !eof) break
        if (newline >= 0) {
          const trimmed = text.slice(index, newline + 1).trim()
          const beginMarker = /^--\s*SQLTOOL STATEMENT BEGIN$/i.test(trimmed)
          const delimiterMatch = trimmed.match(/^DELIMITER\s+(\S+)$/i)
          const goStatement = /^GO(?:\s+\d+)?$/i.test(trimmed)
          if (beginMarker || delimiterMatch || goStatement) {
            emit(index)
            if (beginMarker) this.protectedStatement = true
            if (delimiterMatch) this.delimiter = delimiterMatch[1]
            index = newline + 1
            segmentStart = index
            this.atLineStart = true
            continue
          }
        }
        this.atLineStart = false
      }

      if (this.lineComment) {
        if (current === '\n') {
          this.lineComment = false
          this.atLineStart = true
        }
        index += 1
        continue
      }

      if (this.blockCommentDepth > 0) {
        if (needsMore(index, 2)) break
        if (current === '/' && next === '*') {
          this.blockCommentDepth += 1
          index += 2
        } else if (current === '*' && next === '/') {
          this.blockCommentDepth -= 1
          index += 2
        } else {
          if (current === '\n') this.atLineStart = true
          index += 1
        }
        continue
      }

      if (this.dollarTag) {
        const tag = this.dollarTag
        if (needsMore(index, tag.length) && tag.startsWith(text.slice(index))) {
          break
        }
        if (text.startsWith(tag, index)) {
          index += tag.length
          this.dollarTag = ''
          continue
        }
        if (current === '\n') this.atLineStart = true
        index += 1
        continue
      }

      if (this.quote) {
        const quote = this.quote
        // 块末尾的单个字符可能与下一块组成转义/双写引号，先保留
        if (!eof && text.length - index < 2) break
        if (quote === ']') {
          if (current === ']' && next === ']') {
            index += 2
            continue
          }
        } else if (current === quote && next === quote) {
          index += 2
          continue
        }
        if (current === '\\' && quote !== ']') {
          if (needsMore(index, 2)) break
          index += 2
          continue
        }
        if (current === quote) {
          this.quote = null
          index += 1
          continue
        }
        if (current === '\n') this.atLineStart = true
        index += 1
        continue
      }

      if (current === '-' && next === '-') {
        if (needsMore(index, 2)) break
        this.lineComment = true
        index += 2
        continue
      }
      if (current === '#') {
        this.lineComment = true
        index += 1
        continue
      }
      if (current === '/' && next === '*') {
        if (needsMore(index, 2)) break
        this.blockCommentDepth = 1
        index += 2
        continue
      }
      if (current === "'" || current === '"' || current === '`') {
        this.quote = current
        index += 1
        continue
      }
      if (current === '[') {
        this.quote = ']'
        index += 1
        continue
      }

      // MySQL 常用 $$ 作为例程分隔符，必须先于 PostgreSQL dollar quote 识别
      if (this.delimiter !== ';') {
        if (needsMore(index, this.delimiter.length)
          && this.delimiter.startsWith(text.slice(index))) {
          break
        }
        if (text.startsWith(this.delimiter, index)) {
          emit(index)
          index += this.delimiter.length
          segmentStart = index
          continue
        }
      }

      if (current === '$') {
        const rest = text.slice(index)
        const tag = rest.match(/^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/)?.[0]
        if (tag) {
          this.dollarTag = tag
          index += tag.length
          continue
        }
        // 可能是跨块的 dollar tag 前缀，等下一块补齐
        if (!eof && /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?$/.test(rest)) break
        index += 1
        continue
      }

      if (needsMore(index, this.delimiter.length)
        && this.delimiter.startsWith(text.slice(index))) {
        break
      }
      if (text.startsWith(this.delimiter, index)) {
        emit(index)
        index += this.delimiter.length
        segmentStart = index
        continue
      }
      if (current === '\n') this.atLineStart = true
      index += 1
    }

    cutSegment(index)
    this.buffer = text.slice(index)
    return statements
  }
}

export function splitSqlScript(script: string): string[] {
  const splitter = new SqlScriptSplitter()
  return [...splitter.push(script), ...splitter.flush()]
}
