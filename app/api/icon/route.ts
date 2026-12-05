import { NextRequest, NextResponse } from "next/server"
import {
  DOMAIN_RE,
  FAIL_TTL,
  UPSTREAMS,
  URL_PROXY_WHITELIST,
  cacheKeyFor,
  getEntry,
  resolveDomainIcon,
  resolveUrlIcon,
  type CacheEntry,
  type FaviconServiceKey,
} from "@/lib/icon-cache"

/**
 * Favicon 代理接口
 *
 * 两种模式:
 *  1. /api/icon?domain=github.com&s=favicon-im  按域名从 favicon 服务获取
 *  2. /api/icon?url=https://www.google.com/s2/favicons?...  代理白名单内的完整 URL
 *
 * 命中内存/磁盘缓存时直接返回, 未命中时从上游拉取(带超时与 fallback 链),
 * 成功结果返回 30 天强缓存头, 失败结果短缓存 10 分钟避免反复打上游。
 * 抓取与缓存实现在 lib/icon-cache.ts，与图标雪碧图生成器共用。
 */

export const runtime = "nodejs"

function toResponse(entry: CacheEntry): NextResponse {
  if (!entry.ok) {
    return new NextResponse(null, {
      status: 404,
      headers: {
        "Cache-Control": `public, max-age=${Math.floor(FAIL_TTL / 1000)}`,
      },
    })
  }
  return new NextResponse(new Blob([entry.body]), {
    status: 200,
    headers: {
      "Content-Type": entry.contentType,
      "Cache-Control": "public, max-age=2592000, immutable",
      ETag: `"${entry.etag}"`,
      "X-Content-Type-Options": "nosniff",
    },
  })
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams
  const domain = params.get("domain")
  const url = params.get("url")
  const serviceParam = params.get("s") as FaviconServiceKey | null

  if (url) {
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      return new NextResponse("Invalid url", { status: 400 })
    }
    if ((parsed.protocol !== "https:" && parsed.protocol !== "http:") || !URL_PROXY_WHITELIST.has(parsed.hostname)) {
      return new NextResponse("Host not allowed", { status: 403 })
    }
    const key = cacheKeyFor(`url:${url}`)
    const entry = await getEntry(key, () => resolveUrlIcon(url))
    return toResponse(entry)
  }

  if (domain) {
    if (!DOMAIN_RE.test(domain)) {
      return new NextResponse("Invalid domain", { status: 400 })
    }
    const service: FaviconServiceKey =
      // Object.hasOwn 而非 in：`in` 会命中原型链键（如 __proto__）导致 resolver 抛错
      serviceParam && Object.hasOwn(UPSTREAMS, serviceParam) ? serviceParam : "favicon-im"
    const key = cacheKeyFor(`domain:${domain}:${service}`)
    const entry = await getEntry(key, () => resolveDomainIcon(domain, service))
    return toResponse(entry)
  }

  return new NextResponse("Missing domain or url", { status: 400 })
}
