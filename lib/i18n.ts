export const locales = ["zh", "en", "ja", "ko", "fr", "de"] as const

export type Locale = (typeof locales)[number]

export const defaultLocale: Locale = "zh"

// 内部路由段的占位语言：表示「跟随系统默认语言」，由 middleware 改写产生，不出现在对外 URL 中
export const AUTO_LOCALE = "auto"

export const LOCALE_COOKIE = "NEXT_LOCALE"

// Cookie 有效期一年，与常见 i18n 方案保持一致
export const LOCALE_COOKIE_MAX_AGE = 31536000

// 受支持语言的展示名称（语言切换下拉与设置页共用）
export const localeNames: Record<Locale, string> = {
  zh: "中文",
  en: "English",
  ja: "日本語",
  ko: "한국어",
  fr: "Français",
  de: "Deutsch",
}

export function isLocale(
  value: string | null | undefined
): value is Locale {
  return locales.includes(value as Locale)
}

// locale 到 <html lang> 标签的映射
export function htmlLang(locale: string): string {
  return locale === "zh" ? "zh-CN" : locale
}
