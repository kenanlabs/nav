import { Inter } from "next/font/google";
import "../../app/globals.css";
import { Toaster as SonnerToaster } from "sonner"
import { ThemeProvider } from "@/components/theme-provider/theme-provider"
import { NextIntlClientProvider } from "next-intl"
import { getLocale, getMessages } from "next-intl/server"
import { htmlLang } from "@/lib/i18n"
import { getAnimationsEnabled } from "@/lib/settings"
import { CARD_DENSITY_STORAGE_KEY } from "@/lib/card-density"
import { AnimationSync } from "@/components/theme-provider/animation-sync"
import { AdminAuthProvider } from "@/components/auth/admin-auth-provider"

const inter = Inter({ subsets: ["latin"] });

// 文档外壳（<html>/<body> 与全局 Provider）：两套根布局共用，见 app/(root)/layout.tsx
// 与 app/[locale]/layout.tsx。调用方必须先 setRequestLocale，本组件不再读取请求
export default async function RootShell({ children }: Readonly<{ children: React.ReactNode }>) {
  const [locale, messages, animationsEnabled] = await Promise.all([
    getLocale(),
    getMessages(),
    getAnimationsEnabled(),
  ])

  return (
    <html lang={htmlLang(locale)} data-animations={animationsEnabled ? "true" : "false"} suppressHydrationWarning>
      {/* eslint-disable-next-line @next/next/no-head-element -- 文档外壳不是 layout 文件，需显式写出 head */}
      <head>
        {/* 卡片密度取自 localStorage，必须在首帧前写到 <html data-density>：
            站点卡片由服务端渲染、靠 CSS 切换布局，等客户端挂载后再写会先闪一帧标准布局 */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              '(function(){try{var d=localStorage.getItem("' + CARD_DENSITY_STORAGE_KEY + '");' +
              'document.documentElement.setAttribute("data-density",d==="compact"||d==="overview"?d:"standard")}catch(e){' +
              'document.documentElement.setAttribute("data-density","standard")}})();',
          }}
        />
        {/*
          esbuild keepNames 兜底：Vercel / Cloudflare（OpenNext）构建链会把
          next-themes 的主题引导内联脚本改写为带 __name(fn, "fn") 调用的形式，
          但该 helper 只存在于服务端 bundle，浏览器执行内联脚本时抛
          ReferenceError: __name is not defined，水合整体失败（表现为回到顶部
          按钮不出现等交互失效）。此处最早注入无操作 polyfill：
          未被改写的环境不受影响，被改写的环境恢复可用。
        */}
        <script
          dangerouslySetInnerHTML={{
            __html: 'window.__name=window.__name||function(f){return f};',
          }}
        />
      </head>
      <body className={inter.className}>
        {/* 资源提示：提前建立第三方连接，降低图标接口的首字节延迟（诗词接口 preconnect 随插件化移除）。
            管理员自定义代码（头部/尾部）由前台公共布局注入（components/public/public-shell.tsx），仅对导航页生效 */}
        <link rel="dns-prefetch" href="https://favicon.im" />
        <link rel="dns-prefetch" href="https://www.google.com" />
        <NextIntlClientProvider locale={locale} messages={messages}>
          <ThemeProvider
            attribute="class"
            defaultTheme="system"
            enableSystem
            disableTransitionOnChange
          >
            {/* 管理员身份不再在服务端读取：静态页面的 HTML 对所有访客相同，登录态由客户端挂载后探测 */}
            <AdminAuthProvider>
              {children}
              <SonnerToaster position="bottom-right" richColors />
              <AnimationSync />
            </AdminAuthProvider>
          </ThemeProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
