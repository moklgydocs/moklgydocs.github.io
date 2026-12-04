// 子站注册表：站点 → 目录 → 构建单元（分片）。
// 单一权威源：config.ts 按 SITE_ID 取 patterns，theme.ts 按站点过滤 navbar/sidebar，CI 按 UNITS 生成矩阵。

export interface Unit {
  /** 构建单元 id，CI 里通过 SITE_ID 传入 */
  id: string;
  /** 归属站点 */
  site: string;
  /** 本站点内的页面匹配串（相对 src/） */
  patterns: string[];
}

/** 站点 → 内容目录（站点边界，决定 navbar/sidebar 归属） */
export const SITE_DIRS: Record<string, string[]> = {
  portal: [],
  interview: ["interview"],
  backend: ["backend", "architecture"],
  business: ["business"],
  frontend: ["frontend"],
  "ai-eng": ["ai-eng"],
  ai: ["ai-kb", "ai-agent", "ai-agent-internals", "d2l"],
  lang: ["lang"],
  cs: ["cs", "linux", "ops"],
};

/** 本次打包实际包含的站点（逗号分隔）。不设 = 全部，用于 TV/单站离线包。
 *  例：语言版 TV 包只装了 lang-a/lang-b 两片，站点导航里其余 8 个入口指向不存在的页面。 */
export const SITE_PACKAGE: string[] = (process.env.SITE_PACKAGE || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

/** 站点入口（导航里的「站点导航」下拉） */
export const SITE_ENTRIES = [
  { text: "门户", icon: "fa6-solid:house", link: "/" },
  { text: "面试题", icon: "fa6-solid:file-circle-question", link: "/interview/" },
  { text: "后端开发", icon: "fa6-solid:code", link: "/backend/" },
  { text: "业务系统", icon: "fa6-solid:building", link: "/business/" },
  { text: "前端开发", icon: "fa6-solid:laptop-code", link: "/frontend/" },
  { text: "AI 工程", icon: "fa6-solid:brain", link: "/ai-eng/" },
  { text: "AI 书籍", icon: "fa6-solid:robot", link: "/ai-kb/" },
  { text: "语言", icon: "fa6-solid:language", link: "/lang/" },
  { text: "计算机与运维", icon: "fa6-solid:server", link: "/cs/" },
];

const all = (dirs: string[]): string[] => dirs.flatMap((d) => [`${d}/**/*.md`, `${d}/*.md`]);

/** 全部构建单元。页数多的站点在这里切分片，单片控制在 ~150-300 页，远离 OOM 边界。 */
export const UNITS: Unit[] = [
  { id: "portal", site: "portal", patterns: ["README.md", "portfolio.md"] },
  { id: "interview", site: "interview", patterns: all(["interview"]) },

  // 后端 585 页 → 2 片（按子目录均分 ~292）
  {
    id: "backend-a",
    site: "backend",
    patterns: [...all(["backend/ASP.NET_Core", "backend/CSharp", "backend/ABP框架", "backend/权限设计", "backend/算法"]), "backend/README.md"],
  },
  {
    id: "backend-b",
    site: "backend",
    patterns: all([
      "backend/数据库",
      "backend/Redis",
      "backend/RabbitMQ",
      "backend/DotNet_IoT",
      "backend/Rust",
      "backend/README.md",
      "architecture",
    ]),
  },

  { id: "business", site: "business", patterns: all(["business"]) },
  { id: "frontend", site: "frontend", patterns: all(["frontend"]) },

  // AI 工程 504 页 → 4 片（按课程序号分段）
  { id: "ai-eng-a", site: "ai-eng", patterns: ["ai-eng/README.md", "ai-eng/0[0-5]*/**/*.md"] },
  { id: "ai-eng-b", site: "ai-eng", patterns: ["ai-eng/0[6-9]*/**/*.md", "ai-eng/1[0-1]*/**/*.md"] },
  { id: "ai-eng-c", site: "ai-eng", patterns: ["ai-eng/1[2-6]*/**/*.md"] },
  { id: "ai-eng-d", site: "ai-eng", patterns: ["ai-eng/1[7-9]*/**/*.md"] },

  // AI 应用 379 页 → 2 片
  {
    id: "ai-a",
    site: "ai",
    patterns: all(["ai-kb", "ai-agent"]),
  },
  {
    id: "ai-b",
    site: "ai",
    patterns: all(["ai-agent-internals", "d2l"]),
  },

  // 语言 425 页 → 2 片（英/日各一片）
  { id: "lang-a", site: "lang", patterns: [...all(["lang/英语"]), "lang/README.md"] },
  { id: "lang-b", site: "lang", patterns: all(["lang/日语"]) },

  // 计算机与运维 373 页 → 1 片
  { id: "cs", site: "cs", patterns: all(["cs", "linux", "ops"]) },
];

export const findUnit = (id: string): Unit => {
  const unit = UNITS.find((u) => u.id === id);
  if (!unit) {
    throw new Error(`[sites] 未知构建单元 SITE_ID=${id}，可用值：${UNITS.map((u) => u.id).join(", ")}`);
  }
  return unit;
};
