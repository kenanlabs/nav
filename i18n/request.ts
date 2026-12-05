import { cookies } from "next/headers"
import { getRequestConfig } from "next-intl/server"
import { getConfiguredDefaultLanguage } from "@/lib/settings"
import { LOCALE_COOKIE, defaultLocale, isLocale, type Locale } from "@/lib/i18n"

// 语言来源分两种上下文：
// 页面渲染由 [locale] 路由段提供（各 layout/page 先调用 setRequestLocale，可静态渲染）；
// Server Action、Route Handler 等没有该路由段的上下文回退到语言 Cookie，再回退到系统默认语言
export default getRequestConfig(async ({ requestLocale }) => {
  let resolved: Locale = defaultLocale
  const fromRoute = await requestLocale
  if (isLocale(fromRoute)) {
    resolved = fromRoute
  } else {
    // 使用 lib/settings 的只读投影：可能被非渲染上下文调用，绝不能触发写副作用
    const requested = (await cookies()).get(LOCALE_COOKIE)?.value
    if (isLocale(requested)) {
      resolved = requested
    } else {
      const configured = await getConfiguredDefaultLanguage()
      if (isLocale(configured)) resolved = configured
    }
  }

  return {
    locale: resolved,
    messages: (await import(`../messages/${resolved}.json`)).default,
  }
})
