import { getTranslations } from "next-intl/server"
import { SearchableLayout } from "@/components/layout/searchable-layout"
import { SiteGridMarkup } from "@/components/layout/site-card-markup"
import { CategoryIconBadge } from "@/components/category-icon"
import { Separator } from "@/components/ui/separator"
import { Badge } from "@/components/ui/badge"
import { getCachedDisplaySettingsFor } from "@/lib/workspace-render"
import { getCategoriesForWorkspace } from "@/lib/public-data"
import type { WorkspaceItem } from "@/lib/prisma"

// 首页正文（静态层与租户层共用）：工作区由调用方解析后传入
export async function HomeView({ workspace }: { workspace: WorkspaceItem }) {
  // 分类（含站点）与展示设置互不依赖，并行取数
  const [{ data: categories, iconSprite }, settings] = await Promise.all([
    getCategoriesForWorkspace(workspace.id),
    getCachedDisplaySettingsFor(workspace),
  ])
  const t = await getTranslations("home")

  // 顶栏导航数据直接从分类结果投影，避免再发起一份近重复的全量加载。
  // 搜索与图鉴视图的站点清单不在这里下发，由布局按需请求 /api/sites
  const allCategories = (categories || []).map(c => ({
    id: c.id,
    name: c.name,
    slug: c.slug,
    icon: c.icon,
  }))

    return (
      <SearchableLayout
        allCategories={allCategories || []}
        siteName={settings?.siteName}
        searchIndexUrl="/api/sites"
        overview={{
          siteName: settings?.siteName || "Conan Nav",
          siteDescription: settings?.siteDescription,
          footerCopyright: settings?.footerCopyright,
        }}
        iconSprite={iconSprite ?? undefined}
      >
      <div className="space-y-8">
        {/* 分类内容 */}
        {categories && categories.length > 0 ? (
          <>
            {categories.map((category, index) => (
            <section key={category.id} id={`category-${category.slug}`} className="scroll-mt-20">
              <div className="flex items-center justify-between mb-3.5">
                <div className="flex items-center gap-2.5">
                  {category.icon && (
                    <CategoryIconBadge icon={category.icon} size="md" />
                  )}
                  <h2 className="text-lg sm:text-xl font-bold tracking-tight text-foreground/95">{category.name}</h2>
                  {category.sites && category.sites.length > 0 && (
                    <Badge variant="secondary" className="px-1.5 py-0 text-[11px] font-medium h-5 rounded-full">
                      {category.sites.length}
                    </Badge>
                  )}
                </div>
              </div>

              {category.sites && category.sites.length > 0 ? (
                <SiteGridMarkup sites={category.sites} categoryId={category.id} entryAnimation={index === 0} />
              ) : (
                <div className="flex min-h-[100px] items-center justify-center rounded-xl border border-dashed border-border/80 bg-muted/20">
                  <p className="text-xs text-muted-foreground">{t("noSitesInCategory")}</p>
                </div>
              )}

              {index < categories.length - 1 && <Separator className="mt-8 opacity-60" />}
            </section>
          ))}
          </>
        ) : (
          <div className="flex min-h-[300px] flex-col items-center justify-center rounded-xl border border-dashed border-border/80 bg-muted/20 p-8">
            <p className="text-sm font-semibold text-foreground">{t("noCategoriesTitle")}</p>
            <p className="text-xs text-muted-foreground mt-1">
              {t("noCategoriesDesc")}
            </p>
          </div>
        )}
      </div>
    </SearchableLayout>
  )
}
