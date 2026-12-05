import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from "fs/promises"
import path from "node:path"
import crypto from "node:crypto"
import { resolveDbConfig } from "./db-config"
import { logger } from "./logger"
import {
  DOMAIN_RE,
  cacheKeyFor,
  getEntry,
  isAllowedProxyUrl,
  resolveDomainIcon,
  resolveUrlIcon,
  type CacheEntry,
} from "./icon-cache"
import { decodeIco } from "./ico-decode"
import type { SpriteCell, SpriteView } from "@/types/icon-sprite"

// 图标雪碧图：把一个工作区全部已发布站点的图标归一化到 64px 网格并拼成一张 WebP，
// 前台由「每卡一个 /api/icon 请求」变为「整页一个图片请求」。
// 生成在服务端后台异步进行；生成期间页面继续使用逐图标的代理地址，
// 无法由服务端获取的图标（非白名单自定义图标地址）保持原有直连方式。
// 仅在目录可写且图像库可加载的环境启用，其余环境自动退回逐图标模式。

export const SPRITE_CELL = 64
export const SPRITE_COLS = 16
const FETCH_CONCURRENCY = 6
const GENERATION_BUDGET_MS = 3 * 60 * 1000
// 同一内容版本两次生成之间的最小间隔：既约束失败重试，也是预算不足时补齐轮次的节奏
const RETRY_INTERVAL_MS = 15 * 1000
// 同一内容版本因超出时间预算而连续补齐的轮数上限，超过后留待下一次内容变更或定期复查
const MAX_DEFERRED_ROUNDS = 10
// 已确认没有图标的站点重新访问上游的间隔：这类站点占比可能很高，不值得频繁复查
const NULL_RECHECK_MS = 6 * 60 * 60 * 1000
const KEEP_VERSIONS = 2
const MAX_ICON_BYTES = 2 * 1024 * 1024
const SAFE_WORKSPACE_ID = /^[A-Za-z0-9_-]{1,64}$/
const VERSION_PATTERN = /^[0-9a-f]{40}$/

export interface SpriteSite {
  id: string
  url: string
  iconUrl: string | null
}

export interface SpriteAssignment {
  view: SpriteView
  cells: Record<string, SpriteCell | null>
}

interface Manifest {
  // 站点内容版本：决定是否需要重新生成
  version: string
  // 图片内容哈希：作为文件名与 URL 版本。同一内容版本分多轮补齐时图片内容会变化，
  // 而 URL 带 immutable 强缓存，必须随内容变化，否则回头客会一直看到残缺的旧图
  imageVersion: string | null
  rows: number
  // 每个站点的网格位置；null 表示已尝试过但取不到图标，前台直接显示首字母占位
  cells: Record<string, SpriteCell | null>
  // 每个站点图标来源的指纹（站点地址 + 自定义图标地址），用于判断上一次的结果能否沿用
  sources: Record<string, string>
  // 因超出时间预算尚未处理的站点：先按空位展示，下一轮生成时优先补齐
  deferred: string[]
  deferredRounds: number
  missing: number
  attempts: number
  generatedAt: number
}

interface WorkspaceState {
  loaded: Promise<void>
  manifest: Manifest | null
  generating: string | null
  // 最近一次生成的版本与时间：同一版本的失败或补齐重试按间隔节流，内容变化后立即重生成
  lastAttempt: { version: string; at: number } | null
}

type SharpModule = typeof import("sharp")

// 雪碧图更新后的回调：由应用层注册（见 instrumentation.ts），用于让已缓存的页面失效。
// 本模块不直接依赖 Next 的缓存 API，便于单独测试
type SpriteUpdateListener = (workspaceId: string) => void

let spriteUpdateListener: SpriteUpdateListener | null = null

export function setSpriteUpdateListener(listener: SpriteUpdateListener | null): void {
  spriteUpdateListener = listener
}

const states = new Map<string, WorkspaceState>()
let spriteDir: Promise<string | null> | null = null
let sharpModule: Promise<SharpModule | null> | null = null

// 雪碧图目录：优先取 ICON_SPRITE_DIR；未配置时用 SQLite 数据文件同目录下的 icons/。
// PostgreSQL 模式下没有本地数据目录，需显式配置才会启用
async function createSpriteDir(): Promise<string | null> {
  const configured = process.env.ICON_SPRITE_DIR?.trim()
  let dir = configured || null
  if (!dir) {
    try {
      const sqlitePath = resolveDbConfig().sqlitePath
      if (sqlitePath) dir = path.join(path.dirname(sqlitePath), "icons")
    } catch {
      return null
    }
  }
  if (!dir) return null
  try {
    await mkdir(dir, { recursive: true })
    return dir
  } catch {
    // 只读文件系统（Serverless 等）：雪碧图停用，退回逐图标模式
    logger.info("[icon-sprite] directory not writable, sprite disabled:", dir)
    return null
  }
}

async function resolveSpriteDir(): Promise<string | null> {
  if (!spriteDir) {
    spriteDir = createSpriteDir()
  }
  return spriteDir
}

function loadSharp(): Promise<SharpModule | null> {
  if (!sharpModule) {
    // CommonJS 模块经动态 import 引入时，可调用对象位于 default 上（打包器不同则直接在命名空间上）
    sharpModule = import("sharp")
      .then((module) => ((module as { default?: SharpModule }).default ?? module) as SharpModule)
      .catch(() => null)
  }
  return sharpModule
}

function spriteFileName(workspaceId: string, version: string): string {
  return `${workspaceId}-${version}.webp`
}

function manifestFileName(workspaceId: string): string {
  return `${workspaceId}.json`
}

async function writeFileAtomic(dir: string, name: string, data: Buffer): Promise<void> {
  const target = path.join(dir, name)
  const temp = `${target}.tmp`
  await writeFile(temp, data)
  await rename(temp, target)
}

function isManifest(value: unknown): value is Manifest {
  if (!value || typeof value !== "object") return false
  const manifest: Partial<Manifest> = value
  return (
    typeof manifest.version === "string" &&
    VERSION_PATTERN.test(manifest.version) &&
    (manifest.imageVersion === null ||
      (typeof manifest.imageVersion === "string" && VERSION_PATTERN.test(manifest.imageVersion))) &&
    typeof manifest.rows === "number" &&
    typeof manifest.cells === "object" &&
    manifest.cells !== null &&
    typeof manifest.sources === "object" &&
    manifest.sources !== null &&
    Array.isArray(manifest.deferred) &&
    typeof manifest.missing === "number" &&
    typeof manifest.attempts === "number" &&
    typeof manifest.generatedAt === "number"
  )
}

async function readManifest(dir: string, workspaceId: string): Promise<Manifest | null> {
  try {
    const parsed: unknown = JSON.parse(
      await readFile(path.join(dir, manifestFileName(workspaceId)), "utf-8")
    )
    return isManifest(parsed) ? parsed : null
  } catch {
    return null
  }
}

function getState(dir: string, workspaceId: string): WorkspaceState {
  const existing = states.get(workspaceId)
  if (existing) return existing

  const created: WorkspaceState = {
    loaded: Promise.resolve(),
    manifest: null,
    generating: null,
    lastAttempt: null,
  }
  created.loaded = readManifest(dir, workspaceId).then((manifest) => {
    created.manifest = manifest
  })
  states.set(workspaceId, created)
  return created
}

// 站点图标来源的指纹：任一变化都需要重新抓取该站点的图标
function siteSourceKey(site: SpriteSite): string {
  return `${site.iconUrl ?? ""}\n${site.url}`
}

// 从上一版雪碧图的原始像素中裁出一个网格
function extractTile(pixels: Buffer, width: number, cell: SpriteCell): Buffer {
  const tile = Buffer.alloc(SPRITE_CELL * SPRITE_CELL * 4)
  const rowBytes = SPRITE_CELL * 4
  for (let row = 0; row < SPRITE_CELL; row++) {
    const from = ((cell.y * SPRITE_CELL + row) * width + cell.x * SPRITE_CELL) * 4
    pixels.copy(tile, row * rowBytes, from, from + rowBytes)
  }
  return tile
}

export function computeSpriteVersion(sites: SpriteSite[]): string {
  const hash = crypto.createHash("sha1")
  for (const site of sites) {
    hash.update(`${site.id}\t${site.iconUrl ?? ""}\t${site.url}\n`)
  }
  return hash.digest("hex")
}

function hostnameOf(url: string): string | null {
  try {
    return new URL(url).hostname
  } catch {
    return null
  }
}

// 形如 XML/SVG 的内容不交给图像库：光栅化外部引用存在读取本机文件的风险
function looksLikeMarkup(bytes: Buffer): boolean {
  for (const byte of bytes.subarray(0, 64)) {
    if (byte === 0x3c) return true
    if (byte > 0x20) return false
  }
  return false
}

async function renderTileImage(
  sharp: SharpModule,
  input: Buffer | string,
  options?: Parameters<SharpModule>[1]
): Promise<Buffer | null> {
  const { data } = await sharp(input, options)
    .rotate()
    .resize(SPRITE_CELL, SPRITE_CELL, {
      fit: "contain",
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return data.length === SPRITE_CELL * SPRITE_CELL * 4 ? data : null
}

// 服务端只代取白名单内的图标地址；其余自定义图标沿用浏览器直连，雪碧图不覆盖
function isServerFetchable(site: SpriteSite): boolean {
  return site.iconUrl ? isAllowedProxyUrl(site.iconUrl) : true
}

async function fetchIconEntry(site: SpriteSite): Promise<CacheEntry | null> {
  if (site.iconUrl) {
    if (!isAllowedProxyUrl(site.iconUrl)) return null
    const iconUrl = site.iconUrl
    return getEntry(cacheKeyFor(`url:${iconUrl}`), () => resolveUrlIcon(iconUrl))
  }
  const host = hostnameOf(site.url)
  if (!host || !DOMAIN_RE.test(host)) return null
  return getEntry(cacheKeyFor(`domain:${host}:favicon-im`), () => resolveDomainIcon(host, "favicon-im"))
}

async function renderTile(sharp: SharpModule, site: SpriteSite): Promise<Buffer | null> {
  let entry: CacheEntry | null
  try {
    entry = await fetchIconEntry(site)
  } catch {
    return null
  }
  if (!entry || !entry.ok || entry.body.byteLength === 0 || entry.body.byteLength > MAX_ICON_BYTES) {
    return null
  }
  const bytes = Buffer.from(entry.body.buffer, entry.body.byteOffset, entry.body.byteLength)
  if (looksLikeMarkup(bytes)) return null

  try {
    return await renderTileImage(sharp, bytes)
  } catch {
    // libvips 不支持 ICO：按 ICO 目录取出最合适的条目再解码
    try {
      const decoded = decodeIco(bytes)
      if (!decoded) return null
      return decoded.kind === "png"
        ? await renderTileImage(sharp, decoded.data)
        : await renderTileImage(sharp, decoded.data, {
            raw: { width: decoded.width, height: decoded.height, channels: 4 },
          })
    } catch {
      return null
    }
  }
}

async function pruneOldSprites(dir: string, workspaceId: string): Promise<void> {
  try {
    const prefix = `${workspaceId}-`
    const candidates = (
      await readdir(dir)
    ).filter((name) => name.startsWith(prefix) && name.endsWith(".webp"))
    const withTime = await Promise.all(
      candidates.map(async (name) => ({
        name,
        mtime: (await stat(path.join(dir, name))).mtimeMs,
      }))
    )
    withTime.sort((a, b) => b.mtime - a.mtime)
    for (const stale of withTime.slice(KEEP_VERSIONS)) {
      await rm(path.join(dir, stale.name), { force: true })
    }
  } catch {
    // 旧版本清理失败只占用磁盘，不影响新版本使用
  }
}

async function generate(
  dir: string,
  workspaceId: string,
  version: string,
  sites: SpriteSite[]
): Promise<void> {
  const state = states.get(workspaceId)
  if (!state || state.generating) return
  state.generating = version
  const previous = state.manifest
  // 闭包内无法保留 previous 的类型收窄，单独取一个常量
  const prev = previous
  const previousAttempts = previous?.version === version ? previous.attempts : 0
  const previousDeferredRounds = previous?.version === version ? previous.deferredRounds : 0
  const recheckNulls =
    previous !== null && Date.now() - previous.generatedAt >= NULL_RECHECK_MS
  const startedAt = Date.now()

  try {
    const sharp = await loadSharp()
    if (!sharp) return

    // 上一版雪碧图：图标来源没有变化的站点直接从中裁出像素，不必重新抓取与解码
    //（内容版本变化时同样沿用，只抓取新增或图标来源变化的站点）
    let previousPixels: Buffer | null = null
    if (previous?.imageVersion) {
      const file = await readSpriteFile(workspaceId, previous.imageVersion)
      if (file) {
        previousPixels = await sharp(file).ensureAlpha().raw().toBuffer()
      }
    }

    const cells: Record<string, SpriteCell | null> = {}
    const sources: Record<string, string> = {}
    // cell 为 null 的是本轮新抓取的网格，位置在抓取结束后统一分配
    const tiles: Array<{ input: Buffer; cell: SpriteCell | null } | null> = new Array(
      sites.length
    ).fill(null)
    const deferred: string[] = []
    const queue: number[] = []

    sites.forEach((site, index) => {
      const source = siteSourceKey(site)
      sources[site.id] = source
      // 非白名单的自定义图标地址由浏览器直连，雪碧图不覆盖，不写键
      if (!isServerFetchable(site)) return

      const carried =
        prev && prev.sources[site.id] === source ? prev.cells[site.id] : undefined
      const wasDeferred = prev !== null && prev.deferred.includes(site.id)
      const mustRefetch =
        carried === undefined ||
        (carried === null && (wasDeferred || recheckNulls)) ||
        (carried !== null && previousPixels === null)

      if (mustRefetch) {
        queue.push(index)
        return
      }
      cells[site.id] = carried
      if (carried) {
        tiles[index] = {
          input: extractTile(previousPixels as Buffer, SPRITE_COLS * SPRITE_CELL, carried),
          cell: carried,
        }
      }
    })

    let cursor = 0
    const worker = async () => {
      while (cursor < queue.length) {
        // 超出时间预算后不再发起新的上游抓取
        if (Date.now() - startedAt > GENERATION_BUDGET_MS) return
        const index = queue[cursor++]
        const site = sites[index]
        const tile = await renderTile(sharp, site)
        if (tile) {
          tiles[index] = { input: tile, cell: null }
        } else {
          // 已尝试但取不到图标：记为空位，前台直接显示首字母占位，不再逐个请求代理接口
          cells[site.id] = null
        }
      }
    }
    await Promise.all(
      Array.from({ length: Math.min(FETCH_CONCURRENCY, queue.length) }, () => worker())
    )
    // 预算内没处理到的站点同样先记为空位，并延后到下一轮补齐：
    // 页面缓存里不能留下成百上千个逐图标请求
    for (let i = cursor; i < queue.length; i++) {
      const site = sites[queue[i]]
      cells[site.id] = null
      deferred.push(site.id)
    }

    // 为新网格分配位置：跳过沿用结果已占用的网格，站点顺序变化时互不覆盖
    const used = new Set<string>()
    let rows = Math.ceil(sites.length / SPRITE_COLS)
    for (const cell of Object.values(cells)) {
      if (cell) {
        used.add(`${cell.x},${cell.y}`)
        rows = Math.max(rows, cell.y + 1)
      }
    }
    let slot = 0
    const takeSlot = (): SpriteCell | null => {
      while (slot < rows * SPRITE_COLS) {
        const cell = { x: slot % SPRITE_COLS, y: Math.floor(slot / SPRITE_COLS) }
        slot += 1
        if (!used.has(`${cell.x},${cell.y}`)) {
          used.add(`${cell.x},${cell.y}`)
          return cell
        }
      }
      return null
    }
    for (let index = 0; index < sites.length; index++) {
      const tile = tiles[index]
      if (!tile || tile.cell) continue
      const cell = takeSlot()
      if (!cell) {
        tiles[index] = null
        continue
      }
      tile.cell = cell
      cells[sites[index].id] = cell
    }

    const composited = tiles.filter(
      (tile): tile is { input: Buffer; cell: SpriteCell } => tile !== null && tile.cell !== null
    )
    let imageVersion: string | null = null
    if (composited.length > 0) {
      // 直接把 64px 网格逐行拷进整张画布后一次编码，比对数百张小图做 composite 更快
      const width = SPRITE_COLS * SPRITE_CELL
      const height = rows * SPRITE_CELL
      const canvas = Buffer.alloc(width * height * 4)
      for (const { input, cell } of composited) {
        const left = cell.x * SPRITE_CELL
        const top = cell.y * SPRITE_CELL
        for (let row = 0; row < SPRITE_CELL; row++) {
          const from = row * SPRITE_CELL * 4
          input.copy(canvas, ((top + row) * width + left) * 4, from, from + SPRITE_CELL * 4)
        }
      }
      const buffer = await sharp(canvas, { raw: { width, height, channels: 4 } })
        .webp({ quality: 82 })
        .toBuffer()
      imageVersion = crypto.createHash("sha1").update(buffer).digest("hex")
      await writeFileAtomic(dir, spriteFileName(workspaceId, imageVersion), buffer)
      await pruneOldSprites(dir, workspaceId)
    }

    const missing = Object.values(cells).filter((cell) => cell === null).length
    const manifest: Manifest = {
      version,
      imageVersion,
      rows,
      cells,
      sources,
      deferred,
      deferredRounds: deferred.length > 0 ? previousDeferredRounds + 1 : 0,
      missing,
      attempts: previousAttempts + 1,
      generatedAt: Date.now(),
    }
    await writeFileAtomic(dir, manifestFileName(workspaceId), Buffer.from(JSON.stringify(manifest)))
    // 页面里引用的是图片版本与各站点的网格位置，两者任一变化都需要重新渲染
    const affectsPages =
      previous?.imageVersion !== manifest.imageVersion ||
      JSON.stringify(previous?.cells) !== JSON.stringify(manifest.cells)
    state.manifest = manifest
    if (affectsPages) {
      try {
        spriteUpdateListener?.(workspaceId)
      } catch {
        // 通知失败不影响雪碧图本身
      }
    }
    if (deferred.length > 0 && manifest.deferredRounds < MAX_DEFERRED_ROUNDS) {
      // 预算不足时自行衔接下一轮：公共页面有缓存，不一定很快再有渲染来触发补齐
      const timer = setTimeout(() => {
        void generate(dir, workspaceId, version, sites)
      }, RETRY_INTERVAL_MS)
      timer.unref?.()
    }
  } catch (error) {
    logger.warn("[icon-sprite] generation failed:", error)
  } finally {
    state.generating = null
  }
}

// 读取当前可用的雪碧图；版本落后于站点内容、仍有未处理站点或到了定期复查时，顺带触发一次后台重生成
export async function getIconSprite(
  workspaceId: string,
  sites: SpriteSite[]
): Promise<SpriteAssignment | null> {
  if (sites.length === 0 || !SAFE_WORKSPACE_ID.test(workspaceId)) return null
  const dir = await resolveSpriteDir()
  if (!dir) return null

  const state = getState(dir, workspaceId)
  await state.loaded
  const version = computeSpriteVersion(sites)

  const now = Date.now()
  const lastAttempt = state.lastAttempt
  const throttled =
    lastAttempt !== null &&
    lastAttempt.version === version &&
    now - lastAttempt.at < RETRY_INTERVAL_MS
  if (!state.generating && !throttled) {
    const manifest = state.manifest
    const age = now - (manifest?.generatedAt ?? 0)
    const outdated = manifest?.version !== version
    // 上一轮因预算不足留下的站点尽快补齐；已确认无图标的站点按固定间隔复查
    const hasDeferred =
      manifest !== null &&
      manifest.deferred.length > 0 &&
      manifest.deferredRounds < MAX_DEFERRED_ROUNDS &&
      age >= RETRY_INTERVAL_MS
    const recheckDue =
      manifest !== null &&
      manifest.version === version &&
      manifest.missing > 0 &&
      age >= NULL_RECHECK_MS
    if (outdated || hasDeferred || recheckDue) {
      state.lastAttempt = { version, at: now }
      void generate(dir, workspaceId, version, sites)
    }
  }

  const manifest = state.manifest
  if (!manifest || !manifest.imageVersion) return null
  return {
    view: {
      url: `/api/icon-sprite?ws=${encodeURIComponent(workspaceId)}&v=${manifest.imageVersion}`,
      cols: SPRITE_COLS,
      rows: manifest.rows,
    },
    cells: manifest.cells,
  }
}

export async function readSpriteFile(
  workspaceId: string,
  version: string
): Promise<Buffer | null> {
  if (!SAFE_WORKSPACE_ID.test(workspaceId) || !VERSION_PATTERN.test(version)) return null
  const dir = await resolveSpriteDir()
  if (!dir) return null
  try {
    return await readFile(path.join(dir, spriteFileName(workspaceId, version)))
  } catch {
    return null
  }
}

// 当前清单指向的雪碧图文件丢失时清掉内存清单，下一次渲染会重新触发生成；
// 请求的是已被淘汰的旧版本时无需处理
export function forgetSprite(workspaceId: string, imageVersion: string): void {
  const state = states.get(workspaceId)
  if (state && state.manifest?.imageVersion === imageVersion) {
    state.manifest = null
    state.lastAttempt = null
  }
}
