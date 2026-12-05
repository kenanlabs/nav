// Next.js 服务启动钩子：提醒会话密钥与数据库模式配置状态。
//
// SESSION_SECRET 缺失时会话签名退化为内置回退密钥（功能可用但强度受限），
// 在启动日志给出提示。平台部署（Vercel / Cloudflare Workers 等）没有
// entrypoint 兜底注入，这里是最早能提醒部署者的位置。

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return

  const configured =
    process.env.SESSION_SECRET?.trim() || process.env.NEXTAUTH_SECRET?.trim()

  if (!configured) {
    console.warn(
      "[启动检查] 未配置 SESSION_SECRET（或 NEXTAUTH_SECRET），" +
        "管理后台会话将使用公开回退密钥签名（可被伪造，仅建议演示/内网使用）。\n" +
        "配置方法：openssl rand -base64 32 生成，设置为环境变量 SESSION_SECRET 后重新部署。\n" +
        "Vercel: Settings → Environment Variables；Cloudflare: wrangler.jsonc 配 vars 或 dashboard 设置。"
    )
  }

  // 数据库模式提示：Serverless 平台无 entrypoint，这里是提醒部署者
  // 「默认 SQLite 在该环境无法持久化」的最早位置。
  // 判定逻辑内联（与 lib/db-config.ts 同语义）：instrumentation 会被编译进
  // edge bundle，import lib/prisma.ts 会因 node:path 打包失败
  const explicitProvider = process.env.DB_PROVIDER?.trim().toLowerCase()
  const pgUrl =
    process.env.POSTGRES_URL?.trim() || process.env.DATABASE_URL?.trim() || ""
  const isPostgres =
    explicitProvider === "postgres" ||
    (!explicitProvider && /^postgres(ql)?:\/\//.test(pgUrl))
  if (isPostgres) {
    console.log("[启动检查] 数据库模式：PostgreSQL")
  } else {
    console.log(
      "[启动检查] 数据库模式：SQLite（默认）" +
        "——Serverless 平台（Vercel / Cloudflare Workers）无持久文件系统，请配置 POSTGRES_URL 使用外部数据库。"
    )
  }

  // 服务起来后让前台页面缓存整体失效一次：带语言段的首页与关于页是构建期预渲染的，
  // 构建环境的数据库内容不代表运行环境（镜像内的示例数据），必须用运行时数据重新生成。
  // 页面缓存只能在请求上下文里失效，所以等服务开始监听后回环调用同进程的内部接口。
  // 这里不能 import 依赖 node 内置模块的项目代码（instrumentation 会被编译进 edge bundle），
  // 令牌的初始化方式与 lib/revalidate.ts 保持一致
  if (process.env.VERCEL || process.env.CF_PAGES) return
  process.env.__NA_INTERNAL_TOKEN ||= globalThis.crypto.randomUUID()
  void revalidateOnceServerIsListening()
}

const INTERNAL_TOKEN_ENV_NAME = "__NA_INTERNAL_TOKEN"
const STARTUP_POLL_INTERVAL_MS = 100
const STARTUP_POLL_ATTEMPTS = 200

async function revalidateOnceServerIsListening(): Promise<void> {
  const port = process.env.PORT || "3000"
  const token = process.env[INTERNAL_TOKEN_ENV_NAME]
  for (let attempt = 0; attempt < STARTUP_POLL_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/internal/revalidate`, {
        headers: { "x-internal-token": token ?? "" },
        signal: AbortSignal.timeout(2000),
        cache: "no-store",
      })
      // 服务已响应即结束：成功，或令牌不匹配（说明已有别处完成失效）都不必重试
      if (res.ok || res.status === 401) return
    } catch {
      // 尚未开始监听，稍后重试
    }
    await new Promise((resolve) => setTimeout(resolve, STARTUP_POLL_INTERVAL_MS))
  }
}
