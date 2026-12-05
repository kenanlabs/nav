import type { Metadata } from "next"
import { setRequestLocale } from "next-intl/server"
import { getTranslations } from "next-intl/server"
import { getDefaultWorkspace } from "@/lib/workspace"
import { resolveRequestLocale } from "@/lib/request-locale"
import { getAboutPageForWorkspace } from "@/lib/public-data"
import { AboutView } from "@/components/public/about-view"

export async function generateMetadata(): Promise<Metadata> {
  setRequestLocale(await resolveRequestLocale(undefined))
  const [about, t] = await Promise.all([getAboutPageForWorkspace(await getDefaultWorkspace()), getTranslations("about")])
  return {
    title: `${t("title")} - ${about.siteName}`,
  }
}

export default async function AboutPage() {
  setRequestLocale(await resolveRequestLocale(undefined))
  const workspace = await getDefaultWorkspace()
  return <AboutView workspace={workspace} />
}
