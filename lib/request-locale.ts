import { cache } from "react"
import { getConfiguredDefaultLanguage } from "./settings"
import { defaultLocale, isLocale, type Locale } from "./i18n"

// 路由语言段 → 实际语言。
// 没有语言段（根路径下的真实路由）、auto 段（跟随系统默认语言的内部占位）或非法段，
// 一律在渲染时读取系统设置里的默认语言；React cache() 保证同一次渲染内只查一次
export const resolveRequestLocale = cache(async (segment: string | undefined): Promise<Locale> => {
  if (isLocale(segment)) return segment
  const configured = await getConfiguredDefaultLanguage()
  return isLocale(configured) ? configured : defaultLocale
})
