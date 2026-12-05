// 工作区路由解析的纯函数与常量：无服务端依赖，可被 middleware（Edge Runtime）引用

// 后台工作区上下文 Cookie 名
export const ADMIN_WORKSPACE_COOKIE = "admin_workspace_id"

// middleware 注入的请求头
export const WORKSPACE_HOST_HEADER = "x-workspace-host"
export const WORKSPACE_PREVIEW_HEADER = "x-workspace-preview"

// 工作区 slug 格式：小写字母数字与中划线，首尾为字母数字
const WORKSPACE_SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/

export function isValidWorkspaceSlug(slug: unknown): slug is string {
  return (
    typeof slug === "string" &&
    slug.length >= 1 &&
    slug.length <= 50 &&
    WORKSPACE_SLUG_PATTERN.test(slug)
  )
}

/**
 * 规范化主机名：去协议、去路径、去端口、去用户信息、转小写。
 * 返回 null 表示输入非法。
 */
export function normalizeHost(input: unknown): string | null {
  if (typeof input !== "string") return null
  let host = input.trim().toLowerCase()
  if (!host) return null
  if (!host.includes(":")) {
    // 无冒号：直接进入后续清洗
  } else if (/^[a-z][a-z0-9+.-]*:\/\//.test(host)) {
    // 带 // 的 URL 形式：剥掉协议前缀
    host = host.replace(/^[a-z][a-z0-9+.-]*:\/\//, "")
  } else {
    // 无 // 的冒号形式：仅当最后一个冒号后是纯数字（host:port）才接受，
    // 其余（javascript:alert(1)、mailto:user@x 等 scheme）一律拒绝
    const portPart = host.substring(host.lastIndexOf(":") + 1)
    if (!/^\d+$/.test(portPart)) return null
    host = host.substring(0, host.lastIndexOf(":"))
  }
  if (!host) return null
  // 去路径与查询
  host = host.split("/")[0].split("?")[0].split("#")[0]
  // 去用户信息（user@host）
  if (host.includes("@")) {
    host = host.split("@").pop() || ""
  }
  // 去端口（取最后一个冒号后的部分丢弃；简化处理，IPv6 场景极少见）
  if (host.includes(":")) {
    host = host.substring(0, host.lastIndexOf(":"))
  }
  if (!host) return null
  // 合法性：仅允许字母数字、点、中划线
  if (!/^[a-z0-9.-]+$/.test(host)) return null
  if (host.length > 253) return null
  return host
}
