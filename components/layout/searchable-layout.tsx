"use client"

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react"
import { usePathname } from "next/navigation"
import dynamic from "next/dynamic"
import { useTranslations } from "next-intl"
import { ScrollHeader } from "./scroll-header"
import { Footer } from "./footer"
import { SiteGrid } from "./site-grid"
import { BackToTop } from "./back-to-top"
import { SiteDetailProvider } from "./site-detail-provider"
import { useCardDensity } from "@/hooks/use-card-density"
import { Badge } from "@/components/ui/badge"
import { TooltipProvider } from "@/components/ui/tooltip"
import {
  PluginSlot,
  useHomeSideActive,
} from "@/lib/plugins/client"
import { SiteCardInteractions } from "./site-card-interactions"
import { SiteOrderIsland } from "./site-order-island"
import type { OverviewData } from "./overview-view"
import type { SpriteCell, SpriteView } from "@/types/icon-sprite"

// 图鉴视图只在切到该模式时加载，不进首屏 bundle
const OverviewView = dynamic(
  () => import("./overview-view").then((m) => m.OverviewView),
  { ssr: false }
)

interface Site {
  id: string
  name: string
  url: string
  description: string
  iconUrl: string | null
  isPinned?: boolean
  hasDetail?: boolean
  categoryId?: string
  iconCell?: SpriteCell | null
  category?: {
    name: string
  } | null
}

interface SearchableLayoutProps {
  allCategories: Array<{
    id: string
    name: string
    slug: string
    icon?: string | null
  }>
  siteName?: string
  currentCategory?: string
  useAnchorLinks?: boolean
  // 搜索与图鉴视图的数据源（返回当前工作区的已发布站点）：
  // 首次搜索或切到图鉴时才拉取，站点清单不随首屏 HTML 下发
  searchIndexUrl?: string
  // 图鉴视图的站点信息：仅首页传入，图鉴模式随之只在首页生效
  overview?: {
    siteName: string
    siteDescription?: string
    footerCopyright?: string
  }
  // 图标雪碧图：在容器上注入 CSS 变量，服务端渲染的卡片图标按网格位置取图
  iconSprite?: SpriteView | null
  children: React.ReactNode
}

// 请求失败返回 null，与「工作区确实没有站点」的空数组区分开
async function fetchSiteIndex(url: string): Promise<Site[] | null> {
  try {
    const res = await fetch(url, { headers: { Accept: "application/json" } })
    if (!res.ok) return null
    const data: unknown = await res.json()
    const sites = (data as { sites?: unknown } | null)?.sites
    return Array.isArray(sites) ? (sites as Site[]) : null
  } catch {
    return null
  }
}

export function SearchableLayout({
  allCategories,
  siteName,
  currentCategory,
  useAnchorLinks,
  searchIndexUrl,
  overview,
  iconSprite,
  children,
}: SearchableLayoutProps) {
  const [searchQuery, setSearchQuery] = useState("")
  // homeSide 插件（如今日诗词）启用时，为右侧浮动卡片预留稳定槽位
  const homeSideActive = useHomeSideActive()
  const { isOverview } = useCardDensity()
  const t = useTranslations("search")

  // usePathname 随客户端导航自动更新；旧的 window.location.pathname 方案
  // 导航后不更新，会导致非首页的锚点链接判断失效
  const pathname = usePathname()
  const anchorLinks = useAnchorLinks ?? pathname === "/"

  const isSearching = searchQuery.trim().length > 0
  // 图鉴模式只替换首页正文；搜索结果仍使用标准卡片网格
  const overviewActive = Boolean(overview) && isOverview
  // 侧栏槽位宽度只跟随站长级插件开关；用户级显隐只切换浮动卡片，
  // 不改变网站网格宽度，避免读取 localStorage 后首屏再次重排
  const hasHomeSideSpace = homeSideActive && !overviewActive

  // 站点清单按需加载：同一页面内只请求一次；请求失败则丢弃，下一次触发时重试
  const [siteIndex, setSiteIndex] = useState<Site[] | null>(null)
  const indexRequest = useRef<Promise<Site[] | null> | null>(null)
  const ensureIndex = useCallback((): Promise<Site[] | null> => {
    if (!searchIndexUrl) return Promise.resolve([])
    indexRequest.current ??= fetchSiteIndex(searchIndexUrl)
    return indexRequest.current
  }, [searchIndexUrl])

  useEffect(() => {
    if (siteIndex !== null || (!isSearching && !overviewActive)) return
    let cancelled = false
    ensureIndex().then((sites) => {
      if (cancelled) return
      if (sites === null) {
        indexRequest.current = null
        return
      }
      setSiteIndex(sites)
    })
    return () => {
      cancelled = true
    }
  }, [siteIndex, isSearching, overviewActive, ensureIndex])

  const flatSites = useMemo(() => siteIndex ?? [], [siteIndex])
  // 清单还没拿到（请求中或失败）：搜索区保持加载态，不显示「未找到」
  const indexPending = siteIndex === null && Boolean(searchIndexUrl)

  // pinyin-pro 含全量词典（约 1MB），且为全站逐条计算拼音有明显 CPU 开销：
  // 只在用户开始搜索时懒加载引擎并计算映射，首屏不加载、不计算
  const [pinyinModule, setPinyinModule] = useState<typeof import("pinyin-pro") | null>(null)
  useEffect(() => {
    if (!isSearching || pinyinModule) return
    let cancelled = false
    import("pinyin-pro").then(mod => {
      if (!cancelled) setPinyinModule(mod)
    })
    return () => {
      cancelled = true
    }
  }, [isSearching, pinyinModule])

  const pinyinMap = useMemo(() => {
    const map = new Map<string, { namePinyin: string; descPinyin: string }>()
    if (!pinyinModule) return map
    const { pinyin } = pinyinModule
    for (const site of flatSites) {
      map.set(site.id, {
        namePinyin: pinyin(site.name, { toneType: "none", type: "array" }).join("").toLowerCase(),
        descPinyin: pinyin(site.description, { toneType: "none", type: "array" }).join("").toLowerCase(),
      })
    }
    return map
  }, [flatSites, pinyinModule])

  const filteredSites = useMemo(() => {
    if (!searchQuery.trim()) return []

    const query = searchQuery.toLowerCase()
    return flatSites.filter(site => {
      // 原文匹配
      if (
        site.name.toLowerCase().includes(query) ||
        site.description.toLowerCase().includes(query) ||
        site.url.toLowerCase().includes(query)
      ) {
        return true
      }
      // 拼音匹配
      const py = pinyinMap.get(site.id)
      if (py) {
        if (py.namePinyin.includes(query) || py.descPinyin.includes(query)) {
          return true
        }
      }
      return false
    })
  }, [searchQuery, flatSites, pinyinMap])

  const overviewData = useMemo<OverviewData | null>(() => {
    if (!overview || siteIndex === null) return null
    const byCategory = new Map<string, OverviewData["categories"][number]>()
    const entryOf = (categoryId: string, name: string) => {
      let entry = byCategory.get(categoryId)
      if (!entry) {
        entry = { id: categoryId, name, sites: [] }
        byCategory.set(categoryId, entry)
      }
      return entry
    }
    for (const site of siteIndex) {
      const categoryId = site.categoryId ?? ""
      entryOf(categoryId, site.category?.name ?? categoryId).sites.push({
        id: site.id,
        name: site.name,
        url: site.url,
        iconUrl: site.iconUrl,
        iconCell: site.iconCell,
      })
    }
    // 分类按后台配置的顺序排列，站点清单里出现但不在导航中的分类排在最后
    const ordered = allCategories
      .map((category) => byCategory.get(category.id))
      .filter((entry): entry is NonNullable<typeof entry> => entry !== undefined)
    const known = new Set(allCategories.map((category) => category.id))
    const rest = [...byCategory.values()].filter((entry) => !known.has(entry.id))
    return {
      siteName: overview.siteName,
      siteDescription: overview.siteDescription,
      footerCopyright: overview.footerCopyright,
      categories: [...ordered, ...rest],
    }
  }, [overview, siteIndex, allCategories])

  // 雪碧图地址写在容器上，各卡片的图标只带网格坐标
  const gridStyle = (iconSprite
    ? ({
        "--sprite": `url("${iconSprite.url}")`,
        "--sprite-rows": iconSprite.rows,
      } as CSSProperties)
    : undefined)

  return (
    <SiteDetailProvider>
      {/* 全网格共享一个 TooltipProvider：SiteCard 每卡自包 Provider 在大网格下
          会创建数百个 Radix Provider 树，挂载耗时与内存都不可观 */}
      <TooltipProvider delayDuration={150}>
      <div
        className="min-h-screen flex flex-col"
        data-view={overviewActive ? "overview" : undefined}
        style={gridStyle}
      >
      <ScrollHeader
        categories={allCategories}
        siteName={siteName}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        currentCategory={currentCategory}
        useAnchorLinks={anchorLinks}
        overviewEnabled={Boolean(overview)}
        spriteIcons={Boolean(iconSprite)}
      />

      <main className="flex-1 px-4 sm:px-6 lg:px-8 py-8">
        <div className="mx-auto max-w-[1600px] w-full">
          {/* 插件 homeSide 槽位 - 固定在右上角（如今日诗词卡片） */}
          {!overviewActive && <PluginSlot position="homeSide" />}

          {/* 内容区域：为右侧侧栏插件预留空间 */}
          <div className={hasHomeSideSpace ? "lg:pr-36 lg:pl-2" : "lg:pl-2"}>
            {overviewActive && overviewData && (
              // 图鉴模式：首页正文整体替换为分享卡片样式的站点全览
              <OverviewView data={overviewData} />
            )}

            {!overviewActive && isSearching && (
              // 搜索结果
              <div className="animate-fade-in">
                <div className="mb-6 flex flex-wrap items-center gap-2 sm:gap-3">
                  <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">{t("resultsTitle")}</h1>
                  {!indexPending && (
                    <Badge variant="secondary" className="px-2 py-0.5 text-xs font-medium animate-scale-in">
                      {t("found", { count: filteredSites.length })}
                    </Badge>
                  )}
                  <p className="text-sm text-muted-foreground">
                    {t("keywordLabel")}<span className="font-semibold text-foreground">{t("quoted", { query: searchQuery })}</span>
                  </p>
                </div>

                {!indexPending && filteredSites.length === 0 ? (
                  <div className="flex min-h-[360px] flex-col items-center justify-center rounded-xl border border-dashed border-border/80 bg-muted/20 p-8 text-center animate-scale-in">
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted text-muted-foreground mb-4">
                      <svg
                        className="h-6 w-6"
                        xmlns="http://www.w3.org/2000/svg"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M9.172 16.172a4 4 0 015.656 0M9 10h.01M15 10.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                        />
                      </svg>
                    </div>
                    <p className="text-base font-semibold text-foreground">{t("notFoundTitle")}</p>
                    <p className="text-xs text-muted-foreground mt-1 max-w-sm">
                      {t("notFoundDesc", { query: searchQuery })}
                    </p>
                  </div>
                ) : (
                  <SiteGrid sites={filteredSites} />
                )}
              </div>
            )}

            {/* 页面内容（由父组件传入，服务端渲染）。搜索与图鉴模式下仅隐藏不卸载：
                切回后无需重新生成，本地拖拽排序也不会丢失 */}
            <div className={`nav-content${isSearching && !overviewActive ? " hidden" : ""}`}>
              {children}
            </div>
            <SiteCardInteractions />
            <SiteOrderIsland />
          </div>

          {!overviewActive && <BackToTop />}
        </div>
      </main>

      {!overviewActive && <Footer />}
      </div>
      </TooltipProvider>
    </SiteDetailProvider>
  )
}
