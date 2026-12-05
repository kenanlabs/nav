import { setRequestLocale } from "next-intl/server"
import { getDefaultWorkspace } from "@/lib/workspace"
import { resolveRequestLocale } from "@/lib/request-locale"
import { SearchView } from "@/components/public/search-view"

// 搜索结果依赖查询串，按请求渲染（覆盖 (root)/layout.tsx 的静态配置）
export const dynamic = "force-dynamic"

type SearchPageProps = {
  searchParams: Promise<{ q?: string }>
}

export default async function SearchPage({ searchParams }: SearchPageProps) {
  setRequestLocale(await resolveRequestLocale(undefined))
  const workspace = await getDefaultWorkspace()
  const { q: query } = await searchParams
  return <SearchView workspace={workspace} query={query} />
}
