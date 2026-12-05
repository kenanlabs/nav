import { setRequestLocale } from "next-intl/server"
import { getDefaultWorkspace } from "@/lib/workspace"
import { resolveRequestLocale } from "@/lib/request-locale"
import { CategoryView } from "@/components/public/category-view"

// 分类页首次访问时按需生成并缓存
export default async function CategoryPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  setRequestLocale(await resolveRequestLocale(undefined))
  const workspace = await getDefaultWorkspace()
  return <CategoryView workspace={workspace} slug={slug} />
}
