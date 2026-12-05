// ICO 解码为原始像素：sharp（libvips）不支持 ICO，而多数 favicon 服务返回 ICO。
// 仅处理 PNG 内嵌条目与 24/32 位位图条目，覆盖绝大多数 favicon，其余条目跳过。

export type DecodedIcon =
  | { kind: "png"; data: Buffer }
  | { kind: "raw"; data: Buffer; width: number; height: number }

export interface IcoEntry {
  width: number
  height: number
  bitCount: number
  size: number
  offset: number
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const TARGET_SIZE = 64

export function listIcoEntries(buf: Buffer): IcoEntry[] | null {
  if (buf.length < 6) return null
  if (buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1) return null
  const count = buf.readUInt16LE(4)
  if (count === 0 || buf.length < 6 + count * 16) return null

  const entries: IcoEntry[] = []
  for (let i = 0; i < count; i++) {
    const base = 6 + i * 16
    const offset = buf.readUInt32LE(base + 12)
    const size = buf.readUInt32LE(base + 8)
    if (offset < 6 + count * 16 || size === 0 || offset + size > buf.length) continue
    entries.push({
      width: buf[base] || 256,
      height: buf[base + 1] || 256,
      bitCount: buf.readUInt16LE(base + 6),
      size,
      offset,
    })
  }
  return entries.length > 0 ? entries : null
}

export function decodeIcoEntry(buf: Buffer, entry: IcoEntry): DecodedIcon | null {
  const data = buf.subarray(entry.offset, entry.offset + entry.size)
  if (data.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return { kind: "png", data: Buffer.from(data) }
  }
  const raw = decodeBitmapEntry(data, entry)
  return raw ? { kind: "raw", data: raw.data, width: entry.width, height: entry.height } : null
}

function decodeBitmapEntry(
  data: Buffer,
  entry: IcoEntry
): { data: Buffer } | null {
  if (data.length < 40) return null
  const headerSize = data.readUInt32LE(0)
  if (headerSize < 40 || headerSize > data.length) return null
  const width = data.readInt32LE(4)
  const heightField = data.readInt32LE(8)
  const bitCount = data.readUInt16LE(14)
  const compression = data.readUInt32LE(16)
  if (width <= 0 || heightField <= 0 || compression !== 0) return null
  if (bitCount !== 32 && bitCount !== 24) return null
  if (width > 256 || entry.height > 256) return null

  const height = entry.height
  const xorRowBytes = Math.floor((width * bitCount + 31) / 32) * 4
  const maskRowBytes = Math.floor((width + 31) / 32) * 4
  const xorOffset = headerSize
  const maskOffset = xorOffset + xorRowBytes * height
  // 位图高度字段按规范为「图像高度 × 2」（XOR 图 + AND 掩码）；个别文件只写实际高度且不带掩码
  const doubled = heightField === height * 2
  const hasMask = doubled && data.length >= maskOffset + maskRowBytes * height
  if (data.length < xorOffset + xorRowBytes * height) return null

  const out = Buffer.alloc(width * height * 4)
  let hasAlphaChannel = false
  for (let y = 0; y < height; y++) {
    const srcRow = height - 1 - y
    const xorRow = xorOffset + srcRow * xorRowBytes
    const maskRow = maskOffset + srcRow * maskRowBytes
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4
      const masked = hasMask && (data[maskRow + (x >> 3)] & (0x80 >> (x & 7))) !== 0
      if (bitCount === 32) {
        const p = xorRow + x * 4
        if (data[p + 3] > 0) hasAlphaChannel = true
        out[o] = data[p + 2]
        out[o + 1] = data[p + 1]
        out[o + 2] = data[p]
        out[o + 3] = data[p + 3]
      } else {
        const p = xorRow + x * 3
        out[o] = data[p + 2]
        out[o + 1] = data[p + 1]
        out[o + 2] = data[p]
        out[o + 3] = masked ? 0 : 255
      }
    }
  }

  // 与浏览器一致：32 位条目以 alpha 通道为准、不叠加 AND 掩码；
  // 仅当 alpha 通道全为 0（浏览器会渲染成全透明）时才回退到掩码
  if (bitCount === 32 && !hasAlphaChannel) {
    for (let y = 0; y < height; y++) {
      const maskRow = maskOffset + (height - 1 - y) * maskRowBytes
      for (let x = 0; x < width; x++) {
        const o = (y * width + x) * 4
        out[o + 3] = hasMask && (data[maskRow + (x >> 3)] & (0x80 >> (x & 7))) !== 0 ? 0 : 255
      }
    }
  }

  return { data: out }
}

// 条目优先级：不超过目标尺寸的取最大者，其余按由小到大排在后面
function orderEntries(entries: IcoEntry[]): IcoEntry[] {
  const within = entries.filter((e) => e.width <= TARGET_SIZE && e.height <= TARGET_SIZE)
  const beyond = entries.filter((e) => e.width > TARGET_SIZE || e.height > TARGET_SIZE)
  return [
    ...within.sort((a, b) => b.width * b.height - a.width * a.height),
    ...beyond.sort((a, b) => a.width * a.height - b.width * b.height),
  ]
}

export function decodeIco(buf: Buffer): DecodedIcon | null {
  const entries = listIcoEntries(buf)
  if (!entries) return null
  for (const entry of orderEntries(entries)) {
    const decoded = decodeIcoEntry(buf, entry)
    if (decoded) return decoded
  }
  return null
}
