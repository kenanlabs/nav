"use client"

import { useCallback, useEffect, useState } from "react"
import { CARD_DENSITY_EVENT, CARD_DENSITY_STORAGE_KEY } from "@/lib/card-density"

export type CardViewMode = "standard" | "compact" | "overview"
export type CardDensity = Exclude<CardViewMode, "overview">

const STORAGE_KEY = CARD_DENSITY_STORAGE_KEY
const EVENT_NAME = CARD_DENSITY_EVENT

// 卡片密度写在 <html data-density> 上，由 CSS 切换布局：
// 服务端渲染的卡片不需要逐卡订阅 React 状态。文档外壳里有一段内联脚本在首帧前写入该属性
function readDensity(): CardViewMode {
  if (typeof document === "undefined") return "standard"
  const value = document.documentElement.getAttribute("data-density")
  return value === "compact" || value === "overview" ? value : "standard"
}

export function useCardDensity() {
  // 初值直接取自文档属性：内联脚本已在本组件渲染前写好，首帧即与页面一致
  const [density, setDensityState] = useState<CardViewMode>(readDensity)
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)

    // 监听多组件间同步事件
    const handleCustomEvent = (e: Event) => {
      const customEvent = e as CustomEvent<CardViewMode>
      if (
        customEvent.detail === "compact" ||
        customEvent.detail === "standard" ||
        customEvent.detail === "overview"
      ) {
        setDensityState(customEvent.detail)
      }
    }

    window.addEventListener(EVENT_NAME, handleCustomEvent)
    return () => window.removeEventListener(EVENT_NAME, handleCustomEvent)
  }, [])

  const setDensity = useCallback((newDensity: CardViewMode) => {
    setDensityState(newDensity)
    document.documentElement.setAttribute("data-density", newDensity)
    try {
      localStorage.setItem(STORAGE_KEY, newDensity)
    } catch {
      // 忽略 localStorage 限制
    }
    window.dispatchEvent(new CustomEvent<CardViewMode>(EVENT_NAME, { detail: newDensity }))
  }, [])

  const toggleDensity = useCallback(() => {
    const next =
      density === "standard"
        ? "compact"
        : density === "compact"
          ? "overview"
          : "standard"
    setDensity(next)
    return next
  }, [density, setDensity])

  return {
    density,
    setDensity,
    toggleDensity,
    isCompact: density === "compact",
    isOverview: density === "overview",
    mounted,
  }
}
