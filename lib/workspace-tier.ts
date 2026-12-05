import { prisma } from "./prisma"
import { normalizeHost } from "./workspace-host"

// 域名归属判定：middleware（Edge Runtime）访问不了数据库，经内部接口调用这里。
// 绑定了「非默认工作区」的域名必须按请求渲染（租户层）；
// 其余域名的内容与默认工作区完全相同，可以走按语言变体的静态缓存

export type WorkspaceTier = "static" | "tenant"

const CACHE_TTL_MS = 60 * 1000
const CACHE_MAX_ENTRIES = 2000

const tierCache = new Map<string, { tier: WorkspaceTier; expires: number }>()
let defaultWorkspaceState: { id: string | null; expires: number } | null = null

async function getDefaultWorkspaceId(): Promise<string | null> {
  if (defaultWorkspaceState && defaultWorkspaceState.expires > Date.now()) {
    return defaultWorkspaceState.id
  }
  const record = await prisma.workspace.findFirst({
    where: { isDefault: true },
    select: { id: true },
  })
  const id = record?.id ?? null
  defaultWorkspaceState = { id, expires: Date.now() + CACHE_TTL_MS }
  return id
}

export async function getWorkspaceTierForHost(rawHost: string): Promise<WorkspaceTier> {
  const host = normalizeHost(rawHost)
  if (!host) return "static"

  const hit = tierCache.get(host)
  if (hit && hit.expires > Date.now()) return hit.tier

  let tier: WorkspaceTier = "static"
  try {
    const [domain, defaultId] = await Promise.all([
      prisma.domain.findUnique({ where: { host }, select: { workspaceId: true } }),
      getDefaultWorkspaceId(),
    ])
    if (domain && domain.workspaceId !== defaultId) tier = "tenant"
  } catch {
    // 判定失败时按租户处理：内容仍然正确，只是这一次不走缓存
    return "tenant"
  }

  if (tierCache.size >= CACHE_MAX_ENTRIES) {
    const oldest = tierCache.keys().next().value
    if (oldest !== undefined) tierCache.delete(oldest)
  }
  tierCache.set(host, { tier, expires: Date.now() + CACHE_TTL_MS })
  return tier
}
