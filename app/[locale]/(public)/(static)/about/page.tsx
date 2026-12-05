import type { Metadata } from "next"
import { setRequestLocale } from "next-intl/server"
import { getTranslations } from "next-intl/server"
import { getDefaultWorkspace } from "@/lib/workspace"
import { resolveRequestLocale } from "@/lib/request-locale"
import { getAboutPageForWorkspace } from "@/lib/public-data"
import { AboutView } from "@/components/public/about-view"

type AboutPageProps = { params: Promise<{ locale: string }> }

export async function generateMetadata({ params }: AboutPageProps): Promise<Metadata> {
  setRequestLocale(await resolveRequestLocale((await params).locale))
  const [about, t] = await Promise.all([getAboutPageForWorkspace(await getDefaultWorkspace()), getTranslations("about")])
  return {
    title: `${t("title")} - ${about.siteName}`,
  }
}

export default async function AboutPage({ params }: AboutPageProps) {
  setRequestLocale(await resolveRequestLocale((await params).locale))
  const workspace = await getDefaultWorkspace()
  return <AboutView workspace={workspace} />
}
