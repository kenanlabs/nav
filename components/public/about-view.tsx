import { notFound } from "next/navigation"
import { getTranslations } from "next-intl/server"
import { SearchableLayout } from "@/components/layout/searchable-layout"
import { MarkdownContent } from "@/components/markdown-content"
import { getAllCategoriesForWorkspace, getAboutPageForWorkspace } from "@/lib/public-data"
import type { WorkspaceItem } from "@/lib/prisma"

// About 页正文（静态层与租户层共用）
export async function AboutView({ workspace }: { workspace: WorkspaceItem }) {
  const [about, { data: allCategories }, t] = await Promise.all([
    getAboutPageForWorkspace(workspace),
    getAllCategoriesForWorkspace(workspace.id),
    getTranslations("about"),
  ])

  // 未启用或无内容（且无全局默认内容）时不渲染空页面
  if (!about.enabled || !about.content) {
    notFound()
  }

  return (
    <SearchableLayout
      allCategories={allCategories || []}
      siteName={about.siteName}
      searchIndexUrl="/api/sites"
    >
      <div className="mx-auto max-w-3xl">
        <div className="mb-6">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground/95">
            {t("title")}
          </h1>
        </div>
        <div className="rounded-xl border border-border/60 bg-card p-4 sm:p-6">
          <MarkdownContent content={about.content} />
        </div>
      </div>
    </SearchableLayout>
  )
}
