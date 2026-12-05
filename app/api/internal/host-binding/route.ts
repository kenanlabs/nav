import { NextRequest, NextResponse } from "next/server"
import { getWorkspaceTierForHost } from "@/lib/workspace-tier"

export const runtime = "nodejs"

// middleware 访问不了数据库，经此接口判断域名是否需要按请求渲染。
// 只返回「走静态层还是租户层」的结论，不暴露任何工作区信息
export async function GET(request: NextRequest) {
  const host = request.nextUrl.searchParams.get("host") ?? ""
  if (host.length > 253) {
    return NextResponse.json({ error: "Invalid host" }, { status: 400 })
  }
  const tier = await getWorkspaceTierForHost(host)
  return NextResponse.json(
    { tier },
    { headers: { "Cache-Control": "no-store" } }
  )
}
