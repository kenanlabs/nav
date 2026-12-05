"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { useTranslations } from "next-intl"

const STORAGE_PREFIX = "nav-site-order:v1:"
// FLIP 位移过渡时长，与拖拽实时重排的节奏一致
const FLIP_DURATION_MS = 180

function storageKey(categoryId: string): string {
  return `${STORAGE_PREFIX}${categoryId}`
}

function readOrder(categoryId: string): string[] | null {
  try {
    const raw = window.localStorage.getItem(storageKey(categoryId))
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) && parsed.every((id) => typeof id === "string")
      ? parsed
      : null
  } catch {
    return null
  }
}

function writeOrder(categoryId: string, order: string[]): void {
  try {
    window.localStorage.setItem(storageKey(categoryId), JSON.stringify(order))
  } catch {
    // 隐私模式等写入失败时顺序仅在当前页面会话内生效
  }
}

function removeOrder(categoryId: string): void {
  try {
    window.localStorage.removeItem(storageKey(categoryId))
  } catch {
    // 忽略：状态已清空，界面回到默认顺序
  }
}

function cellsOf(grid: HTMLElement): HTMLElement[] {
  return Array.from(grid.children) as HTMLElement[]
}

function hasSavedOrder(grid: HTMLElement): boolean {
  const categoryId = grid.dataset.navGrid
  return Boolean(categoryId && readOrder(categoryId))
}

// FLIP：先记录各卡片位置，执行重排后按位置差做反向位移过渡（WAAPI）。
// 用 offsetLeft/offsetTop 度量布局位置，不受进行中的 transform 动画干扰
function reorderWithFlip(grid: HTMLElement, mutate: () => void): void {
  const before = new Map(
    cellsOf(grid).map((el) => [el, { left: el.offsetLeft, top: el.offsetTop }])
  )
  mutate()
  for (const el of cellsOf(grid)) {
    const prev = before.get(el)
    if (!prev) continue
    const dx = prev.left - el.offsetLeft
    const dy = prev.top - el.offsetTop
    if (dx === 0 && dy === 0) continue
    el.animate(
      [
        { transform: `translate(${dx}px, ${dy}px)` },
        { transform: "translate(0, 0)" },
      ],
      { duration: FLIP_DURATION_MS, easing: "cubic-bezier(0.2, 0, 0, 1)" }
    )
  }
}

// 卡片本地排序的交互岛：拖拽结果仅保存在浏览器 localStorage（按分类维度记忆），
// 换设备或清缓存后回到管理员设置的默认顺序。
// 卡片由服务端渲染，这里直接操作 DOM：挂载后按本地顺序重排，拖拽时实时移动节点。
// 服务端与客户端首帧都按默认顺序输出，水合安全
export function SiteOrderIsland() {
  const t = useTranslations("siteOrder")
  // 每个网格的默认顺序（服务端渲染顺序），「恢复默认排序」时据此还原
  const defaultOrder = useRef(new WeakMap<HTMLElement, string[]>())
  const dragged = useRef<HTMLElement | null>(null)
  const lastTarget = useRef<HTMLElement | null>(null)
  const customGridsRef = useRef<HTMLElement[]>([])
  const [customGrids, setCustomGrids] = useState<HTMLElement[]>([])

  const applySavedOrder = useCallback((grid: HTMLElement) => {
    if (!defaultOrder.current.has(grid)) {
      defaultOrder.current.set(grid, cellsOf(grid).map((el) => el.dataset.flipId ?? ""))
    }
    const categoryId = grid.dataset.navGrid
    if (!categoryId) return
    const saved = readOrder(categoryId)
    if (!saved) return
    const cells = cellsOf(grid)
    const known = new Set(saved)
    const byId = new Map(cells.map((el) => [el.dataset.flipId, el]))
    // 本地序列在前（剔除已不存在的站点），未覆盖的按默认顺序追加
    const ordered = saved
      .map((id) => byId.get(id))
      .filter((el): el is HTMLElement => el !== undefined)
    if (ordered.length === 0) return
    const rest = cells.filter((el) => !known.has(el.dataset.flipId ?? ""))
    for (const el of [...ordered, ...rest]) {
      grid.appendChild(el)
    }
  }, [])

  const syncCustomGrids = useCallback(() => {
    const next: HTMLElement[] = []
    document.querySelectorAll<HTMLElement>("[data-nav-grid]").forEach((grid) => {
      // 可拖拽标记由客户端补上：服务端输出的卡片标记里不带 draggable，减少重复字节
      for (const cell of cellsOf(grid)) {
        if (!cell.draggable) cell.draggable = true
      }
      if (!defaultOrder.current.has(grid)) {
        applySavedOrder(grid)
      }
      if (hasSavedOrder(grid)) next.push(grid)
    })
    const prev = customGridsRef.current
    if (prev.length === next.length && prev.every((grid, i) => grid === next[i])) return
    customGridsRef.current = next
    setCustomGrids(next)
  }, [applySavedOrder])

  useEffect(() => {
    syncCustomGrids()
    let frame = 0
    // 搜索等操作会卸载并重建服务端渲染的列表：出现新的网格时重新应用本地顺序
    const observer = new MutationObserver((mutations) => {
      if (!mutations.some((mutation) => mutation.addedNodes.length > 0)) return
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(syncCustomGrids)
    })
    observer.observe(document.body, { childList: true, subtree: true })
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [syncCustomGrids])

  useEffect(() => {
    const onDragStart = (event: DragEvent) => {
      const cell = (event.target as HTMLElement | null)?.closest<HTMLElement>(".nav-cell")
      if (!cell || cell.getAttribute("draggable") !== "true") return
      const grid = cell.parentElement
      if (!grid) return
      dragged.current = cell
      lastTarget.current = null
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = "move"
        // Firefox 需要 dataTransfer 有内容才允许发起拖拽
        event.dataTransfer.setData("text/plain", cell.dataset.flipId ?? "")
      }
      cell.setAttribute("data-dragging", "")
      grid.classList.add("nav-no-anim")
    }

    // 拖到其他卡片上时立即实时重排；悬停在同一张卡片上的重复事件直接跳过
    const onDragOver = (event: DragEvent) => {
      const dragging = dragged.current
      if (!dragging) return
      const grid = dragging.parentElement
      const target = (event.target as HTMLElement | null)?.closest<HTMLElement>(".nav-cell")
      if (!grid || !target || target === dragging || target.parentElement !== grid) return
      if (target === lastTarget.current) return
      event.preventDefault()
      lastTarget.current = target
      const cells = cellsOf(grid)
      const from = cells.indexOf(dragging)
      const to = cells.indexOf(target)
      if (from < 0 || to < 0) return
      reorderWithFlip(grid, () => {
        grid.insertBefore(dragging, to > from ? target.nextSibling : target)
      })
    }

    const onDrop = (event: DragEvent) => {
      if (dragged.current) event.preventDefault()
    }

    // 落定：无论在哪里松手（dragEnd 总会触发），把当前顺序写入 localStorage
    const onDragEnd = () => {
      const dragging = dragged.current
      dragged.current = null
      lastTarget.current = null
      if (!dragging) return
      const grid = dragging.parentElement
      dragging.removeAttribute("data-dragging")
      grid?.classList.remove("nav-no-anim")
      const categoryId = grid?.dataset.navGrid
      if (grid && categoryId) {
        writeOrder(categoryId, cellsOf(grid).map((el) => el.dataset.flipId ?? ""))
        if (!customGridsRef.current.includes(grid)) {
          customGridsRef.current = [...customGridsRef.current, grid]
          setCustomGrids(customGridsRef.current)
        }
      }
    }

    document.addEventListener("dragstart", onDragStart)
    document.addEventListener("dragover", onDragOver)
    document.addEventListener("drop", onDrop)
    document.addEventListener("dragend", onDragEnd)
    return () => {
      document.removeEventListener("dragstart", onDragStart)
      document.removeEventListener("dragover", onDragOver)
      document.removeEventListener("drop", onDrop)
      document.removeEventListener("dragend", onDragEnd)
    }
  }, [])

  const resetGrid = (grid: HTMLElement) => {
    const categoryId = grid.dataset.navGrid
    if (categoryId) removeOrder(categoryId)
    const original = defaultOrder.current.get(grid)
    if (original) {
      const byId = new Map(cellsOf(grid).map((el) => [el.dataset.flipId, el]))
      reorderWithFlip(grid, () => {
        for (const id of original) {
          const el = byId.get(id)
          if (el) grid.appendChild(el)
        }
      })
    }
    customGridsRef.current = customGridsRef.current.filter((item) => item !== grid)
    setCustomGrids(customGridsRef.current)
  }

  // 「恢复默认排序」按钮渲染进各网格的容器（服务端渲染的节点），位置与原实现一致
  return (
    <>
      {customGrids.map((grid) => {
        const container = grid.parentElement
        if (!container) return null
        return createPortal(
          <button
            key={grid.dataset.navGrid}
            type="button"
            className="nav-reset-order"
            onClick={() => resetGrid(grid)}
          >
            {t("resetOrder")}
          </button>,
          container
        )
      })}
    </>
  )
}
