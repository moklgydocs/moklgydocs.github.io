import { defineUserConfig } from "vuepress";
import { createTheme } from "./theme.js";
import { findUnit } from "./sites/registry.js";

// 构建单元由环境变量决定：SITE_ID=backend-a pnpm exec vuepress-vite build src --dest .build/backend-a
// 未指定时构建门户站，便于本地 docs:dev 直接起。
const unit = findUnit(process.env.SITE_ID || "portal");

export default defineUserConfig({
  base: "/",
  lang: "zh-CN",
  title: "Moklgy 的异星基站",
  description: "Moklgy 个人文档与技术博客",
  head: [
    ["link", { rel: "icon", href: "/logo.svg" }],
    // 安卓(Capacitor)整页跳转落到 /xxx/index.html 时,在 VuePress 启动前把地址改回目录形式 /xxx/,
    // 否则路由表里没有 .../index.html 这条,水合后照样渲 404。见 client.ts 的 hardHref。
    [
      "script",
      {},
      '(function(){try{var p=location.pathname;if(p.length>11&&p.slice(-11)==="/index.html"){history.replaceState(null,"",p.slice(0,-10)+location.search+location.hash)}}catch(e){}})();',
    ],
  ],
  theme: createTheme(unit.site),
  pagePatterns: [...unit.patterns, "!.vuepress", "!node_modules"],
  shouldPrefetch: false,
});
