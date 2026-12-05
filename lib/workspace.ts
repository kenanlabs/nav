import { headers, cookies } from "next/headers"
import { prisma } from "./prisma"
import type { WorkspaceItem } from "./prisma"
import { isNextDynamicError } from "./next-errors"
import {
  ADMIN_WORKSPACE_COOKIE,
  WORKSPACE_HOST_HEADER,
  WORKSPACE_PREVIEW_HEADER,
  isValidWorkspaceSlug,
  normalizeHost,
} from "./workspace-host"

// middleware（Edge Runtime）只能引用纯函数，主机名与 slug 的解析已抽到 lib/workspace-host.ts，
// 这里原样转出以保持既有引用不变
export {
  ADMIN_WORKSPACE_COOKIE,
  WORKSPACE_HOST_HEADER,
  WORKSPACE_PREVIEW_HEADER,
  isValidWorkspaceSlug,
  normalizeHost,
}

// 内存兜底工作区：迁移未执行 / 数据库异常时保证站点可用
export const FALLBACK_WORKSPACE: WorkspaceItem = {
  id: "ws-default",
  slug: "default",
  name: "默认工作区",
  description: null,
  siteName: null,
  siteDescription: null,
  siteLogo: null,
  favicon: null,
  aboutContent: null,
  isDefault: true,
  isPublished: true,
  order: 0,
  domains: [],
  createdAt: new Date(),
  updatedAt: new Date(),
}

// 默认工作区：不读请求，供静态渲染、构建期与内部任务使用
export async function getDefaultWorkspace(): Promise<WorkspaceItem> {
  try {
    const def = await prisma.workspace.findFirst({ where: { isDefault: true } })
    if (def) return def
    return FALLBACK_WORKSPACE
  } catch (error) {
    console.warn("Default workspace resolution failed, falling back to default:", error)
    return FALLBACK_WORKSPACE
  }
}

/**
 * 解析当前请求的工作区（前台 / 公开 API 通用）。
 * 优先级：开发模式预览 slug > 域名绑定 > 默认工作区 > 内存兜底。
 * 未发布工作区与未命中域名同样回退默认工作区。
 * 注意：不使用 React cache()——生产模式下 Server Action 调用间存在
 * 缓存泄漏（跨请求复用同一次解析结果），这里每次直接查库；
 * Domain/Workspace 均为唯一索引查询，成本可忽略。
 */
export async function getCurrentWorkspace(): Promise<WorkspaceItem> {
  try {
    const h = await headers()

    // 开发/预览模式的 ?__workspace=slug（middleware 已按环境校验后注入）
    const previewSlug = h.get(WORKSPACE_PREVIEW_HEADER)
    if (previewSlug && isValidWorkspaceSlug(previewSlug)) {
      const ws = await prisma.workspace.findUnique({
        where: { slug: previewSlug },
      })
      if (ws && ws.isPublished) return ws
    }

    // 域名精确匹配
    // x-workspace-host 由 middleware 注入；sitemap/robots 等未经过
    // middleware 的元数据路由直接读原始请求头兜底
    const host = normalizeHost(
      h.get(WORKSPACE_HOST_HEADER) ||
        h.get("x-forwarded-host")?.split(",")[0]?.trim() ||
        h.get("host") ||
        ""
    )
    if (host) {
      const domain = await prisma.domain.findUnique({
        where: { host },
      })
      if (domain) {
        const ws = await prisma.workspace.findUnique({
          where: { id: domain.workspaceId },
        })
        if (ws && ws.isPublished) return ws
      }
    }

    // 默认工作区
    const def = await prisma.workspace.findFirst({
      where: { isDefault: true },
    })
    if (def) return def

    return FALLBACK_WORKSPACE
  } catch (error) {
    // 构建期静态渲染尝试（headers() 不可用）时必须把该错误抛还给 Next，
    // 由框架将路由标记为动态渲染；吞掉会导致页面被静态化并固化默认工作区
    if (isNextDynamicError(error)) {
      throw error
    }
    console.warn("Workspace resolution failed, falling back to default:", error)
    return FALLBACK_WORKSPACE
  }
}

/**
 * 解析管理后台当前选中的工作区（读取 admin_workspace_id Cookie）。
 * 后台允许操作未发布工作区；Cookie 失效时回退默认工作区。
 * 与 getCurrentWorkspace 相同理由：直接查库，不使用 React cache()。
 */
export async function getAdminWorkspace(): Promise<WorkspaceItem> {
  try {
    const store = await cookies()
    const selectedId = store.get(ADMIN_WORKSPACE_COOKIE)?.value
    if (selectedId) {
      const ws = await prisma.workspace.findUnique({
        where: { id: selectedId },
      })
      if (ws) return ws
    }

    // 若未显式设置后台工作区 Cookie，优先匹配当前请求的工作区（支持前台直编站点归属校验）
    const current = await getCurrentWorkspace()
    if (current && current.id !== FALLBACK_WORKSPACE.id) {
      return current
    }

    const def = await prisma.workspace.findFirst({
      where: { isDefault: true },
    })
    if (def) return def

    return FALLBACK_WORKSPACE
  } catch (error) {
    if (isNextDynamicError(error)) {
      throw error
    }
    console.warn("Admin workspace resolution failed:", error)
    return FALLBACK_WORKSPACE
  }
}
