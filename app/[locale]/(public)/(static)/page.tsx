import { setRequestLocale } from "next-intl/server"
import { getDefaultWorkspace } from "@/lib/workspace"
import { resolveRequestLocale } from "@/lib/request-locale"
import { HomeView } from "@/components/public/home-view"

// 缓存配置继承自 (public)/layout.tsx：按语言变体静态缓存，内容变更时由
// revalidatePublicPages 按需失效
export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale(await resolveRequestLocale((await params).locale))
  const workspace = await getDefaultWorkspace()
  return <HomeView workspace={workspace} />
}
