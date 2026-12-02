---
title: 博客拆分为 9 个子站
date: 2026-12-01
status: draft
---

# 博客拆分为 9 个子站（单仓多站点）

## 1. 背景与目标

- 全站 2907 个 md，单次构建必 OOM。CI 已靠 6 段串行分片绕过，但主站那一片仍有约 2263 页，8-25 之后发布再未成功（gh-pages 最后一次部署 = 2026-08-25，11-23 的「AI 面试专栏」未上线）。
- 目标：按内容类型拆成 9 个独立子站，各自独立构建、独立导航、独立搜索索引；共用同一仓库、同一域名、同一份部署产物。
- 非目标：不拆仓库、不拆域名、不改三端（APK/Electron）打包流程。

## 2. 站点划分

| # | 站点 | URL 前缀 | 内容来源（新目录） | 页数 | 构建分片 |
|---|------|---------|-------------------|------|---------|
| 1 | 门户 | `/` | README、portfolio | ~5 | 1 |
| 2 | 面试 | `/interview/` | 面试题（AI 65 / 前端 12 / 后端 7） | 85 | 1 |
| 3 | 后端 | `/backend/` `/architecture/` | 后端开发 576 + 架构与设计 9 | 585 | 2 |
| 4 | 业务系统 | `/business/` | 业务系统 | 268 | 1 |
| 5 | 前端 | `/frontend/` | 前端开发 | 286 | 1 |
| 6 | AI 工程 | `/ai-eng/` | ai-eng（不变） | 504 | 4 |
| 7 | AI 应用 | `/ai-practice/` `/ai-kb/` `/ai-agent/` `/ai-agent-internals/` `/d2l/` | AI实践 155 + AI知识库 38 + 从零构建智能体 32 + 深入理解AIAgent 14 + 动手学深度学习 140 | 379 | 2 |
| 8 | 语言 | `/lang/` | 语言（英语 274 + 日语 150） | 425 | 2 |
| 9 | 计算机运维 | `/cs/` `/linux/` `/ops/` | 计算机学科 190 + Linux 93 + 运维与部署 90 | 373 | 1 |

合计 ≈ 2910 页，与现有 2907 基本对齐（差异来自 README/portfolio 与目录 README 计入方式）。

## 3. 目录重命名（只动 14 个顶层目录）

| 旧 | 新 |
|---|---|
| 后端开发 | backend |
| 架构与设计 | architecture |
| 业务系统 | business |
| 前端开发 | frontend |
| 面试题 | interview |
| AI实践 | ai-practice |
| AI知识库 | ai-kb |
| 从零构建智能体 | ai-agent |
| 深入理解AIAgent | ai-agent-internals |
| 动手学深度学习 | d2l |
| 语言 | lang |
| 计算机学科 | cs |
| Linux | linux |
| 运维与部署 | ops |

- 子目录一律不改名：URL 只变第一段，形如 `/后端开发/CSharp/委托` → `/backend/CSharp/委托`。
- 完整域名/仓库名保持不变。

## 4. 配置架构

```
src/.vuepress/
  config.ts            # 读 SITE_ID，组装最终配置
  themeBase.ts         # hopeTheme 公共部分（logo/markdown/组件/Giscus/搜索）
  sites/
    registry.ts        # id → { patterns, navbar, sidebar, title }
    portal.ts   interview.ts  backend.ts  business.ts  frontend.ts
    ai-eng.ts   ai.ts         lang.ts     cs.ts
  navbar/              # 每站 navbar（含「其他站点」下拉，绝对路径）
  sidebar/             # 每站 sidebar（现 sidebar.ts 2923 行按站点切分）
```

- `config.ts` 不再写死 `pagePatterns`，改为按 `process.env.SITE_ID` 从 registry 取。**彻底移除 CI 里的 sed 改写**（现方案最脆的一环）。
- 构建：`SITE_ID=backend-a pnpm exec vuepress-vite build src --dest .build/backend-a`。
- 每站 navbar 只列本站栏目 + 一个「站点导航」下拉（9 个入口）；门户站 navbar 即全站总目录。

## 5. base 统一为 `/`

- 9 站共用同一路径空间和同一份 `/assets/`，各分片产物 `cp -rn` 合并。
- 跨站链接（`/backend/...`）在合并后天然有效；SPA 路由表仍按分片烘焙，保留 `client.ts` 里现有的「点击拦截 + `router.onError` 兜底」两段逻辑，跨分片点击整页硬跳。
- 三端打包脚本零改动（dist 仍是单棵树）。

## 6. CI 改为矩阵并行

- `strategy.matrix.include` 列出 14 个构建单元（见 §2 分片列），每 job 独立 runner、独立堆（`--max_old_space_size` 8–12G），互不挤占。
- 每 job 上传 artifact `dist-<id>`；一个 `merge` job 下载全部、首个分片作底、其余 `cp -rn`，统一部署 gh-pages。
- 串行 6 段 → 并行 1 段，墙钟时间显著下降，且每片页数控制在 ~150–300，远离 OOM 边界。
- 已知坑保留：`mv` 大目录用 PowerShell / 中文路径、`touch .nojekyll`、`continue-on-error` 的 artifact 上传。

## 7. 旧链接不 404

- 新增 `src/.vuepress/public/404.html`，内嵌 14 条前缀映射（`/后端开发/x` → `/backend/x`），GitHub Pages 自动用它兜底，不生成 2907 个跳转页。
- 站内绝对内链约 89 处（`/后端开发/` 25、`/前端开发/` 62、其余各 1）脚本批量改写；相对链接随文件一起搬家，无需处理。
- `sidebar` 的 `prefix`、`navbar` 的 `link`、`themeBase.ts` 里 `encrypt` 的 `/Linux/配置云服务器.html` 同步改写。

## 8. 验收（不跑本地全量构建）

本机全量构建会 OOM，验收走轻量校验 + CI：

1. **页面守恒**：`find src -name '*.md' | wc -l` 拆分前后一致（2907）。
2. **覆盖完整**：所有 site 的 `pagePatterns` 并集覆盖全部 md，无站点认领遗漏/重复认领。
3. **链接可达**：改写后不存在指向旧中文前缀的站内链接（grep 计数 = 0）。
4. **真渲染**：推送后在 CI 上看 9 站产物与跨站跳转；本机只允许 `docs:dev` 单站抽查。

## 9. 回滚与前提

- 全部改动在新分支 `hopetheme-sites`，`hopetheme` 保留；出问题直接切回。
- 开工前先处理工作区未提交改动（client.ts / theme.ts / config.ts / navbar 相关 / electron / android，共 9 项）：提交或 stash，避免目录重命名打断在途修改。
- 分批落地：阶段一「改名 + 内链改写 + 9 站配置 + CI 矩阵」一次到位；阶段二「404 重定向 + 导航站点化美化」。
