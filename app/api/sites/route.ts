import { NextResponse } from "next/server"
import { getCurrentWorkspace } from "@/lib/workspace"
import { getSitesForWorkspace } from "@/lib/public-data"

export const runtime = "nodejs"

// 前台搜索与图鉴视图的数据源：当前工作区的已发布站点。
// 站点清单不随首屏 HTML 下发，首次搜索或切到图鉴时才请求。
// 响应随域名（工作区）变化，只允许浏览器本地缓存，不进共享缓存
const CACHE_TTL_MS = 30 * 1000
const CACHE_CONTROL = "private, max-age=60"
const indexCache = new Map<string, { expires: number; sites: unknown[] }>()

export async function GET() {
  const workspace = await getCurrentWorkspace()

  const cached = indexCache.get(workspace.id)
  if (cached && cached.expires >= Date.now()) {
    return NextResponse.json({ sites: cached.sites }, { headers: { "Cache-Control": CACHE_CONTROL } })
  }

  const result = await getSitesForWorkspace(workspace.id)
  if (!result.success || !result.data) {
    return NextResponse.json({ error: "Failed to fetch sites" }, { status: 500 })
  }
  indexCache.set(workspace.id, { expires: Date.now() + CACHE_TTL_MS, sites: result.data })

  return NextResponse.json({ sites: result.data }, { headers: { "Cache-Control": CACHE_CONTROL } })
}
