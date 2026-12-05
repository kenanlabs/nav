"use client"

import dynamic from "next/dynamic"

const LucideIconByName = dynamic(
  () => import("@/components/lucide-icon-by-name").then((m) => m.LucideIconByName)
)

interface DeferredLucideIconProps {
  name: string
  className?: string
  size?: number
}

export function DeferredLucideIcon({ name, className, size }: DeferredLucideIconProps) {
  return <LucideIconByName name={name} className={className} size={size} />
}
