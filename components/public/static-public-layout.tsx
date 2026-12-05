import type { ReactNode } from "react"
import type { Metadata } from "next"
import { setRequestLocale } from "next-intl/server"
import { getDefaultWorkspace } from "@/lib/workspace"
import { resolveRequestLocale } from "@/lib/request-locale"
import {
  getCachedClientPluginsView,
  getCachedDisplaySettingsFor,
  getPublicMetadata,
} from "@/lib/workspace-render"
import { buildPublicSettings } from "@/lib/client-settings"
import { PublicShell } from "@/components/public/public-shell"

export interface StaticPublicLayoutProps {
  children: ReactNode
  // 语言段；根路径下的真实路由没有语言段，传 undefined 即跟随系统默认语言
  localeSegment: string | undefined
}

// 静态层公共布局：未绑定自定义工作区的域名（即绝大多数部署）走这里，内容始终是默认工作区。
// 对外 URL 不含语言段；页面按语言变体缓存（根路径变体 + /{locale} 变体）。
// 路由文件需各自声明 dynamic = "force-static" 与 revalidate（见使用方）
export async function StaticPublicLayout({ children, localeSegment }: StaticPublicLayoutProps) {
  setRequestLocale(await resolveRequestLocale(localeSegment))
  const workspace = await getDefaultWorkspace()
  const [displaySettings, plugins] = await Promise.all([
    getCachedDisplaySettingsFor(workspace),
    getCachedClientPluginsView(),
  ])

  return (
    <PublicShell
      settings={buildPublicSettings(displaySettings, plugins)}
      customHeadCode={displaySettings?.customHeadCode}
      customBodyCode={displaySettings?.customBodyCode}
      workspaceSlug={workspace.slug}
    >
      {children}
    </PublicShell>
  )
}

// 元数据解析可能先于组件树执行，需要在本作用域内先设定语言
export async function staticPublicMetadata(localeSegment: string | undefined): Promise<Metadata> {
  setRequestLocale(await resolveRequestLocale(localeSegment))
  const settings = await getCachedDisplaySettingsFor(await getDefaultWorkspace())
  return getPublicMetadata(settings)
}
