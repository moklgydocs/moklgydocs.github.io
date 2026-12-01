import { hopeTheme } from "vuepress-theme-hope";
import navbar from "./navbar.js";
import sidebar from "./sidebar.js";

export default hopeTheme({
  author: {
    name: "Moklgy",
    url: "https://github.com/moklgydocs",
  },
  themeColor: {
    blue: "#2196f3",
    cyan: "#00ffcc", // Added cyber cyan
    red: "#f26d6d",
    green: "#3eaf7c",
    orange: "#fb9b5f",
  },

  logo: "/logo.svg",

  repo: "moklgydocs/moklgydocs.github.io",

  docsDir: "src",

  navbar,
  sidebar,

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
    // plantuml: true,  // 未使用，关闭以节省构建内存
    spoiler: true,
    sub: true,
    sup: true,
    tabs: true,
    tasklist: true,
    vPre: true,
    highlighter: {
      type: "shiki",
      theme: "one-dark-pro", // 苹果浅色
    },
    mermaid: true,
  },

  encrypt: {
    config: {
      "/Linux/配置云服务器.html": ["967552"],
    },
  },

  plugins: {
    git: false,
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
      repo: "moklgydocs/moklgydocs.github.io", // data-repo
      repoId: "R_kgDOOgzE7A", // data-repo-id
      category: "General", // data-category
      categoryId: "DIC_kwDOOgzE7M4C57ms", // data-category-id
    },
  },
});
