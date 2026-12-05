import { notFound } from "next/navigation"

// 兜底路由：未命中任何已知页面的路径（如 /foo、/category/x/y）。
// 对外请求一律经 middleware 改写成 /{locale}/...，所以未知路径都会落在这里。
// 按请求渲染而不缓存：否则随机路径会在缓存里堆出无穷多个 404 条目
export const dynamic = "force-dynamic"

export default function CatchAllPage() {
  notFound()
}
