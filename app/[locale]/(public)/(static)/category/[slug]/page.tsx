import { setRequestLocale } from "next-intl/server"
import { getDefaultWorkspace } from "@/lib/workspace"
import { resolveRequestLocale } from "@/lib/request-locale"
import { CategoryView } from "@/components/public/category-view"

type CategoryPageProps = {
  params: Promise<{ locale: string; slug: string }>
}

// 分类页首次访问时按需生成并缓存（不在构建期枚举全部分类）
export default async function CategoryPage({ params }: CategoryPageProps) {
  const { locale, slug } = await params
  setRequestLocale(await resolveRequestLocale(locale))
  const workspace = await getDefaultWorkspace()
  return <CategoryView workspace={workspace} slug={slug} />
}
