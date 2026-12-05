import { NextRequest, NextResponse } from "next/server"
import { forgetSprite, readSpriteFile } from "@/lib/icon-sprite"

// 图标雪碧图文件服务：文件名含内容版本号，内容变更即换 URL，可长期强缓存
export const runtime = "nodejs"

export async function GET(request: NextRequest) {
  const workspaceId = request.nextUrl.searchParams.get("ws") ?? ""
  const version = request.nextUrl.searchParams.get("v") ?? ""

  const body = await readSpriteFile(workspaceId, version)
  if (!body) {
    forgetSprite(workspaceId, version)
    return new NextResponse(null, { status: 404 })
  }

  return new NextResponse(new Uint8Array(body), {
    status: 200,
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "public, max-age=31536000, immutable",
      ETag: `"${version}"`,
      "X-Content-Type-Options": "nosniff",
    },
  })
}
