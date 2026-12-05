import type { Metadata } from "next"
import { setRequestLocale } from "next-intl/server"
import { getCurrentWorkspace } from "@/lib/workspace"
import { resolveRequestLocale } from "@/lib/request-locale"
import {
  getCachedClientPluginsView,
  getCachedDisplaySettings,
  getPublicMetadata,
  getPublicSettings,
} from "@/lib/workspace-render"
import { PublicShell } from "@/components/public/public-shell"

// 租户层：绑定了非默认工作区的域名、以及工作区预览（?__workspace=）走这里。
// 内容随请求的域名变化，必须按请求渲染，不进入页面缓存。
// 目录名 %5Fhost 对应 URL 段 _host，只由 middleware 改写产生
export const dynamic = "force-dynamic"

type TenantLayoutProps = Readonly<{
  children: React.ReactNode
  params: Promise<{ locale: string }>
}>

export async function generateMetadata({ params }: TenantLayoutProps): Promise<Metadata> {
  setRequestLocale(await resolveRequestLocale((await params).locale))
  return getPublicMetadata(await getCachedDisplaySettings())
}

export default async function TenantLayout({ children, params }: TenantLayoutProps) {
  setRequestLocale(await resolveRequestLocale((await params).locale))
  const [workspace, settings, displaySettings] = await Promise.all([
    getCurrentWorkspace(),
    getPublicSettings(),
    getCachedDisplaySettings(),
  ])

  return (
    <PublicShell
      settings={settings}
      customHeadCode={displaySettings?.customHeadCode}
      customBodyCode={displaySettings?.customBodyCode}
      workspaceSlug={workspace.slug}
    >
      {children}
    </PublicShell>
  )
}
