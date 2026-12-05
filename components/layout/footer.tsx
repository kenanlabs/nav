"use client"

import Link from "next/link"
import { useTranslations } from "next-intl"
import { Separator } from "@/components/ui/separator"
import { usePublicSettings } from "@/components/layout/public-settings-provider"
import { PluginFooterSlot, useBuiltinPluginEnabled } from "@/lib/plugins/client"

export function Footer() {
  const settings = usePublicSettings()
  const aboutEnabled = useBuiltinPluginEnabled("about-page")
  const t = useTranslations("footer")

  // 如果设置为不显示底部，返回 null
  if (!settings.showFooter) {
    return null
  }

  return (
    <footer className="w-full border-t bg-background px-4 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-[1600px] w-full py-6">
        <div className="lg:pr-36 lg:pl-2">
          <div className="flex flex-col items-center justify-between space-y-4 sm:flex-row sm:space-y-0">
            <div className="flex flex-col items-center space-y-1 sm:items-start">
              <p className="text-sm text-muted-foreground">
                {settings.footerCopyright}
              </p>
              {/* 备案信息 */}
              {settings.showIcp && settings.icpNumber && (
                <p className="text-xs text-muted-foreground">
                  {settings.icpLink ? (
                    <a
                      href={settings.icpLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:text-foreground"
                    >
                      {settings.icpNumber}
                    </a>
                  ) : (
                    <span>{settings.icpNumber}</span>
                  )}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-center gap-4 sm:justify-end">
              {/* 友情链接 */}
              {settings.footerLinks && settings.footerLinks.length > 0 && (
                <>
                  {settings.footerLinks.map((link, index) => (
                    <a
                      key={index}
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sm text-muted-foreground hover:text-foreground"
                    >
                      {link.name}
                    </a>
                  ))}
                  <Separator orientation="vertical" className="h-4" />
                </>
              )}
              {/* 关于页面 - about-page 插件启用时显示 */}
              {aboutEnabled && (
                <>
                  <Link
                    href="/about"
                    className="text-sm text-muted-foreground hover:text-foreground"
                  >
                    {t("about")}
                  </Link>
                  <Separator orientation="vertical" className="h-4" />
                </>
              )}
              {/* 管理后台链接 - 根据设置显示或隐藏 */}
              {settings.showAdminLink && (
                <a
                  href="/admin"
                  className="text-sm text-muted-foreground hover:text-foreground"
                >
                  {t("admin")}
                </a>
              )}
              {/* 插件注入点：启用的插件在此渲染 footer 链接/内容 */}
              <PluginFooterSlot />
            </div>
          </div>
        </div>
      </div>
    </footer>
  )
}
