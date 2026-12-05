import { cache } from "react"
import type { Metadata } from "next"
import { getTranslations } from "next-intl/server"
import { getCurrentWorkspace } from "./workspace"
import type { WorkspaceItem } from "./prisma"
import { getDisplaySettings } from "./actions"
import { getDisplaySettingsForWorkspace } from "./public-data"
import { getClientPluginsView } from "./plugins/server"
import { buildPublicSettings, type PublicSettings } from "./client-settings"

// 渲染路径专用的请求级缓存（React cache()）：根布局 metadata/body、public layout、
// 页面各自都会解析工作区与展示设置，一屏渲染重复查库 5 次。
// cache() 按「单次请求渲染」作用域记忆，Server Action 路径禁用——
// 那里的调用跨请求复用会读到过期的工作区上下文（见 lib/workspace.ts 的既有注释），
// 因此本模块只允许 layout/page 等 RSC 渲染调用点使用。

export const getCachedCurrentWorkspace = cache(getCurrentWorkspace)

export const getCachedDisplaySettings = cache(getDisplaySettings)

// 按工作区取展示设置：同一次渲染内布局与页面重复取用时只查一次
export const getCachedDisplaySettingsFor = cache(async (workspace: WorkspaceItem) =>
  getDisplaySettingsForWorkspace(workspace)
)

export const getCachedClientPluginsView = cache(getClientPluginsView)

export async function getPublicSettings(): Promise<PublicSettings> {
  const [merged, plugins] = await Promise.all([
    getCachedDisplaySettings(),
    getCachedClientPluginsView(),
  ])
  return buildPublicSettings(merged as Record<string, unknown>, plugins)
}

export async function getPublicSettingsFor(workspace: WorkspaceItem): Promise<PublicSettings> {
  const [merged, plugins] = await Promise.all([
    getCachedDisplaySettingsFor(workspace),
    getCachedClientPluginsView(),
  ])
  return buildPublicSettings(merged as Record<string, unknown>, plugins)
}

type DisplaySettings = Awaited<ReturnType<typeof getDisplaySettingsForWorkspace>>

export async function getPublicMetadata(settings: DisplaySettings | undefined): Promise<Metadata> {
  const t = await getTranslations("metadata")
  return {
    // 展示配置按工作区覆盖
    title: settings?.siteName || "Conan Nav",
    description: settings?.siteDescription || t("descriptionFallback"),
    icons: {
      icon: settings?.favicon || "/favicon.ico",
      apple: settings?.favicon || "/apple-touch-icon.png",
    },
  }
}
