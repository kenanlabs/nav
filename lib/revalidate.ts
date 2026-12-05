import { revalidatePath } from "next/cache"
import crypto from "node:crypto"
import { locales } from "./i18n"

// 失效前台公共页面的全部缓存变体：根布局级 revalidate 覆盖根路径下的真实路由
// （/、/about、/category/[slug]），再逐个语言失效带语言段的内部路由（/{locale}/...）
export function revalidatePublicPages(): void {
  revalidatePath("/", "layout")
  for (const locale of locales) {
    revalidatePath(`/${locale}`, "layout")
  }
}

// 内部失效接口的访问令牌：进程级随机值，经 process.env 在同进程内共享。
// instrumentation.ts（启动时的失效）不能 import 本模块（会被编译进 edge bundle），
// 因此两边都按「缺失则初始化」的方式读写同一个环境变量，先初始化者生效
export const INTERNAL_TOKEN_ENV = "__NA_INTERNAL_TOKEN"

export function getInternalToken(): string {
  process.env[INTERNAL_TOKEN_ENV] ||= crypto.randomUUID()
  return process.env[INTERNAL_TOKEN_ENV]
}

let pendingNotify: Promise<void> | null = null
let lastNotifyAt = 0
const NOTIFY_MIN_INTERVAL_MS = 2000

// 后台任务（如雪碧图生成完成）不在请求上下文中，不能直接调用 revalidatePath：
// 改为回环请求同进程的内部接口。短时间内的多次通知合并为一次；
// 没有可回环端口的 Serverless 环境会静默失败，由页面配置的时间兜底重验证接手
export function notifyPublicPagesChanged(): Promise<void> {
  if (pendingNotify) return pendingNotify

  const wait = Math.max(0, NOTIFY_MIN_INTERVAL_MS - (Date.now() - lastNotifyAt))
  lastNotifyAt = Date.now() + wait
  pendingNotify = (async () => {
    if (wait > 0) {
      await new Promise((resolve) => setTimeout(resolve, wait))
    }
    const port = process.env.PORT || "3000"
    try {
      await fetch(`http://127.0.0.1:${port}/api/internal/revalidate`, {
        headers: { "x-internal-token": getInternalToken() },
        signal: AbortSignal.timeout(5000),
        cache: "no-store",
      })
    } catch {
      // 回环不可达：页面仍会按 revalidate 周期自行刷新
    }
  })().finally(() => {
    pendingNotify = null
  })
  return pendingNotify
}
