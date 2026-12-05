"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import dynamic from "next/dynamic"
import { useRouter } from "next/navigation"
import { useTranslations } from "next-intl"
import { toast } from "sonner"
import { getSiteById } from "@/lib/actions"
import { useAdminAuth } from "@/components/auth/admin-auth-provider"
import { useSiteDetail } from "@/components/layout/site-detail-provider"
// 装配层：详情弹窗 UI 归属 site-detail 内置插件，显隐由插件状态经 provider 壳控制
import { SiteDetailDialog } from "@/plugins/site-detail/site-detail-dialog"

const SiteFormDialog = dynamic(
  () => import("@/components/admin/site-form-dialog").then((m) => m.SiteFormDialog),
  { ssr: false }
)

interface DetailSite {
  id: string
  name: string
  url: string
  iconUrl: string | null
}

interface EditableSite {
  id: string
  name: string
  url: string
  description: string
  iconUrl: string | null
  categoryId: string
  isPublished: boolean
  isPinned?: boolean
}

// 复制按钮显示对勾的时长
const COPIED_RESET_MS = 1800

function cellOf(target: EventTarget | null): HTMLElement | null {
  return (target as HTMLElement | null)?.closest?.(".nav-cell") ?? null
}

function hit(target: EventTarget | null, selector: string): boolean {
  return Boolean((target as HTMLElement | null)?.closest?.(selector))
}

// 站点卡片的交互岛：整页只有一个实例，通过事件委托处理所有服务端渲染的卡片。
// 详情弹窗与后台编辑弹窗都是单例，不再每张卡片各挂载一份
export function SiteCardInteractions() {
  const router = useRouter()
  const t = useTranslations("siteCard")
  const { enableSiteDetail } = useSiteDetail()
  const { isAdmin } = useAdminAuth()
  // 事件处理器在闭包里读取最新的开关状态，避免每次变化都重新绑定
  const detailEnabled = useRef(enableSiteDetail)
  const adminRole = useRef(isAdmin)
  useEffect(() => {
    detailEnabled.current = enableSiteDetail
  }, [enableSiteDetail])
  useEffect(() => {
    adminRole.current = isAdmin
  }, [isAdmin])

  // 弹窗常挂载、open 受控：条件卸载会砍掉关闭动画并瞬间解除滚动锁定
  const [detailSite, setDetailSite] = useState<DetailSite | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const [editSite, setEditSite] = useState<EditableSite | null>(null)
  const [editOpen, setEditOpen] = useState(false)

  const onClick = useCallback(
    async (event: MouseEvent) => {
      const cell = cellOf(event.target)
      const siteId = cell?.dataset.flipId
      const link = cell?.querySelector<HTMLAnchorElement>("a.nav-card")
      if (!cell || !siteId || !link) return

      if (hit(event.target, "button.nav-copy")) {
        event.preventDefault()
        const button = cell.querySelector("button.nav-copy")
        try {
          // 非 HTTPS 非 localhost 环境 navigator.clipboard 为 undefined
          await navigator.clipboard.writeText(link.href)
          toast.success(t("copied"))
          if (button) {
            button.classList.add("nav-copied")
            window.setTimeout(() => button.classList.remove("nav-copied"), COPIED_RESET_MS)
          }
        } catch {
          toast.error(t("copyFailed"))
        }
        return
      }

      if (hit(event.target, "button.nav-edit")) {
        event.preventDefault()
        if (!adminRole.current) return
        // 站点完整资料只在点击时读取：卡片标记里不携带编辑表单需要的全部字段
        const result = await getSiteById(siteId)
        if (!result.success || !result.data) return
        const site = result.data
        setEditSite({
          id: site.id,
          name: site.name,
          url: site.url,
          description: site.description,
          iconUrl: site.iconUrl,
          categoryId: site.categoryId,
          isPublished: site.isPublished,
          isPinned: site.isPinned,
        })
        setEditOpen(true)
        return
      }

      if (!hit(event.target, "a.nav-card")) return

      if (detailEnabled.current && link.hasAttribute("data-has-detail")) {
        // 弹窗模式：拦截默认导航，改为打开详情弹窗
        event.preventDefault()
        setDetailSite({
          id: siteId,
          name: link.querySelector(".nav-title")?.textContent ?? "",
          url: link.href,
          // 卡片用单独图片时沿用其地址；取自雪碧图的图标交给弹窗按域名自行解析
          iconUrl: cell.querySelector("img.nav-icon-img")?.getAttribute("src") ?? null,
        })
        setDetailOpen(true)
      } else if (navigator.sendBeacon) {
        const data = JSON.stringify({ siteId })
        navigator.sendBeacon("/api/visit", new Blob([data], { type: "application/json" }))
      }
    },
    [t]
  )

  // 自定义图标加载失败：换成首字母占位（error 事件不冒泡，用捕获阶段委托）
  const onImageError = useCallback((event: Event) => {
    const img = event.target
    if (!(img instanceof HTMLImageElement) || !img.classList.contains("nav-icon-img")) return
    const letter = document.createElement("span")
    letter.className = "nav-icon nav-letter"
    letter.setAttribute("aria-hidden", "true")
    letter.textContent = img.dataset.letter || "?"
    img.replaceWith(letter)
  }, [])

  useEffect(() => {
    document.addEventListener("click", onClick)
    document.addEventListener("error", onImageError, true)
    return () => {
      document.removeEventListener("click", onClick)
      document.removeEventListener("error", onImageError, true)
    }
  }, [onClick, onImageError])

  return (
    <>
      {detailSite && (
        <SiteDetailDialog
          site={detailSite}
          open={detailOpen}
          onOpenChange={setDetailOpen}
        />
      )}
      {isAdmin && editSite && (
        <SiteFormDialog
          open={editOpen}
          onOpenChange={setEditOpen}
          site={editSite}
          mode="edit"
          onSuccess={() => {
            router.refresh()
          }}
        />
      )}
    </>
  )
}
