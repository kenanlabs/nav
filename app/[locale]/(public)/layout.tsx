import type { Metadata } from "next"
import {
  StaticPublicLayout,
  staticPublicMetadata,
} from "@/components/public/static-public-layout"

// 带语言段的公共布局：有语言 Cookie 的访客由 middleware 改写到这里，内容始终是默认工作区。
// 缓存配置放在子布局 (public)/(static)/layout.tsx 上：搜索页依赖查询串，必须保持动态渲染，
// 而父级的 force-static 无法被子页面覆盖

type PublicLayoutProps = Readonly<{
  children: React.ReactNode
  params: Promise<{ locale: string }>
}>

export async function generateMetadata({ params }: PublicLayoutProps): Promise<Metadata> {
  return staticPublicMetadata((await params).locale)
}

export default async function PublicLayout({ children, params }: PublicLayoutProps) {
  const { locale } = await params
  return <StaticPublicLayout localeSegment={locale}>{children}</StaticPublicLayout>
}
