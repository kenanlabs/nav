import { redirect } from "next/navigation"
import { getAdminSession } from "@/lib/api-auth"
import { AdminUsersManager } from "@/components/admin/users-manager"

export const dynamic = "force-dynamic"

// 用户管理页：仅超管可见。普通 ADMIN 直接访问时重定向到仪表盘
// （前端隐藏入口 + 服务端强制鉴权，双重防线）
export default async function AdminUsersPage() {
  const session = await getAdminSession()
  if (!session) {
    redirect("/admin/login")
  }
  if (session.role !== "SUPER_ADMIN") {
    redirect("/admin/dashboard")
  }
  return <AdminUsersManager />
}
