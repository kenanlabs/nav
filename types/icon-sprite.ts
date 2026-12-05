// 图标雪碧图的前后端共享类型（不含服务端实现，供客户端组件引用）
export interface SpriteCell {
  x: number
  y: number
}

export interface SpriteView {
  url: string
  cols: number
  rows: number
}
