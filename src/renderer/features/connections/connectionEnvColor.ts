import type { CSSProperties } from 'react'
import { CONNECTION_COLOR_OPTIONS } from './connectionColors'

/**
 * 环境标识色工具。
 *
 * 连接配置上的 `color` 字段既用于连接图标着色，也承担「当前所处环境」的视觉标识。
 * 这里统一做取值归一化，并输出一个 CSS 自定义属性（--env-accent），
 * 让侧边树、页签、工作区、状态栏复用同一份颜色来源；
 * 淡色底/描边/文字色由 CSS 侧 color-mix 结合主题变量推导，深浅色主题自动适配。
 */

/** 环境标识色对应的 CSS 变量名 */
export const CONNECTION_ENV_ACCENT_VAR = '--env-accent'

/** 允许的十六进制颜色（3 位或 6 位），其余值视为未设置，避免脏数据污染样式 */
const HEX_COLOR_PATTERN = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/

export type ConnectionEnvStyle = CSSProperties & {
  [CONNECTION_ENV_ACCENT_VAR]?: string
}

/** 归一化连接环境色：空值/非法值返回 undefined */
export function normalizeConnectionColor(
  color?: string,
): string | undefined {
  if (!color) return undefined
  const value = color.trim()
  if (!HEX_COLOR_PATTERN.test(value)) return undefined
  return value.toUpperCase()
}

/** 环境色对应的中文标签（如「红色」），用于状态栏与提示文案 */
export function connectionColorLabel(
  color?: string,
): string | undefined {
  const normalized = normalizeConnectionColor(color)
  if (!normalized) return undefined
  return CONNECTION_COLOR_OPTIONS.find(
    option => normalizeConnectionColor(option.value) === normalized,
  )?.label
}

/**
 * 生成环境标识色的内联样式（只注入 --env-accent）。
 * 未设置颜色时返回 undefined，调用方据此不再附加 --env 类名，
 * 保持「未配置颜色 = 维持原视觉」的既有行为。
 */
export function connectionEnvStyle(
  color?: string,
): ConnectionEnvStyle | undefined {
  const accent = normalizeConnectionColor(color)
  if (!accent) return undefined
  return { [CONNECTION_ENV_ACCENT_VAR]: accent }
}
