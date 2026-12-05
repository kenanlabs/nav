import { notFound } from "next/navigation"
import { setRequestLocale } from "next-intl/server"
import RootShell from "@/components/public/root-shell"
import { AUTO_LOCALE, locales } from "@/lib/i18n"
import { resolveRequestLocale } from "@/lib/request-locale"
import NotFound from "./not-found"

// 带语言段的内部路由的根布局：有语言 Cookie 的访客、后台页面，以及绑定自定义工作区的
// 域名（_host 租户层）由 middleware 改写进来，对外 URL 不含语言段
type LocaleLayoutProps = Readonly<{
  children: React.ReactNode
  params: Promise<{ locale: string }>
}>

// 返回全部语言：没有其他动态段的页面（首页、关于页）在构建期按语言预渲染，
// 带语言 Cookie 的访客改写进来后可直接命中缓存；动态页面在自身布局或页面上
// 声明 force-dynamic，不受此影响
export async function generateStaticParams() {
  return locales.map((locale) => ({ locale }))
}

export default async function LocaleLayout({ children, params }: LocaleLayoutProps) {
  const segment = (await params).locale
  // auto：租户层里没有语言 Cookie 的访客，语言跟随系统默认
  if (!locales.includes(segment as (typeof locales)[number]) && segment !== AUTO_LOCALE) {
    notFound()
  }
  // 启用静态渲染：后续 next-intl 调用不再读取请求头
  setRequestLocale(await resolveRequestLocale(segment))
  return <RootShell>{children}</RootShell>
}
