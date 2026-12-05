"use client"

import React from "react"
import * as LucideIcons from "lucide-react"

interface LucideIconByNameProps {
  name: string
  className?: string
  size?: number
}

export function LucideIconByName({ name, className, size }: LucideIconByNameProps) {
  let IconComponent = (LucideIcons as Record<string, unknown>)[name]

  // 如果名称大小写不一致，尝试忽略大小写匹配
  if (!IconComponent) {
    const lower = name.toLowerCase()
    const foundKey = Object.keys(LucideIcons).find((k) => k.toLowerCase() === lower)
    if (foundKey) {
      IconComponent = (LucideIcons as Record<string, unknown>)[foundKey]
    }
  }

  if (IconComponent && (typeof IconComponent === "function" || typeof IconComponent === "object")) {
    const Component = IconComponent as React.ComponentType<{
      className?: string
      size?: number
      style?: React.CSSProperties
    }>
    return <Component className={className} size={size} />
  }

  return null
}
