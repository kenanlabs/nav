import { prisma, ciContains } from "./prisma"
import type { WorkspaceItem } from "./prisma"
import { isNextDynamicError } from "./next-errors"
import { getIconSprite, setSpriteUpdateListener } from "./icon-sprite"
import { notifyPublicPagesChanged } from "./revalidate"
import { isPluginEnabled } from "./plugins/runtime"
import { getDisplaySettingsRecord, getSystemSettingsRecord } from "./settings"
import type { SpriteCell, SpriteView } from "@/types/icon-sprite"

// 前台公共读函数（非 "use server"）：工作区由调用方显式传入，内部不读请求。
// 请求内解析工作区的 Server Action 版本在 lib/actions.ts 中委托到这里；
// 静态渲染的页面直接传默认工作区，按域名绑定的工作区页面传当前请求解析出的工作区

// 雪碧图在后台生成，完成后让已缓存的前台页面失效（经同进程内部接口，见 lib/revalidate.ts）。
// 注册放在这里而不是 instrumentation.ts：后者会被编译进 edge bundle，无法引用 node 模块
setSpriteUpdateListener(() => {
  void notifyPublicPagesChanged()
})

async function getWorkspaceCategoryIds(workspaceId: string): Promise<string[]> {
  const cats = await prisma.category.findMany({
    where: { workspaceId },
    select: { id: true },
  })
  return cats.map((c: { id: string }) => c.id)
}

// 当前工作区的图标雪碧图。版本号按全量已发布站点计算，
// 各页面必须用同一口径取数，否则会触发重复重生成
async function getWorkspaceIconSprite(
  workspaceId: string
): Promise<{ view: SpriteView; cells: Record<string, SpriteCell | null> } | null> {
  try {
    const categoryIds = await getWorkspaceCategoryIds(workspaceId)
    const sites = await prisma.site.findMany({
      where: { isPublished: true, categoryId: { in: categoryIds } },
      select: { id: true, url: true, iconUrl: true },
      orderBy: { id: 'asc' },
    })
    return await getIconSprite(workspaceId, sites)
  } catch (error) {
    console.warn("Icon sprite unavailable, falling back to per-icon mode:", error)
    return null
  }
}

export async function getCategoriesForWorkspace(workspaceId: string) {
  try {
    const categories = await prisma.category.findMany({
      where: { workspaceId },
      orderBy: { order: 'asc' },
      // 显式投影：此结果直接序列化进首页 RSC payload，
      // 必须排除 detailContent 等大字段（详情弹窗按需经 getSiteDetail 拉取）
      select: {
        id: true,
        name: true,
        slug: true,
        icon: true,
        order: true,
        sites: {
          where: { isPublished: true },
          orderBy: [{ isPinned: 'desc' }, { order: 'asc' }],
          select: {
            id: true,
            name: true,
            url: true,
            description: true,
            iconUrl: true,
            categoryId: true,
            isPinned: true,
            isPublished: true,
            hasDetail: true,
            order: true,
            category: { select: { name: true } },
          },
        },
      },
    })
    const sprite = await getWorkspaceIconSprite(workspaceId)
    return {
      success: true,
      data: categories.map((category) => ({
        ...category,
        sites: category.sites.map((site) => ({
          ...site,
          iconCell: sprite?.cells[site.id],
        })),
      })),
      iconSprite: sprite?.view ?? null,
    }
  } catch (error) {
    if (isNextDynamicError(error)) throw error
    console.error("Error fetching categories:", error)
    return { success: false, error: "Failed to fetch categories" }
  }
}

export async function getCategoryBySlugForWorkspace(workspaceId: string, slug: string) {
  try {
    // slug 唯一性收敛到工作区内：同一 slug 可在不同工作区各自存在
    const category = await prisma.category.findFirst({
      where: { slug, workspaceId },
      // 显式投影：与 getCategories 同口径，避免 detailContent 进入列表 payload
      select: {
        id: true,
        name: true,
        slug: true,
        icon: true,
        order: true,
        sites: {
          where: { isPublished: true },
          orderBy: [{ isPinned: 'desc' }, { order: 'asc' }],
          select: {
            id: true,
            name: true,
            url: true,
            description: true,
            iconUrl: true,
            categoryId: true,
            isPinned: true,
            isPublished: true,
            hasDetail: true,
            order: true,
            category: { select: { name: true } },
          },
        },
      },
    })
    if (!category) {
      return { success: false, error: "Category not found" }
    }
    const sprite = await getWorkspaceIconSprite(workspaceId)
    return {
      success: true,
      data: {
        ...category,
        sites: category.sites.map((site) => ({
          ...site,
          iconCell: sprite?.cells[site.id],
        })),
      },
      iconSprite: sprite?.view ?? null,
    }
  } catch (error) {
    if (isNextDynamicError(error)) throw error
    console.error("Error fetching category:", error)
    return { success: false, error: "Failed to fetch category" }
  }
}

export async function getAllCategoriesForWorkspace(workspaceId: string) {
  try {
    const categories = await prisma.category.findMany({
      where: { workspaceId },
      orderBy: { order: 'asc' },
      // 仅顶栏/筛选所需的导航字段
      select: { id: true, name: true, slug: true, icon: true },
    })
    return { success: true, data: categories }
  } catch (error) {
    if (isNextDynamicError(error)) throw error
    console.error("Error fetching all categories:", error)
    return { success: false, error: "Failed to fetch categories" }
  }
}

export async function getSitesForWorkspace(workspaceId: string) {
  try {
    // 仅返回已发布站点，按指定工作区过滤（Site 经 Category 归属工作区）
    const categoryIds = await getWorkspaceCategoryIds(workspaceId)
    const sites = await prisma.site.findMany({
      where: { isPublished: true, categoryId: { in: categoryIds } },
      orderBy: [{ isPinned: 'desc' }, { order: 'asc' }],
      // 显式投影：仅搜索/卡片所需字段，排除 detailContent 等大字段
      select: {
        id: true,
        name: true,
        url: true,
        description: true,
        iconUrl: true,
        categoryId: true,
        isPublished: true,
        isPinned: true,
        hasDetail: true,
        order: true,
        category: { select: { name: true } },
      },
    })
    const sprite = await getWorkspaceIconSprite(workspaceId)
    return {
      success: true,
      data: sites.map((site) => ({
        ...site,
        iconCell: sprite?.cells[site.id],
      })),
      iconSprite: sprite?.view ?? null,
    }
  } catch (error) {
    if (isNextDynamicError(error)) throw error
    console.error("Error fetching sites:", error)
    return { success: false, error: "Failed to fetch sites" }
  }
}

export async function searchSitesForWorkspace(workspaceId: string, query: string) {
  try {
    // trim：避免 ?q=%20foo 以含前导空格的串做精确 contains 搜索
    const keyword = query.trim()
    if (!keyword) {
      return { success: true, data: [] }
    }

    const categoryIds = await getWorkspaceCategoryIds(workspaceId)
    const sites = await prisma.site.findMany({
      where: {
        AND: [
          { isPublished: true },
          { categoryId: { in: categoryIds } },
          {
            OR: [
              { name: ciContains(keyword) },
              { description: ciContains(keyword) },
              { url: ciContains(keyword) },
            ],
          },
        ],
      },
      orderBy: { order: 'asc' },
      // 显式投影：此结果会原样下发给浏览器，整行返回会泄露
      // submitterIp/submitterContact 并外带 detailContent 大字段，与 getSites 同口径
      select: {
        id: true,
        name: true,
        url: true,
        description: true,
        iconUrl: true,
        categoryId: true,
        isPublished: true,
        isPinned: true,
        hasDetail: true,
        order: true,
        category: { select: { name: true } },
      },
    })

    return { success: true, data: sites }
  } catch (error) {
    if (isNextDynamicError(error)) throw error
    console.error("Error searching sites:", error)
    return { success: false, error: "Failed to search sites" }
  }
}

// 前台展示配置：工作区覆盖项优先，未设置时回退全局 SystemSettings
export async function getDisplaySettingsForWorkspace(workspace: WorkspaceItem) {
  let settings: Record<string, unknown> = {}
  try {
    settings = ((await getDisplaySettingsRecord()) ?? {}) as Record<string, unknown>
  } catch (error) {
    if (isNextDynamicError(error)) throw error
    console.error("Error fetching display settings:", error)
  }
  const str = (v: unknown) => (typeof v === "string" ? v : undefined)
  const bool = (v: unknown) => (typeof v === "boolean" ? v : undefined)
  const num = (v: unknown) => (typeof v === "number" ? v : undefined)
  // 显式字段投影——此结果会经 Server Action 与公开接口下发给浏览器，
  // 绝不能整行返回（aboutContent/enabledPlugins/pluginConfigs 不外泄）
  return {
    siteName: workspace.siteName || str(settings.siteName),
    siteDescription: workspace.siteDescription || str(settings.siteDescription),
    siteLogo: workspace.siteLogo || (settings.siteLogo as string | null | undefined),
    favicon: workspace.favicon || (settings.favicon as string | null | undefined),
    pageSize: num(settings.pageSize),
    showFooter: bool(settings.showFooter),
    footerCopyright: str(settings.footerCopyright),
    footerLinks: Array.isArray(settings.footerLinks)
      ? (settings.footerLinks as Array<{ name: string; url: string }>)
      : undefined,
    showAdminLink: bool(settings.showAdminLink),
    showIcp: bool(settings.showIcp),
    icpNumber: (settings.icpNumber as string | null | undefined) ?? undefined,
    icpLink: (settings.icpLink as string | null | undefined) ?? undefined,
    githubUrl: (settings.githubUrl as string | null | undefined) ?? undefined,
    defaultLanguage: str(settings.defaultLanguage),
    enableAnimations: bool(settings.enableAnimations) ?? true,
    // 自定义代码为全局配置（不参与工作区覆盖），显式透传以保证类型可见；
    // 公开接口 /api/settings 会在装配层剔除这两个字段，不外泄给客户端
    customHeadCode: settings.customHeadCode as string | null | undefined,
    customBodyCode: settings.customBodyCode as string | null | undefined,
  }
}
// About 页数据：总开关取 about-page 内置插件的启用状态，
// 内容按工作区覆盖、空则回退全局。仅供 /about 页与 sitemap 服务端调用，
// 避免整篇 Markdown 进入公开设置接口

export async function getAboutPageForWorkspace(workspace: WorkspaceItem) {
  const [settingsRecord, aboutEnabled] = await Promise.all([
    getSystemSettingsRecord().catch(() => null),
    isPluginEnabled("about-page"),
  ])
  const settings = settingsRecord
  return {
    enabled: aboutEnabled,
    siteName:
      workspace.siteName || (settings?.siteName ?? "Conan Nav"),
    content: workspace.aboutContent || settings?.aboutContent || "",
  }
}