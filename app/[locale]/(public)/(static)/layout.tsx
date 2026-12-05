// 有语言 Cookie 的访客改写到这里后，缓存键含语言。首页与关于页在构建期按语言预渲染
// （见 [locale]/layout.tsx），可直接命中缓存；分类页经改写进入时不会触发按需缓存，按请求渲染。
// 单独成一层布局：父级的 force-static 无法被子页面的 force-dynamic 覆盖，
// 搜索页必须留在这层之外才能读到查询串
export const dynamic = "force-static"
export const revalidate = 600

export default function StaticLayout({ children }: { children: React.ReactNode }) {
  return children
}
