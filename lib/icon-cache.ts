import { mkdir, readdir, readFile, rm, writeFile } from "fs/promises"
import path from "path"
import crypto from "crypto"

// favicon 抓取与缓存（内存 + 磁盘）：/api/icon 代理接口与图标雪碧图生成器共用。
// 命中缓存直接返回，未命中时从上游拉取（带超时与 fallback 链），
// 成功结果保留 30 天，失败结果短缓存 10 分钟避免反复打上游。

export const CACHE_DIR = path.join(process.cwd(), ".cache", "icons")
const SUCCESS_TTL = 30 * 24 * 60 * 60 * 1000
const FAIL_TTL = 10 * 60 * 1000
const UPSTREAM_TIMEOUT = 5000
const MEMORY_CACHE_LIMIT = 800

export type FaviconServiceKey = "favicon-im" | "bqb-cool" | "duckduckgo"

export const UPSTREAMS: Record<FaviconServiceKey, (domain: string) => string> = {
  "favicon-im": (domain) => `https://favicon.im/${domain}?larger=true`,
  "bqb-cool": (domain) => `https://icon.bqb.cool?url=https://${domain}`,
  duckduckgo: (domain) => `https://icons.duckduckgo.com/ip3/${domain}.ico`,
}

const DEFAULT_ORDER: FaviconServiceKey[] = ["favicon-im", "duckduckgo", "bqb-cool"]

export const URL_PROXY_WHITELIST = new Set([
  "favicon.im",
  "icon.bqb.cool",
  "icons.duckduckgo.com",
  "www.google.com",
  "google.com",
  "gstatic.com",
  "www.gstatic.com",
])

export const DOMAIN_RE =
  /^(?=.{1,253}$)[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*\.[a-zA-Z]{2,}$/

export interface CacheEntry {
  body: Uint8Array<ArrayBuffer>
  contentType: string
  etag: string
  expires: number
  ok: boolean
}

const memoryCache = new Map<string, CacheEntry>()
const inflight = new Map<string, Promise<CacheEntry>>()

export function cacheKeyFor(rawKey: string): string {
  return crypto.createHash("sha256").update(rawKey).digest("hex")
}

function setMemoryCache(key: string, entry: CacheEntry) {
  if (memoryCache.size >= MEMORY_CACHE_LIMIT) {
    const oldest = memoryCache.keys().next().value
    if (oldest !== undefined) memoryCache.delete(oldest)
  }
  memoryCache.set(key, entry)
}

async function readDiskCache(hash: string): Promise<CacheEntry | null> {
  try {
    const [body, meta] = await Promise.all([
      readFile(path.join(CACHE_DIR, `${hash}.bin`)),
      readFile(path.join(CACHE_DIR, `${hash}.json`), "utf-8"),
    ])
    const parsed = JSON.parse(meta) as { contentType: string; etag: string; expires: number; ok: boolean }
    const entry: CacheEntry = {
      body: new Uint8Array(body),
      contentType: parsed.contentType,
      etag: parsed.etag,
      expires: parsed.expires,
      ok: parsed.ok,
    }
    setMemoryCache(hash, entry)
    return entry
  } catch {
    return null
  }
}

async function writeDiskCache(hash: string, entry: CacheEntry) {
  try {
    await mkdir(CACHE_DIR, { recursive: true })
    await Promise.all([
      writeFile(path.join(CACHE_DIR, `${hash}.bin`), entry.body),
      writeFile(
        path.join(CACHE_DIR, `${hash}.json`),
        JSON.stringify({
          contentType: entry.contentType,
          etag: entry.etag,
          expires: entry.expires,
          ok: entry.ok,
        })
      ),
    ])
  } catch {
    // 磁盘缓存写入失败不影响本次响应
  }
}

// 磁盘缓存上限守护：该端点公开且每个新 key 都会写一对文件，无清理时磁盘会被
// 恶意枚举请求慢慢写满。策略：每 N 次写入触发一次异步扫描，删除已过期条目；
// 超出硬上限时按过期时间从新到旧直接淘汰（近似 LRU——读命中会续命 expires）
let diskWritesSinceSweep = 0
let diskSweepRunning = false
const DISK_SWEEP_INTERVAL = 200
const DISK_CACHE_MAX_ENTRIES = 20_000
// 元数据读取并发上限：无上限的 Promise.all 在上万条目时会耗尽 fd（EMFILE），
// 且读失败被误判为「已过期」会造成成批有效缓存被误删
const SWEEP_READ_CONCURRENCY = 64

async function sweepDiskCache(): Promise<void> {
  if (diskSweepRunning) return
  diskSweepRunning = true
  try {
    const files = await readdir(CACHE_DIR)
    const now = Date.now()
    const metas = files.filter((f) => f.endsWith(".json"))
    const expired: string[] = []
    const unreadable: string[] = []
    const survivors: Array<{ hash: string; expires: number }> = []
    for (let i = 0; i < metas.length; i += SWEEP_READ_CONCURRENCY) {
      await Promise.all(
        metas.slice(i, i + SWEEP_READ_CONCURRENCY).map(async (file) => {
          const hash = file.slice(0, -".json".length)
          try {
            const meta = JSON.parse(await readFile(path.join(CACHE_DIR, file), "utf-8")) as { expires: number }
            if (meta.expires <= now) {
              expired.push(hash)
            } else {
              survivors.push({ hash, expires: meta.expires })
            }
          } catch {
            // 读取/解析失败（EMFILE、与并发写入的竞态等）：跳过，本轮不删，
            // 下轮 sweep 自然重试——宁可多留一条也不能误删有效缓存
            unreadable.push(hash)
          }
        })
      )
    }
    // 超出硬上限：按过期时间升序（最先过期的先淘汰）裁剪到上限以内
    let evicted = expired
    if (survivors.length > DISK_CACHE_MAX_ENTRIES) {
      survivors.sort((a, b) => a.expires - b.expires)
      const excess = survivors.slice(0, survivors.length - DISK_CACHE_MAX_ENTRIES)
      evicted = expired.concat(excess.map((s) => s.hash))
    }
    for (let i = 0; i < evicted.length; i += SWEEP_READ_CONCURRENCY) {
      await Promise.all(
        evicted.slice(i, i + SWEEP_READ_CONCURRENCY).map(async (hash) => {
          await rm(path.join(CACHE_DIR, `${hash}.bin`), { force: true })
          await rm(path.join(CACHE_DIR, `${hash}.json`), { force: true })
        })
      )
    }
  } catch {
    // 清理失败不影响主流程
  } finally {
    diskSweepRunning = false
  }
}

function scheduleDiskSweep() {
  diskWritesSinceSweep += 1
  if (diskWritesSinceSweep >= DISK_SWEEP_INTERVAL) {
    diskWritesSinceSweep = 0
    void sweepDiskCache()
  }
}

function failureEntry(): CacheEntry {
  return {
    body: new Uint8Array(0),
    contentType: "image/png",
    etag: "",
    expires: Date.now() + FAIL_TTL,
    ok: false,
  }
}

// 代理目标校验：协议 + 白名单域。与 GET 入口的 URL 校验同口径，
// 出站重定向的每一跳都必须重新过这道检查
// 上游偶发把 PHP 告警等文本拼在图片数据前面（Content-Type 仍声明为图片），
// 浏览器无法解码这类响应：按文件头校验，不合规视为失败并继续走 fallback 链
function hasImageSignature(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false
  const startsWith = (signature: number[]) => signature.every((byte, index) => bytes[index] === byte)
  const webp =
    startsWith([0x52, 0x49, 0x46, 0x46]) &&
    [0x57, 0x45, 0x42, 0x50].every((byte, index) => bytes[8 + index] === byte)
  // ISO 基础媒体格式的 ftyp box（AVIF 等）
  const ftyp =
    startsWith([0x00, 0x00, 0x00]) &&
    [0x66, 0x74, 0x79, 0x70].every((byte, index) => bytes[4 + index] === byte)
  return (
    startsWith([0x89, 0x50, 0x4e, 0x47]) ||
    startsWith([0xff, 0xd8, 0xff]) ||
    startsWith([0x47, 0x49, 0x46, 0x38]) ||
    startsWith([0x00, 0x00, 0x01, 0x00]) ||
    startsWith([0x42, 0x4d]) ||
    webp ||
    ftyp
  )
}

export function isAllowedProxyUrl(value: string): boolean {
  try {
    const parsed = new URL(value)
    return (
      (parsed.protocol === "https:" || parsed.protocol === "http:") &&
      URL_PROXY_WHITELIST.has(parsed.hostname)
    )
  } catch {
    return false
  }
}

async function fetchUpstream(url: string): Promise<{ body: Uint8Array<ArrayBuffer>; contentType: string } | null> {
  // redirect:"manual"：默认 follow 会让白名单上游的 302 把请求引向任意/内网地址，
  // 与 domain-verify/webhook 的出站口径保持一致；重定向手动逐跳校验后跟随
  const MAX_REDIRECT_HOPS = 2
  let current = url

  try {
    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
      if (!isAllowedProxyUrl(current)) return null
      const res = await fetch(current, {
        redirect: "manual",
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT),
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
          Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
        },
        cache: "no-store",
      })
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const location = res.headers.get("location")
        if (!location) return null
        current = new URL(location, current).toString()
        continue
      }
      if (!res.ok) return null

      const contentType = res.headers.get("content-type") || "image/png"
      if (!contentType.startsWith("image/") && !contentType.includes("octet-stream")) return null
      // SVG 可内嵌脚本：以本站同源回显会造成存储型 XSS，上游抓到一律拒绝
      if (contentType.includes("svg")) return null

      const buffer = new Uint8Array(await res.arrayBuffer())
      if (buffer.byteLength === 0 || !hasImageSignature(buffer)) return null
      return { body: buffer, contentType }
    }
    // 超出最大跳数仍在重定向：按上游失败处理（走负缓存）
    return null
  } catch {
    return null
  }
}

function successEntry(result: { body: Uint8Array<ArrayBuffer>; contentType: string }): CacheEntry {
  return {
    body: result.body,
    contentType: result.contentType,
    etag: crypto.createHash("sha256").update(result.body).digest("hex").slice(0, 16),
    expires: Date.now() + SUCCESS_TTL,
    ok: true,
  }
}

export async function resolveDomainIcon(domain: string, preferred: FaviconServiceKey): Promise<CacheEntry> {
  const order = [preferred, ...DEFAULT_ORDER.filter((s) => s !== preferred)]
  for (const service of order) {
    const result = await fetchUpstream(UPSTREAMS[service](domain))
    if (result) return successEntry(result)
  }
  return failureEntry()
}

export async function resolveUrlIcon(url: string): Promise<CacheEntry> {
  const result = await fetchUpstream(url)
  return result ? successEntry(result) : failureEntry()
}

// 缓存命中校验：文件头校验上线前缓存的脏数据（标记为成功但无法解码）按未命中处理，
// 重新走一遍抓取链后会被负缓存覆盖
function isUsableCacheEntry(
  entry: CacheEntry | null | undefined,
  now: number
): entry is CacheEntry {
  return entry !== null && entry !== undefined && entry.expires > now && (!entry.ok || hasImageSignature(entry.body))
}

export async function getEntry(rawKey: string, resolver: () => Promise<CacheEntry>): Promise<CacheEntry> {
  const now = Date.now()

  const cached = memoryCache.get(rawKey)
  if (isUsableCacheEntry(cached, now)) return cached

  const disk = await readDiskCache(rawKey)
  if (isUsableCacheEntry(disk, now)) return disk

  let pending = inflight.get(rawKey)
  if (!pending) {
    pending = resolver().then(async (entry) => {
      setMemoryCache(rawKey, entry)
      if (entry.ok || Math.random() < 0.5) {
        // 成功必写盘, 失败按概率写盘做负缓存
        await writeDiskCache(rawKey, entry)
        scheduleDiskSweep()
      }
      return entry
    })
    inflight.set(rawKey, pending)
    pending.finally(() => inflight.delete(rawKey)).catch(() => {})
  }

  return pending
}

export { FAIL_TTL }
