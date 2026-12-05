import type { Metadata } from "next"
import { setRequestLocale } from "next-intl/server"
import RootShell from "@/components/public/root-shell"
import { resolveRequestLocale } from "@/lib/request-locale"
import {
  StaticPublicLayout,
  staticPublicMetadata,
} from "@/components/public/static-public-layout"

// 根路径下的公共页面（/、/about、/category/[slug]、/search）的根布局，同时充当前台公共布局。
// 这里没有语言段，语言取系统默认语言；内容始终是默认工作区，绑定自定义工作区的域名
// 由 middleware 改写到 app/[locale]/%5Fhost 的租户层，不会进入本布局。
//
// 缓存配置放在子布局 (root)/(static)/layout.tsx 上：搜索页依赖查询串，必须保持动态渲染，
// 而父级的 force-static 无法被子页面覆盖

export async function generateMetadata(): Promise<Metadata> {
  return staticPublicMetadata(undefined)
}

export default async function RootPublicLayout({ children }: { children: React.ReactNode }) {
  // 文档外壳要先于公共布局设定语言：<html lang> 取自这里设定的值
  setRequestLocale(await resolveRequestLocale(undefined))
  return (
    <RootShell>
      <StaticPublicLayout localeSegment={undefined}>{children}</StaticPublicLayout>
    </RootShell>
  )
}
