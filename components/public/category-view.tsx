import { notFound } from "next/navigation"
import { getTranslations } from "next-intl/server"
import { SearchableLayout } from "@/components/layout/searchable-layout"
import { SiteGridMarkup } from "@/components/layout/site-card-markup"
import { CategoryIconBadge } from "@/components/category-icon"
import { Badge } from "@/components/ui/badge"
import { getCachedDisplaySettingsFor } from "@/lib/workspace-render"
import {
  getAllCategoriesForWorkspace,
  getCategoryBySlugForWorkspace,
} from "@/lib/public-data"
import type { WorkspaceItem } from "@/lib/prisma"

interface CategoryViewProps {
  workspace: WorkspaceItem
  slug: string
}

// 分类页正文（静态层与租户层共用）：三路数据互不依赖，并行取数
export async function CategoryView({ workspace, slug }: CategoryViewProps) {
  const [categoryResult, allCategoriesResult, settings] = await Promise.all([
    getCategoryBySlugForWorkspace(workspace.id, slug),
    getAllCategoriesForWorkspace(workspace.id),
    getCachedDisplaySettingsFor(workspace),
  ])
  const { data: category, iconSprite } = categoryResult
  const { data: allCategories } = allCategoriesResult
  const t = await getTranslations("category")

  if (!category) {
    notFound()
  }

    return (
      <SearchableLayout
        allCategories={allCategories || []}
        siteName={settings?.siteName}
        currentCategory={slug}
        searchIndexUrl="/api/sites"
        iconSprite={iconSprite ?? undefined}
      >
      <div className="mb-6">
        <div className="flex items-center gap-3">
          {category.icon && (
            <CategoryIconBadge icon={category.icon} size="lg" />
          )}
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground/95">{category.name}</h1>
          {category.sites && category.sites.length > 0 && (
            <Badge variant="secondary" className="px-2 py-0 text-[11px] font-medium h-5 rounded-full">
              {t("siteCount", { count: category.sites.length })}
            </Badge>
          )}
        </div>
      </div>

      {category.sites && category.sites.length > 0 ? (
        <SiteGridMarkup sites={category.sites} categoryId={category.id} />
      ) : (
        <div className="flex min-h-[220px] flex-col items-center justify-center rounded-xl border border-dashed border-border/80 bg-muted/20 p-6 text-center">
          <p className="text-sm font-semibold text-foreground">{t("noSitesTitle")}</p>
          <p className="text-xs text-muted-foreground mt-1">
            {t("noSitesDesc")}
          </p>
        </div>
      )}
    </SearchableLayout>
  )
}
