"use client"

import { createContext, useContext, type ReactNode } from "react"
import { defaultSettings, type PublicSettings } from "@/lib/client-settings"

const PublicSettingsContext = createContext<PublicSettings | null>(null)

export function PublicSettingsProvider({
  initialSettings,
  children,
}: {
  initialSettings: PublicSettings
  children: ReactNode
}) {
  return (
    <PublicSettingsContext.Provider value={initialSettings}>
      {children}
    </PublicSettingsContext.Provider>
  )
}

export function usePublicSettings(): PublicSettings {
  return useContext(PublicSettingsContext) ?? defaultSettings
}
