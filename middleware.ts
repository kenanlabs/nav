import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"
import {
  LEGACY_COOKIE_NAMES,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from "@/lib/session"
import { hasAdminRole } from "@/lib/roles"
import { normalizeHost } from "@/lib/workspace-host"
import {
  AUTO_LOCALE,
  LOCALE_COOKIE,
  LOCALE_COOKIE_MAX_AGE,
  defaultLocale,
  isLocale,
} from "@/lib/i18n"

// 定义受保护的路由
// 精确匹配 /admin 本身与 /admin/ 子路径：避免把 /administrator 等无关前缀路径
// 也重定向进登录页
const isAdminPath = (pathname: string) =>
  pathname === "/admin" || pathname.startsWith("/admin/")
const protectedRoutes = ["/admin"]
const authRoutes = ["/admin/login"]

// 管理 API：统一在 middleware 层鉴权。
// 此前 matcher 只覆盖 /admin 页面，/api/admin/* 完全裸奔，
// 未登录即可篡改系统设置、读取数据库连接信息（越权漏洞）
const protectedApiRoutes = ["/api/admin"]
// 登录接口自身放行（自身的凭据校验与限流见 app/api/admin/login/route.ts）
const apiAuthExempt = ["/api/admin/login", "/api/admin/status"]

// 工作区预览参数是否启用：开发模式或显式开启（预览环境无子域名时调试用）
const workspacePreviewEnabled =
  process.env.NODE_ENV === "development" ||
  process.env.ENABLE_WORKSPACE_PREVIEW === "true"

// ---- 页面路由的内部结构 ----
// 公共页面有两套入口，对外 URL 完全一致：
//   1. 根路径下的真实路由（app/(root)）：没有语言 Cookie 的访客直接命中，语言取系统默认语言。
//      不经过改写，Next 的按需 ISR 对全部页面生效
//   2. 带语言段的内部路由（app/[locale]）：有语言 Cookie 的访客改写到这里，缓存键含语言。
//      经改写进入的动态路由不会触发按需缓存，所以只有构建期预渲染过的页面（首页、关于页）
//      能命中缓存，其余页面按请求渲染
// 后台页面没有根路径版本，统一改写到 /{locale}/admin/...。
// 绑定了非默认工作区的域名、以及工作区预览，改写到 /{locale}/_host/... 的租户层按请求渲染
// （见 app/[locale]/%5Fhost）。
const LOCALE_COOKIE_ATTRS = {
  path: "/",
  maxAge: LOCALE_COOKIE_MAX_AGE,
  sameSite: "lax",
} as const

// 根路径下存在真实路由的公共页面：/、/about、/search、/category、/category/x
const ROOT_PUBLIC_PATH = /^\/(?:about|search|category(?:\/.*)?)?$/

function resolveLocaleCookie(request: NextRequest): string | null {
  const requested = request.cookies.get(LOCALE_COOKIE)?.value
  return isLocale(requested) ? requested : null
}

// 直接访问内部路径（/{locale}/...）时跳回规范地址，并把路径里的语言写入 Cookie
function redirectLocalePrefixedPath(
  request: NextRequest,
  pathname: string
): NextResponse | null {
  const first = pathname.split("/")[1]
  if (!isLocale(first) && first !== AUTO_LOCALE) return null
  const target = request.nextUrl.clone()
  target.pathname = pathname.slice(first.length + 1) || "/"
  const response = NextResponse.redirect(target)
  if (isLocale(first)) {
    response.cookies.set(LOCALE_COOKIE, first, LOCALE_COOKIE_ATTRS)
  }
  return response
}

type WorkspaceTier = "static" | "tenant"

// middleware 进程内的域名归属缓存：常规流量下每个域名每分钟至多回查一次
const tierCache = new Map<string, { tier: WorkspaceTier; expires: number }>()
const TIER_CACHE_TTL_MS = 60 * 1000
const TIER_CACHE_MAX_ENTRIES = 1000
const TIER_LOOKUP_TIMEOUT_MS = 2000

async function fetchWorkspaceTier(
  origin: string,
  host: string
): Promise<WorkspaceTier | null> {
  try {
    const res = await fetch(
      `${origin}/api/internal/host-binding?host=${encodeURIComponent(host)}`,
      { signal: AbortSignal.timeout(TIER_LOOKUP_TIMEOUT_MS), cache: "no-store" }
    )
    if (!res.ok) return null
    const data = (await res.json()) as { tier?: unknown }
    return data.tier === "tenant" ? "tenant" : "static"
  } catch {
    return null
  }
}

// 域名归属判定：middleware 访问不了数据库，经同进程的内部接口查询。
// 优先走本机回环，其次走请求自身的源（Vercel 等 Serverless 平台）。
// 判定不出时按租户处理：内容仍然正确，只是这一次不走缓存
async function resolveWorkspaceTier(request: NextRequest): Promise<WorkspaceTier> {
  const rawHost =
    request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    request.headers.get("host") ||
    ""
  const host = normalizeHost(rawHost)
  if (!host) return "static"

  const hit = tierCache.get(host)
  if (hit && hit.expires > Date.now()) return hit.tier

  const port = process.env.PORT || "3000"
  const tier =
    (await fetchWorkspaceTier(`http://127.0.0.1:${port}`, host)) ??
    (await fetchWorkspaceTier(request.nextUrl.origin, host)) ??
    "tenant"

  if (tierCache.size >= TIER_CACHE_MAX_ENTRIES) {
    const oldest = tierCache.keys().next().value
    if (oldest !== undefined) tierCache.delete(oldest)
  }
  tierCache.set(host, { tier, expires: Date.now() + TIER_CACHE_TTL_MS })
  return tier
}

async function routePageRequest(request: NextRequest): Promise<NextResponse> {
  const { pathname, search } = request.nextUrl
  const headers = buildWorkspaceHeaders(request)
  const localeCookie = resolveLocaleCookie(request)
  const isPublicPage = ROOT_PUBLIC_PATH.test(pathname)

  if (isPublicPage) {
    const preview =
      workspacePreviewEnabled && request.nextUrl.searchParams.has("__workspace")
    if (preview || (await resolveWorkspaceTier(request)) === "tenant") {
      // 租户层：内容随域名变化，语言段对没有 Cookie 的访客用 auto（跟随系统默认语言）
      const locale = localeCookie ?? AUTO_LOCALE
      return NextResponse.rewrite(new URL(`/${locale}/_host${pathname === "/" ? "" : pathname}${search}`, request.nextUrl), {
        request: { headers },
      })
    }
    // 没有语言 Cookie：直接命中根路径下的真实路由，不改写也不改请求头
    if (!localeCookie) {
      return NextResponse.next()
    }
  }

  const destination = `/${localeCookie ?? defaultLocale}${pathname === "/" ? "" : pathname}${search}`
  return NextResponse.rewrite(new URL(destination, request.nextUrl), { request: { headers } })
}

// ---- CSRF 防护 ----
// 会话 cookie 含 SameSite=None 分支（跨站 iframe 场景），会被跨站请求携带，
// 而 Route Handler 不享受 Server Action 的内建 Origin 校验。
// 浏览器对 POST/PUT/PATCH/DELETE 的 fetch 请求总是附带 Origin 头（含同源），
// 与请求 Host 比对即可识别跨站伪造；Origin 缺失时放行：
// 非浏览器客户端不构成 CSRF 风险，且保留 API 直连能力。
// 只比对 Host 头：Host 属浏览器 forbidden header，跨站页面无法伪造；
// x-forwarded-host 可被攻击者随意设置（非 forbidden header），
// 若参与比对，跨站 fetch 同时带上 Origin: evil.com + X-Forwarded-Host: evil.com 即可绕过。
// 部署要求：反向代理需将 Host 设为公开域名（Nginx `proxy_set_header Host $host`、
// Caddy 默认行为均满足）。
function isSameOriginApiRequest(request: NextRequest): boolean {
  if (
    request.method === "GET" ||
    request.method === "HEAD" ||
    request.method === "OPTIONS"
  ) {
    return true
  }
  const origin = request.headers.get("origin")
  if (!origin) return true
  let originHost: string
  try {
    originHost = new URL(origin).host
  } catch {
    return false
  }
  if (!originHost) return false
  const requestHost = request.headers.get("host")?.trim() || ""
  return requestHost.toLowerCase() === originHost.toLowerCase()
}

// 工作区域名解析相关逻辑运行在应用层（lib/workspace.ts），middleware 只做
// 纯字符串处理并注入请求头（Edge Runtime 无法使用 Prisma）
function buildWorkspaceHeaders(request: NextRequest): Headers {
  const headers = new Headers(request.headers)

  // Host 提取：x-forwarded-host 优先（反代/Cloudflare 场景），回退 host；
  // 去端口、转小写由应用层 normalizeHost 统一完成，这里保留原始值传递。
  // 与 preview 头对称：先无条件删除客户端自带的同名头（HTTP 头可被伪造），
  // 本端拿不到 Host 时不能放行客户端注入的值
  headers.delete("x-workspace-host")
  const rawHost =
    request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    request.headers.get("host") ||
    ""
  if (rawHost) {
    headers.set("x-workspace-host", rawHost.toLowerCase())
  }

  // 开发/预览模式：?__workspace=slug 模拟子域名访问指定工作区。
  // 无论如何先删除客户端自带的同名头（HTTP 头可被任意伪造）：生产环境预览关闭时
  // 若不删除，伪造该头即可绕过域名绑定查看任意已发布工作区的内容
  headers.delete("x-workspace-preview")
  if (workspacePreviewEnabled) {
    const previewSlug = request.nextUrl.searchParams.get("__workspace")
    if (previewSlug) {
      headers.set("x-workspace-preview", previewSlug)
    }
  }

  return headers
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl

  // ---- 内部路径被外部直接访问：跳回不带语言段的规范地址 ----
  const canonical = redirectLocalePrefixedPath(request, pathname)
  if (canonical) return canonical

  // ---- public/ 下的静态文件（favicon、apple-touch-icon 等）：不带语言段，原样放行 ----
  if (
    !pathname.startsWith("/api/") &&
    pathname.lastIndexOf("/") === 0 &&
    /\.[A-Za-z0-9]{1,8}$/.test(pathname)
  ) {
    return NextResponse.next({
      request: { headers: buildWorkspaceHeaders(request) },
    })
  }

  // ---- 浏览器扩展 API：Bearer 令牌鉴权（无 Cookie），CSRF 不适用，直接放行 ----
  if (pathname.startsWith("/api/extension")) {
    return NextResponse.next({
      request: { headers: buildWorkspaceHeaders(request) },
    })
  }

  // ---- CSRF：拒绝跨站伪造的 API 写请求 ----
  if (pathname.startsWith("/api/") && !isSameOriginApiRequest(request)) {
    return NextResponse.json(
      { error: "Cross-origin request rejected" },
      { status: 403 }
    )
  }

  // ---- 管理 API 鉴权：未认证返回 401 JSON（不重定向） ----
  const isProtectedApi = protectedApiRoutes.some((route) =>
    pathname.startsWith(route)
  )
  if (isProtectedApi) {
    const isExempt = apiAuthExempt.some((route) => pathname.startsWith(route))
    if (isExempt) {
      return NextResponse.next({
        request: { headers: buildWorkspaceHeaders(request) },
      })
    }
    // 校验签名会话：验签 + 过期检查均由 verifySessionToken 完成，
    // 明文伪造 user_id/user_role cookie 无法通过此处
    const apiToken = request.cookies.get(SESSION_COOKIE_NAME)?.value
    const apiSession = apiToken ? await verifySessionToken(apiToken) : null
    if (!apiSession || !hasAdminRole(apiSession.role)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }
    return NextResponse.next({
      request: { headers: buildWorkspaceHeaders(request) },
    })
  }

  // ---- 其余 API（公开设置、站点详情、书签与数据导入导出等）：原样放行，只注入工作区请求头 ----
  if (pathname.startsWith("/api/")) {
    return NextResponse.next({
      request: { headers: buildWorkspaceHeaders(request) },
    })
  }

  // ---- 页面路由 ----
  const isProtectedRoute = isAdminPath(pathname)

  // 检查是否是认证路由（登录页）
  const isAuthRoute = authRoutes.some((route) => pathname.startsWith(route))

  // 校验签名会话：验签 + 过期检查均由 verifySessionToken 完成，
  // 明文伪造 user_id/user_role cookie 不再能通过此处
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value
  const session = token ? await verifySessionToken(token) : null
  const isAdmin = session !== null && hasAdminRole(session.role)

  const hasLegacyCookies = LEGACY_COOKIE_NAMES.some((name) =>
    request.cookies.has(name)
  )

  // 如果已登录且访问登录页，重定向到 dashboard
  if (isAdmin && isAuthRoute) {
    const response = NextResponse.redirect(
      new URL("/admin/dashboard", request.url)
    )
    if (hasLegacyCookies) {
      for (const name of LEGACY_COOKIE_NAMES) response.cookies.delete(name)
    }
    return response
  }

  // 如果未登录（或会话无效）且访问受保护的路由，重定向到登录页
  if (!isAdmin && isProtectedRoute && !isAuthRoute) {
    const loginUrl = new URL("/admin/login", request.url)
    loginUrl.searchParams.set("redirect", pathname)
    const response = NextResponse.redirect(loginUrl)
    // 会话过期/无效：清除后由重新登录重建
    if (token) response.cookies.delete(SESSION_COOKIE_NAME)
    // 清除旧版明文会话 cookie（数据库重建/切换部署模式留下的脏会话），
    // 让登录页重新登录后自愈
    for (const name of LEGACY_COOKIE_NAMES) {
      if (request.cookies.has(name)) response.cookies.delete(name)
    }
    return response
  }

  // ---- 页面路由：按语言与域名归属分发 ----
  return routePageRequest(request)
}

export const config = {
  // 工作区域名解析需要覆盖全部动态路由；排除静态资源、健康检查，
  // 以及全站 QPS 最高的 api/icon（含同前缀的 api/icon-sprite）与 api/visit —— 两者不读注入的工作区头
  // （icon 自带白名单校验、visit 只读原始转发头），无需过 middleware
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|api/health|api/icon|api/visit|api/internal|robots.txt|sitemap.xml).*)",
  ],
}
