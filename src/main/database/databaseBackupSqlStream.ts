import { createReadStream, promises as fs } from 'fs'
import { Transform } from 'stream'
import { createGunzip } from 'zlib'
import { StringDecoder } from 'string_decoder'
import { SqlScriptSplitter } from './databaseBackupScriptParser'

/**
 * 流式备份 SQL 源。
 *
 * 大备份（>1GB）无法整份读成字符串（V8 单字符串上限约 512M 字符），
 * 因此按 1MB 块读取、增量解析，逐条产出 SQL 语句；
 * 内存占用只与"单条语句大小"相关，与文件总大小无关。
 */
export interface BackupSqlSource {
  /** 文件头部文本，用于识别备份类型（gz 为解压后的头部） */
  head: string
  /** 文件字节数（gz 为压缩后大小，用于进度估算） */
  totalBytes: number
  /** 已读取的原始文件字节数 */
  bytesRead: () => number
  statements: AsyncGenerator<string>
}

const READ_CHUNK_BYTES = 1024 * 1024
const HEAD_CHARS = 8192

export async function openBackupSqlSource(
  filePath: string,
): Promise<BackupSqlSource> {
  const stat = await fs.stat(filePath)
  if (!stat.isFile()) throw new Error('选择的备份路径不是文件')
  const compressed = filePath.toLowerCase().endsWith('.gz')

  // 未压缩文件直接读头部，不影响后续流式读取
  let head = ''
  if (!compressed) {
    const handle = await fs.open(filePath, 'r')
    try {
      const buffer = Buffer.alloc(Math.min(HEAD_CHARS, stat.size))
      await handle.read(buffer, 0, buffer.length, 0)
      head = buffer.toString('utf8')
    } finally {
      await handle.close()
    }
  }

  // 用 Transform 统计已读取的原始字节数，避免给流挂 data 监听器改变消费模式
  let bytesRead = 0
  const counter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      bytesRead += chunk.length
      callback(null, chunk)
    },
  })
  const input = createReadStream(filePath, { highWaterMark: READ_CHUNK_BYTES })
  const counted = input.pipe(counter)
  const stream = compressed ? counted.pipe(createGunzip()) : counted
  const iterator = stream[Symbol.asyncIterator]()
  const decoder = new StringDecoder('utf8')
  const splitter = new SqlScriptSplitter()

  // gz 需要先解压才能拿到头部，这段文本同时保留给后续解析，避免丢数据
  const pendingTexts: string[] = []
  let decoderFinished = false
  if (compressed) {
    let headText = ''
    while (headText.length < HEAD_CHARS) {
      const next = await iterator.next()
      if (next.done) {
        const tail = decoder.end()
        decoderFinished = true
        if (tail) pendingTexts.push(tail)
        break
      }
      const text = decoder.write(next.value as Buffer)
      if (text) pendingTexts.push(text)
      headText = pendingTexts.join('')
    }
    head = headText.slice(0, HEAD_CHARS)
  }

  async function* iterate(): AsyncGenerator<string> {
    try {
      for (const text of pendingTexts) {
        for (const statement of splitter.push(text)) yield statement
      }
      while (true) {
        const next = await iterator.next()
        if (next.done) break
        for (const statement of splitter.push(decoder.write(next.value as Buffer))) {
          yield statement
        }
      }
      if (!decoderFinished) {
        const tail = decoder.end()
        if (tail) {
          for (const statement of splitter.push(tail)) yield statement
        }
      }
      for (const statement of splitter.flush()) yield statement
    } finally {
      stream.destroy()
    }
  }

  return {
    head,
    totalBytes: stat.size,
    bytesRead: () => bytesRead,
    statements: iterate(),
  }
}
