import { NextRequest, NextResponse } from "next/server"
import { INTERNAL_TOKEN_ENV, revalidatePublicPages } from "@/lib/revalidate"

export const runtime = "nodejs"

// 同进程后台任务的回环入口：雪碧图生成完成后让前台页面缓存失效。
// 令牌为进程级随机值，经环境变量在同进程内共享，外部无法获知
export async function GET(request: NextRequest) {
  const token = process.env[INTERNAL_TOKEN_ENV]
  // 令牌尚未初始化时一律拒绝：启动阶段的外部请求不可能持有合法令牌
  if (!token || request.headers.get("x-internal-token") !== token) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  revalidatePublicPages()
  return NextResponse.json({ revalidated: true })
}
