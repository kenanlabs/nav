import type { CSSProperties } from "react"
import { getTranslations } from "next-intl/server"
import type { SpriteCell } from "@/types/icon-sprite"

// 站点卡片的服务端渲染标记。前台列表的卡片没有逐卡的客户端组件，
// 交互由页面级的客户端岛通过事件委托完成（见 site-card-interactions.tsx 与 site-order-island.tsx）。

export interface SiteCardItem {
  id: string
  name: string
  url: string
  description: string
  iconUrl: string | null
  isPinned?: boolean
  hasDetail?: boolean
  // 图标雪碧图中的网格位置；缺省或为 null 时走单独的图片或首字母
  iconCell?: SpriteCell | null
}

interface SiteCardLabels {
  copy: string
  edit: string
  noDescription: string
}

interface SiteCardMarkupProps {
  site: SiteCardItem
  index: number
  animate: boolean
  labels: SiteCardLabels
}

// 入场动画只给首屏内的前几张卡片做，并在它们之间错帧
const ENTRY_ANIMATION_LIMIT = 20

// 生成首字母图标
export function getInitial(name: string): string {
  const firstChar = name.trim().charAt(0)
  return firstChar ? firstChar.toUpperCase() : "?"
}

export function SiteCardMarkup({ site, index, animate, labels }: SiteCardMarkupProps) {
  const style: CSSProperties | undefined = animate ? { animationDelay: `${Math.min(index * 20, 240)}ms` } : undefined
  const initial = getInitial(site.name)
  const hasDescription = Boolean(site.description)

  return (
    <div
      data-flip-id={site.id}
      className={animate ? "nav-cell nav-cell-enter" : "nav-cell"}
      style={style}
    >
      <a
        href={site.url}
        target="_blank"
        rel="noopener noreferrer"
        draggable={false}
        className="nav-card"
        data-has-detail={site.hasDetail ? "" : undefined}
        data-tip={hasDescription ? site.description : labels.noDescription}
      >
        {site.iconCell ? (
          <span
            className="nav-icon nav-icon-sprite"
            style={{ "--cx": site.iconCell.x, "--cy": site.iconCell.y } as CSSProperties}
          />
        ) : site.iconUrl ? (
          // 自定义图标地址由浏览器直连；加载失败时客户端岛按 data-letter 换成首字母
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={site.iconUrl}
            alt=""
            width={36}
            height={36}
            loading="lazy"
            referrerPolicy="no-referrer"
            className="nav-icon nav-icon-img"
            data-letter={initial}
          />
        ) : (
          <span className="nav-icon nav-letter">{initial}</span>
        )}
        <h3 className="nav-title">
          {site.name}
          {site.isPinned && (
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="currentColor"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="nav-pin"
              aria-hidden="true"
            >
              <path d="M12 17v5" />
              <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1z" />
            </svg>
          )}
        </h3>
        {hasDescription ? (
          <p className="nav-desc">{site.description}</p>
        ) : (
          <p className="nav-desc nav-desc-empty">{labels.noDescription}</p>
        )}
      </a>
      <button className="nav-copy" aria-label={labels.copy} />
      <button className="nav-edit" aria-label={labels.edit} />
    </div>
  )
}

interface SiteGridMarkupProps {
  sites: SiteCardItem[]
  // 传入分类 id 时启用本地拖拽排序：拖拽结果仅保存在浏览器 localStorage
  categoryId?: string
  draggable?: boolean
  // 是否参与首屏入场动画：每页只有最靠前的网格需要
  entryAnimation?: boolean
}

export async function SiteGridMarkup({ sites, categoryId, draggable = true, entryAnimation = true }: SiteGridMarkupProps) {
  const t = await getTranslations("siteCard")
  const labels: SiteCardLabels = {
    copy: t("copy"),
    edit: t("edit"),
    noDescription: t("noDescription"),
  }
  const canDrag = draggable && Boolean(categoryId) && sites.length > 1

  return (
    <div className="nav-grid-wrap">
      <div className="nav-grid" data-nav-grid={canDrag ? categoryId : undefined}>
        {sites.map((site, index) => (
          <SiteCardMarkup
            key={site.id}
            site={site}
            index={index}
            animate={entryAnimation && index < ENTRY_ANIMATION_LIMIT}
            labels={labels}
          />
        ))}
      </div>
    </div>
  )
}
