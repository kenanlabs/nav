// 首页、关于页、分类页的缓存配置。没有语言 Cookie 的访客直接命中这些真实路由，
// 因此 Next 的按需 ISR 对它们全部生效（经 middleware 改写进入的动态路由不会触发按需缓存，
// 见 middleware.ts 的说明）。
// 单独成一层布局而放在根布局上：父级的 force-static 无法被子页面的 force-dynamic 覆盖，
// 搜索页必须留在这层之外才能读到查询串
export const dynamic = "force-static"
export const revalidate = 600

export default function StaticLayout({ children }: { children: React.ReactNode }) {
  return children
}
