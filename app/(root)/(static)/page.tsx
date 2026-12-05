import { setRequestLocale } from "next-intl/server"
import { getDefaultWorkspace } from "@/lib/workspace"
import { resolveRequestLocale } from "@/lib/request-locale"
import { HomeView } from "@/components/public/home-view"

// 缓存配置继承自 (root)/(static)/layout.tsx：按需生成后缓存，内容变更时由 revalidatePublicPages 失效
export default async function HomePage() {
  setRequestLocale(await resolveRequestLocale(undefined))
  const workspace = await getDefaultWorkspace()
  return <HomeView workspace={workspace} />
}
