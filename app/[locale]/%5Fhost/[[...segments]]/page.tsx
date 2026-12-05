import { notFound } from "next/navigation"
import { setRequestLocale } from "next-intl/server"
import { getCurrentWorkspace } from "@/lib/workspace"
import { resolveRequestLocale } from "@/lib/request-locale"
import { HomeView } from "@/components/public/home-view"
import { CategoryView } from "@/components/public/category-view"
import { AboutView } from "@/components/public/about-view"
import { SearchView } from "@/components/public/search-view"

export const dynamic = "force-dynamic"

type TenantPageProps = {
  params: Promise<{ locale: string; segments?: string[] }>
  searchParams: Promise<{ q?: string }>
}

// 租户层的页面分发：middleware 把 /a/b 改写为 /{locale}/_host/a/b，
// 这里按剩余段复用与静态层相同的页面组件，工作区由当前请求的域名解析
export default async function TenantPage({ params, searchParams }: TenantPageProps) {
  const { locale, segments } = await params
  setRequestLocale(await resolveRequestLocale(locale))
  const workspace = await getCurrentWorkspace()
  const [head, second, ...rest] = segments ?? []

  if (head === undefined) {
    return <HomeView workspace={workspace} />
  }
  if (head === "category" && second !== undefined && rest.length === 0) {
    return <CategoryView workspace={workspace} slug={second} />
  }
  if (head === "about" && rest.length === 0 && second === undefined) {
    return <AboutView workspace={workspace} />
  }
  if (head === "search" && second === undefined) {
    const { q } = await searchParams
    return <SearchView workspace={workspace} query={q} />
  }

  notFound()
}
