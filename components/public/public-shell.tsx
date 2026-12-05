import type { ReactNode } from "react"
import type { WorkspaceItem } from "@/lib/prisma"
import type { PublicSettings } from "@/lib/client-settings"
import { ClientPluginsProvider } from "@/lib/plugins/client"
import { PublicSettingsProvider } from "@/components/layout/public-settings-provider"

interface PublicShellProps {
  settings: PublicSettings
  // 管理员自定义代码（工作区覆盖后的最终值），仅前台导航页注入
  customHeadCode?: string | null
  customBodyCode?: string | null
  workspaceSlug: string
  children: ReactNode
}

// 前台公共布局的外壳（静态层与租户层共用）：设置与插件状态随服务端渲染直出。
// 管理员自定义代码只注入前台导航页（首页/分类/搜索/关于），管理后台不注入——
// 统计与挂件脚本只需要对访客生效，混入后台页面对账时易污染数据。
export function PublicShell({
  settings,
  customHeadCode,
  customBodyCode,
  workspaceSlug,
  children,
}: PublicShellProps) {
  return (
    <PublicSettingsProvider initialSettings={settings}>
      <ClientPluginsProvider initialPlugins={settings.plugins}>
        {/* 当前请求渲染的工作区标识（机器可读），供管理后台域名反向探测比对 */}
        <meta name="workspace" content={workspaceSlug} />
        {/* 管理员自定义代码（头部）：SSR 直出，页面加载早期执行（统计/验证脚本/自定义样式）。
            容器无视觉样式；script 经 HTML 解析执行，style/meta 等标签同样按文档流生效。
            suppressHydrationWarning：浏览器会把 style 属性等经 CSSOM 规范化（如冒号后补空格），
            读回的 innerHTML 与注入源串不一致，React 19 的水合属性对比会误报 mismatch */}
        {customHeadCode && (
          <div
            style={{ display: "none" }}
            suppressHydrationWarning
            dangerouslySetInnerHTML={{ __html: customHeadCode }}
          />
        )}
        {children}
        {/* 管理员自定义代码（尾部）：SSR 直出于前台内容结尾，适合页面特效、
            第三方挂件、客服代码等不影响首屏的自定义内容；容器保持可见，
            静态标签（iframe/挂件 DOM）可直接渲染；suppressHydrationWarning 同上 */}
        {customBodyCode && (
          <div
            suppressHydrationWarning
            dangerouslySetInnerHTML={{ __html: customBodyCode }}
          />
        )}
      </ClientPluginsProvider>
    </PublicSettingsProvider>
  )
}
