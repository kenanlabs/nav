"use client"

import { useState, useEffect } from "react"
import { Card, CardContent } from "@/components/ui/card"
import { Loader2, X } from "lucide-react"
import { Button } from "@/components/ui/button"

// jinrishici 模块的类型定义
interface PoetryData {
  content: string
  origin: {
    title: string
    dynasty: string
    author: string
  }
}

interface JinrishiciResult {
  data: PoetryData
  status: string
}

interface JinrishiciAPI {
  load(
    success: (result: JinrishiciResult) => void,
    error?: (err: Error) => void
  ): void
}

// 按需动态 import：该包为 CJS 模块，客户端组件顶层 require 在 Turbopack 下
// 会让整个插件 bundle 求值失败；动态 import 在加载线程中执行且失败可捕获
async function loadPoetry(success: (result: JinrishiciResult) => void, error: (err: Error) => void) {
  try {
    const mod = (await import("jinrishici")) as unknown as { default?: JinrishiciAPI } & JinrishiciAPI
    const api = (mod.default ?? mod) as JinrishiciAPI
    api.load(success, error)
  } catch (err) {
    error(err instanceof Error ? err : new Error(String(err)))
  }
}

interface JinrishiciCardProps {
  onClose?: () => void
}

// 默认诗词（当 API 失败时使用）
const DEFAULT_POETRY: PoetryData = {
  content: "海内存知己，天涯若比邻",
  origin: {
    title: "送杜少府之任蜀州",
    dynasty: "唐",
    author: "王勃"
  }
}

// 霞鹜文楷仅供诗词卡片使用：卡片挂载时才异步加载字体样式，首屏渲染不依赖第三方 CDN
// 只取常规体单文件：style.css 会连带 6 份字族 CSS（粗体/细体/等宽），诗词卡用不到
const WENKAI_FONT_URL = "https://cdn.jsdelivr.net/npm/lxgw-wenkai-webfont@1.1.0/lxgwwenkai-regular.css"

function loadWenkaiFont() {
  if (document.querySelector("link[data-wenkai-font]")) return
  const link = document.createElement("link")
  link.rel = "preload"
  link.as = "style"
  link.href = WENKAI_FONT_URL
  link.dataset.wenkaiFont = ""
  link.addEventListener("load", () => {
    link.rel = "stylesheet"
  })
  document.head.appendChild(link)
}

// 模块级缓存：避免重复调用 API
let poetryCache: PoetryData | null = null
let isLoading = false
let hasFailed = false

export function JinrishiciCard({ onClose }: JinrishiciCardProps) {
  const [poetry, setPoetry] = useState<PoetryData | null>(() => poetryCache || DEFAULT_POETRY)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    let isMounted = true
    loadWenkaiFont()

    // 如果已经有缓存，直接使用
    if (poetryCache) {
      setPoetry(poetryCache)
      return
    }

    // 如果已经失败过，直接使用默认诗词
    if (hasFailed) {
      setPoetry(DEFAULT_POETRY)
      return
    }

    // 标记正在加载
    isLoading = true
    setLoading(true)

    loadPoetry(
      (result) => {
        if (isMounted) {
          poetryCache = result.data // 缓存结果
          setPoetry(result.data)
          setLoading(false)
          isLoading = false
        }
      },
      (err: Error) => {
        // 静默失败，使用默认诗词
        if (isMounted) {
          hasFailed = true
          setPoetry(DEFAULT_POETRY)
          setLoading(false)
          isLoading = false
        }
      }
    )

    return () => {
      isMounted = false
    }
  }, [])

  if (loading) {
    return (
      <Card>
        {onClose && (
          <div className="absolute top-2 right-2 z-10">
            <Button
              variant="ghost"
              size="icon"
              className="h-6 w-6 transition-all duration-200 hover:rotate-90 hover:scale-110 active:scale-90"
              onClick={onClose}
            >
              <X className="h-3 w-3" />
            </Button>
          </div>
        )}
        <CardContent className="flex items-center justify-center py-8">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </CardContent>
      </Card>
    )
  }

  if (!poetry) {
    return null
  }

  return (
    <Card className="relative group transition-all duration-300 ease-spring hover:shadow-lg hover:border-primary/40 hover:-translate-y-0.5">
      {onClose && (
        <div className="absolute top-2 right-2 z-10 opacity-0 group-hover:opacity-100 transition-all duration-200 ease-out group-hover:translate-y-0 translate-y-1">
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            onClick={onClose}
          >
            <X className="h-3 w-3" />
          </Button>
        </div>
      )}
      <CardContent className="px-8 flex justify-center">
        {/* 竖向排列容器：从右到左 */}
        <div
          className="font-lxgw-wenkai text-foreground"
          style={{
            width: '5em',
            minWidth: '5em',
            maxWidth: '5em',
            writingMode: 'vertical-rl',
            WebkitWritingMode: 'vertical-rl',
            textOrientation: 'upright',
            WebkitTextOrientation: 'upright',
            height: 'auto',
            minHeight: '200px',
            letterSpacing: '0.2em',
            lineHeight: '2',
          }}
        >
          {/* 诗句 */}
          <div className="text-xl">
            {poetry.content}
          </div>

          {/* 出处信息 */}
          <div className="text-sm text-muted-foreground mt-0" style={{ marginLeft: '0.8em' }}>
            <span className="font-medium">《{poetry.origin.title}》</span>
            <span className="mx-2">·</span>
            <span>{poetry.origin.dynasty}</span>
            <span className="mx-1">·</span>
            <span>{poetry.origin.author}</span>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
