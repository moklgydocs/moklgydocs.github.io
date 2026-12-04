import { hopeTheme, navbar, sidebar } from "vuepress-theme-hope";
import { navbarConfig } from "./navbar.js";
import { sidebarGroups } from "./sidebar.js";
import { SITE_DIRS, SITE_ENTRIES, SITE_PACKAGE } from "./sites/registry.js";

/** 取导航项对应的顶层目录（"/backend/" → "backend"） */
const topDir = (value: unknown): string =>
  String(value ?? "")
    .replace(/^\//, "")
    .split("/")[0];

/** 导航项按站点裁剪：有自身路径的直接判定；纯分组（无 prefix/link）递归裁剪子项 */
const cutNav = (item: any, dirs: string[]): any => {
  if (!item || typeof item !== "object") return null;
  const own = item.prefix ?? item.link;
  if (own) return dirs.includes(topDir(own)) ? item : null;
  const kids = (item.children ?? [])
    .map((kid: any) => (typeof kid === "string" ? kid : cutNav(kid, dirs)))
    .filter((kid: any) => kid != null);
  return kids.length ? { ...item, children: kids } : null;
};

/** 本站导航 = 首页 + 本站栏目 + 站点导航下拉 + 关于我 */
const siteNavbar = (site: string) => {
  const dirs = SITE_DIRS[site] ?? [];
  const own = navbarConfig
    .map((item: any) => (typeof item === "string" ? null : cutNav(item, dirs)))
    .filter((item: any) => item != null);
  // 单站离线包(TV 语言版)只装了部分分片:站点导航按包内容过滤,首页/关于我 指向门户,
  // 门户不在包里时一并去掉,否则点了必然落到不存在的页面。
  const siteOfLink = (link: string): string =>
    link === "/" ? "portal" : link.replace(/^\//, "").split("/")[0];
  const entries = SITE_PACKAGE.length
    ? SITE_ENTRIES.filter((entry: { link: string }) =>
        SITE_PACKAGE.includes(siteOfLink(entry.link)),
      )
    : SITE_ENTRIES;
  const withPortal = !SITE_PACKAGE.length || SITE_PACKAGE.includes("portal");
  return navbar([
    withPortal ? "/" : `/${site}/`,
    ...own,
    ...(entries.length > 1
      ? [
          {
            text: "站点导航",
            icon: "fa6-solid:compass",
            children: entries,
          },
        ]
      : []),
    ...(withPortal
      ? [
          {
            text: "关于我",
            icon: "fa6-solid:user",
            link: "/portfolio",
          },
        ]
      : []),
  ]);
};

/** 侧栏分组按站点裁剪：纯分组（无 prefix）保留父级、递归裁剪子项 */
const cutSidebar = (group: any, dirs: string[]): any => {
  if (!group || typeof group !== "object") return null;
  if (group.prefix) {
    return dirs.some((dir) => String(group.prefix).startsWith(`${dir}/`)) ? group : null;
  }
  const kids = (group.children ?? [])
    .map((kid: any) => (typeof kid === "string" ? kid : cutSidebar(kid, dirs)))
    .filter((kid: any) => kid != null);
  return kids.length ? { ...group, children: kids } : null;
};

/** 本站侧栏 = 只保留本站目录对应的分组 */
const siteSidebar = (site: string) => {
  const dirs = SITE_DIRS[site] ?? [];
  const groups = sidebarGroups
    .map((group: any) => cutSidebar(group, dirs))
    .filter((group: any) => group != null);
  return sidebar({ "/": groups });
};

export const createTheme = (site: string) =>
  hopeTheme({
    author: {
      name: "Moklgy",
      url: "https://github.com/moklgydocs",
    },
    themeColor: {
      blue: "#2196f3",
      cyan: "#00ffcc",
      red: "#f26d6d",
      green: "#3eaf7c",
      orange: "#fb9b5f",
    },
    logo: "/logo.svg",
    repo: "moklgydocs/moklgydocs.github.io",
    docsDir: "src",
    navbar: siteNavbar(site),
    sidebar: siteSidebar(site),

    footer: "Transmission Clear",
    displayFooter: false,

    metaLocales: {
      editLink: "在 GitHub 上编辑此页",
    },

    markdown: {
      align: true,
      attrs: true,
      codeTabs: true,
      component: true,
      demo: true,
      figure: true,
      gfm: true,
      imgLazyload: true,
      imgSize: true,
      include: true,
      mark: true,
      math: {
        type: "katex",
      },
      spoiler: true,
      sub: true,
      sup: true,
      tabs: true,
      tasklist: true,
      vPre: true,
      highlighter: {
        type: "shiki",
        theme: "one-dark-pro",
      },
      mermaid: true,
    },

    encrypt: {
      config: {
        "/linux/配置云服务器.html": ["967552"],
      },
    },

    plugins: {
      // 注意：theme-hope 把 git:false 当作「build 时用默认配置启用」，
      // 默认 createdTime/updatedTime/contributors 全开 → 每篇页面 spawn 一次
      // `git log --follow`，2845 篇就是 2845 个 git 进程，CI 直接被拖死。
      // 四项全关才会命中插件里那个早退分支，彻底不调 git。
      git: {
        createdTime: false,
        updatedTime: false,
        contributors: false,
        changelog: false,
      },
      slimsearch: {
        locales: {
          "/": {
            placeholder: "搜索...",
          },
        },
      },
      components: {
        components: ["Badge", "VPCard"],
      },
      icon: {
        prefix: "fa6-solid:",
      },
      comment: {
        provider: "Giscus",
        repo: "moklgydocs/moklgydocs.github.io",
        repoId: "R_kgDOOgzE7A",
        category: "General",
        categoryId: "DIC_kwDOOgzE7M4C57ms",
      },
    },
  });
