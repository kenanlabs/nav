"use client"

import { useState, useEffect } from "react"
import dynamic from "next/dynamic"
import { useTranslations } from "next-intl"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { Button } from "@/components/ui/button"
import { Loader2 } from "lucide-react"

const loadSubmissionForm = () => import("./submission-form")

const SubmissionForm = dynamic(
  () => loadSubmissionForm().then((m) => m.SubmissionForm),
  {
    ssr: false,
    loading: () => (
      <div className="flex justify-center py-8">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    ),
  }
)

interface SubmissionInitialValues {
  name: string
  url: string
  description: string
}

// site-submission 插件的前台 header 注入：收录按钮 + 投稿弹窗。
// 分类列表在弹窗打开时按需拉取（当前工作区），组件自治、核心零 props 依赖
export function SiteSubmissionHeaderSlot() {
  const [open, setOpen] = useState(false)
  const [initialValues, setInitialValues] = useState<SubmissionInitialValues | undefined>()
  const t = useTranslations("plugins.siteSubmission")

  // 表单 chunk 在浏览器空闲时预取：首屏不加载，用户点开弹窗时通常已就绪
  useEffect(() => {
    if (typeof window.requestIdleCallback === "function") {
      const handle = window.requestIdleCallback(() => {
        void loadSubmissionForm()
      })
      return () => window.cancelIdleCallback(handle)
    }
    const handle = window.setTimeout(() => {
      void loadSubmissionForm()
    }, 300)
    return () => window.clearTimeout(handle)
  }, [])

  // 浏览器扩展深链：?__ext_submit=1&ext_url=&ext_title=&ext_desc=
  // 预填投稿弹窗并自动展开，随后清理地址栏避免刷新重复触发
  useEffect(() => {
    if (typeof window === "undefined") return
    const params = new URLSearchParams(window.location.search)
    if (params.get("__ext_submit") !== "1") return
    const extUrl = params.get("ext_url") || ""
    try {
      const parsed = new URL(extUrl)
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return
    } catch {
      return
    }
    setInitialValues({
      name: (params.get("ext_title") || "").slice(0, 50),
      url: extUrl,
      description: (params.get("ext_desc") || "").slice(0, 200),
    })
    setOpen(true)
    for (const key of ["__ext_submit", "ext_url", "ext_title", "ext_desc"]) {
      params.delete(key)
    }
    const qs = params.toString()
    window.history.replaceState(
      null,
      "",
      window.location.pathname + (qs ? `?${qs}` : "") + window.location.hash
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen)
    if (!nextOpen) {
      setInitialValues(undefined)
    }
  }

  const closeDialog = () => handleOpenChange(false)

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <DialogTrigger asChild>
              <Button variant="ghost" size="icon" className="relative transition-all duration-200 active:scale-95 group hover:bg-accent">
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="lucide lucide-archive h-[1.2rem] w-[1.2rem] transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:scale-105"
                >
                  <rect width="20" height="5" x="2" y="3" rx="1"></rect>
                  <path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"></path>
                  <path d="M10 12h4"></path>
                </svg>
                <span className="sr-only">{t("trigger")}</span>
              </Button>
            </DialogTrigger>
          </TooltipTrigger>
          <TooltipContent>
            <p>{t("trigger")}</p>
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>
            {t("description")}
          </DialogDescription>
        </DialogHeader>
        <SubmissionForm
          initialValues={initialValues}
          onCancel={closeDialog}
          onSubmitted={closeDialog}
        />
      </DialogContent>
    </Dialog>
  )
}
