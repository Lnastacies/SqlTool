import React, { useEffect, useRef, useState } from 'react'
import SearchOutlined from '@ant-design/icons/SearchOutlined'
import { useStableEvent } from '../workspace/useStableEvent'

interface DebouncedSearchInputProps {
  /** 外层 label 样式类，保持与原搜索框一致的视觉与选择器 */
  className: string
  placeholder: string
  disabled?: boolean
  /** 防抖间隔，默认 180ms：连续键入只在停顿后触发一次过滤 */
  delay?: number
  /** 上下文变化（如切换数据库）时清空已回显的输入 */
  resetKey?: string
  onDebouncedChange: (value: string) => void
}

/**
 * 防抖搜索输入框。
 * 输入值与“已生效关键字”分离：本地 state 负责键入即时回显，
 * 只有停顿超过 delay 才向上抛关键字，避免每次按键都触发上层列表重渲染。
 */
export default function DebouncedSearchInput({
  className,
  placeholder,
  disabled,
  delay = 180,
  resetKey,
  onDebouncedChange,
}: DebouncedSearchInputProps) {
  const [value, setValue] = useState('')
  const timerRef = useRef<number | undefined>(undefined)
  const emitChange = useStableEvent(onDebouncedChange)

  // 上下文切换时清空输入并丢弃未触发的防抖任务，避免把旧关键字套到新列表上
  useEffect(() => {
    window.clearTimeout(timerRef.current)
    timerRef.current = undefined
    setValue('')
  }, [resetKey])

  useEffect(() => () => window.clearTimeout(timerRef.current), [])

  return (
    <label className={className}>
      <SearchOutlined />
      <input
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        onChange={event => {
          const next = event.target.value
          setValue(next)
          window.clearTimeout(timerRef.current)
          timerRef.current = window.setTimeout(() => {
            timerRef.current = undefined
            emitChange(next)
          }, delay)
        }}
      />
    </label>
  )
}
