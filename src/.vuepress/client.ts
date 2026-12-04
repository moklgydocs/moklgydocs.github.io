import { defineClientConfig, resolveRoute } from "vuepress/client";
import { nextTick } from "vue";
import Test from "./components/Test.vue";
import Note from "./components/Note.vue";
import Tense from "./components/Tense.vue";
import IpaPlayer from "./components/IpaPlayer.vue";
import KanaPlayer from "./components/KanaPlayer.vue";
import VocabTable from "./components/VocabTable.vue";
import ReadingPassage from "./components/ReadingPassage.vue";
import VocabList from "./components/VocabList.vue";
import WordAudio from "./components/WordAudio.vue";
import StickyAudio from "./components/StickyAudio.vue";
import AudioButton from "./components/AudioButton.vue";
import GrammarTip from "./components/GrammarTip.vue";
import GrammarExpandAll from "./components/GrammarExpandAll.vue";
import VerbDrill from "./components/VerbDrill.vue";
import ReadingMode from "./components/ReadingMode.vue";

// 跨分片整页跳转的地址归一化。
// Capacitor 安卓的本地服务(WebViewLocalServer)开着 html5mode:凡是"最后一段不含点"的路径,
// 一律回退到**根** index.html,目录式链接 /backend/ 于是被门户 bundle 接走 → 渲染 404。
// 所以硬跳必须落到真实文件 /backend/index.html,再由 config.ts 的 head 脚本把地址改回 /backend/,
// 让 VuePress 路由表能匹配上。网站/Electron 两端对两种写法都成立,行为一致。
const hardHref = (href: string): string => {
  if (!href.startsWith("/") || href.startsWith("//")) return href;
  const m = /^([^?#]*)(.*)$/.exec(href);
  if (!m) return href;
  return m[1].endsWith("/") ? m[1] + "index.html" + m[2] : href;
};

export default defineClientConfig({
  rootComponents: [ReadingMode],
  enhance({ app, router }) {
    // 旧中文顶层路径 → 新英文前缀。VuePress 会用自己的 404 页覆盖 public/404.html，
    // 所以旧链接兜底放在客户端：整页加载到旧地址时（站点内任意 404 也会走这里），首段命中就跳转。
    if (typeof window !== "undefined") {
      const LEGACY: Record<string, string> = {
        后端开发: "backend",
        架构与设计: "architecture",
        业务系统: "business",
        前端开发: "frontend",
        面试题: "interview",
        AI知识库: "ai-kb",
        从零构建智能体: "ai-agent",
        深入理解AIAgent: "ai-agent-internals",
        动手学深度学习: "d2l",
        语言: "lang",
        计算机学科: "cs",
        Linux: "linux",
        运维与部署: "ops",
      };
      const pathname = decodeURI(window.location.pathname);
      const segments = pathname.split("/").filter(Boolean);
      const legacy = segments.length ? LEGACY[segments[0]] : undefined;
      if (legacy) {
        segments[0] = legacy;
        const target =
          "/" + segments.join("/") + (pathname.endsWith("/") ? "/" : "") + window.location.search + window.location.hash;
        window.location.replace(hardHref(target));
      }
    }
    // 分片构建产物合包后,跨分片链接在本分片路由表中不存在(SPA 客户端导航会渲 404)。
    // 不用路由守卫(往返/bfcache 场景不稳),改在捕获阶段拦截点击:
    // 目标不在本分片路由表 → 阻断 SPA 导航,强制整页加载,目标分片 bundle 接管。
    if (typeof window !== "undefined") {
      window.addEventListener(
        "click",
        (e) => {
          const a = (e.target as HTMLElement).closest?.("a[href]");
          if (!a) return;
          const href = a.getAttribute("href") || "";
          if (!href.startsWith("/") || href.startsWith("//")) return;
          const p = href.split(/[#?]/)[0];
          if (!resolveRoute(p).notFound) return;
          e.preventDefault();
          e.stopPropagation();
          window.location.assign(hardHref(href));
        },
        true,
      );
    }
    // 阅读定位：侧边栏跟随当前文章滚动。
    // theme-hope 只在 route.hash 变化时才滚动侧边栏到激活项（Sidebar.js 的 watchImmediate(route.hash)），
    // 站内普通导航（上一页/下一页、文内跳转）hash 不变不触发，长侧边栏下激活项常在视口外。
    // 这里在每次路由切换后统一补齐（初次整页加载由主题 onMounted 逻辑兜底）。
    // SSR(Node 渲染)没有 window/requestAnimationFrame/document,浏览器专属逻辑必须整体跳过。
    if (typeof window !== "undefined") {
      const scrollSidebarToActive = (path: string): void => {
        const sidebar = document.querySelector<HTMLElement>(".vp-sidebar");
        if (!sidebar) return;
        const links = document.querySelectorAll<HTMLAnchorElement>(
          ".vp-sidebar a.vp-sidebar-link",
        );
        let fallback: HTMLAnchorElement | null = null;
        for (const link of links) {
          if (!link.classList.contains("active")) continue;
          if (link.getAttribute("href") === path) {
            fallback = link;
            break;
          }
          fallback ??= link;
        }
        if (!fallback) return;
        // 激活项已在侧边栏视口内时不打扰，溢出时才滚动并居中
        const { top, bottom } = fallback.getBoundingClientRect();
        const { top: sTop, bottom: sBottom } =
          sidebar.getBoundingClientRect();
        if (top < sTop || bottom > sBottom)
          fallback.scrollIntoView({ block: "center" });
      };
      router.afterEach((to) => {
        void nextTick().then(() =>
          requestAnimationFrame(() => scrollSidebarToActive(to.path)),
        );
      });

      // SPA 懒加载分片失败兜底:部署后 hash 变更 / WebView 内存回收会让路由 chunk
      // 加载失败,表现为"点击无反应"。整页重载目标页即可恢复;
      // sessionStorage 防重入,同一目标只兜底一次,避免死循环。
      router.onError((error, to) => {
        if (!to) return;
        const msg = String((error as Error)?.message ?? "");
        if (!/dynamically imported module/i.test(msg)) return;
        const target = to.fullPath || to.path;
        if (!target) return;
        try {
          const key = "vp-chunk-retry:" + target;
          if (sessionStorage.getItem(key)) return;
          sessionStorage.setItem(key, "1");
        } catch {
          /* 隐私模式下 sessionStorage 可能不可用,直接重载 */
        }
        window.location.assign(hardHref(target));
      });
    }

    app.component("Test", Test);
    app.component("Note", Note);
    app.component("Tense", Tense);
    app.component("IpaPlayer", IpaPlayer);
    app.component("KanaPlayer", KanaPlayer);
    app.component("VocabTable", VocabTable);
    app.component("ReadingPassage", ReadingPassage);
    app.component("VocabList", VocabList);
    app.component("WordAudio", WordAudio);
    app.component("StickyAudio", StickyAudio);
    app.component("AudioButton", AudioButton);
    app.component("GrammarTip", GrammarTip);
    app.component("GrammarExpandAll", GrammarExpandAll);
    app.component("VerbDrill", VerbDrill);
  },
});
