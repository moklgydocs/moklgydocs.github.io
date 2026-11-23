---
title: 来源与整合说明
icon: fa6-solid:circle-info
index: true
order: 99
category:
  - 面试题
  - AI 面试
tag:
  - AI
  - Agent
---

# 来源与整合说明

## 一、内容来源

本站 AI 面试专栏的全部内容整理自以下三个开源仓库，均为 **MIT License**，允许转载与再分发。原文表述基本保留，仅调整章节组织、合并重复考点，并补充统一的来源标注。

| 仓库 | 作者 | 许可 | 本站使用范围 |
|------|------|------|--------------|
| [bcefghj/ai-agent-interview-guide](https://github.com/bcefghj/ai-agent-interview-guide) | bcefghj | MIT | 九大模块面试八股文、企业招聘分析、开源项目笔记、简历模板、STAR 面试稿、项目问答集、学习路线 |
| [huangguang1999/awesome-ai-knowledge](https://github.com/huangguang1999/awesome-ai-knowledge) | awesome-ai-knowledge contributors | MIT | 11 个专题的快问快答（大模型基础、Agent、RAG、评估、Prompt、微调、工具与 MCP、部署、向量、多模态、应用安全） |
| [Zchary1106/agent-interview-hub](https://github.com/Zchary1106/agent-interview-hub) | Zchary1106 | MIT | 深度专题指南（上下文工程、Agentic RAG、微调、推理优化、安全评估）、公司面经、项目实战、手撕题、学习路线 |

版权归各原作者所有。若原作者不希望内容被转载，请联系删除。

## 二、整合原则

三个仓库的考点高度重叠，直接堆叠会导致同一道题出现 2~3 次。本站按以下规则处理：

1. **同一考点只保留一处主干讲解。** 以系统化八股文为骨架（概念 → 原理 → 问答 → 追问），短问答与专题指南中重复的段落被裁掉。
2. **不同角度互补保留。** 例如 RAG 基础由八股文讲原理，RAG 高阶由场景题库讲排障，视角不同则同时保留。
3. **重复的汇总类文件不再单列。** 原仓库中若干「答案全集 / 题库 / 索引」是对专题内容的二次汇总，已合并进对应专题页。
4. **每页顶部标注来源。** 多来源合并的页面按「原文出处 → 系统讲解 → 快问快答 / 场景题」排列，每段前的引用块标明仓库与原文路径。

### 整合后裁剪的重复段落

下表为自动比对标题相似度后裁剪的小节（同页内已有更完整的同名或近义小节）：

| 页面 | 裁掉的段落 | 原因 |
|------|------------|------|
| 01-大模型基础/02.微调与对齐.md | 二、SFT（Supervised Fine-Tuning） | 与前文「5.2.7 SFT（Supervised Fine-Tuning）流程（典型）」重复 |
| 01-大模型基础/02.微调与对齐.md | 三、LoRA（Low-Rank Adaptation） | 与前文「5.2.2 LoRA（Low-Rank Adaptation）」重复 |
| 01-大模型基础/02.微调与对齐.md | 四、QLoRA | 与前文「5.2.3 QLoRA」重复 |
| 01-大模型基础/02.微调与对齐.md | 5.2 DPO（Direct Preference Optimization） | 与前文「6.2.3 DPO（Direct Preference Optimization）」重复 |
| 01-大模型基础/02.微调与对齐.md | Group Relative Policy Optimization | 与前文「6.2.4 GRPO（Group Relative Policy Optimization）」重复 |
| 01-大模型基础/03.量化与推理优化.md | 2.2 Continuous Batching | 与前文「8.2.3 Continuous Batching（动态批处理）」重复 |
| 01-大模型基础/03.量化与推理优化.md | 2.4 投机采样（Speculative Decoding） | 与前文「8.2.4 Speculative Decoding（投机采样）」重复 |
| 01-大模型基础/03.量化与推理优化.md | 四、MoE (Mixture of Experts) | 与前文「8.2.5 MoE（Mixture of Experts）」重复 |
| 02-Agent核心/01.Agent基础概念.md | 什么是 AI Agent？ | 与前文「1. 什么是 AI Agent」重复 |
| 03-工具与知识增强/01.工具调用与FunctionCalling.md | 什么是 Function Calling？ | 与前文「1.1 什么是 Function Calling」重复 |

### 按主题跳过的小节

下表为「该考点已由本页主干章节完整覆盖」而跳过的小节：

| 页面 | 跳过的段落 | 原因 |
|------|------------|------|
| 01-大模型基础/01.大模型基础与Transformer.md | 1. 什么是词元化(tokenization)?请比较 BPE 和 WordPiece 这两种主流子词切分算法。 | 01-大模型基础.md（tokenizer 已由主干章节讲解） |
| 01-大模型基础/01.大模型基础与Transformer.md | 3. 请解释 Transformer 中的自注意力机制是如何工作的?它为什么比 RNN 更适合处理长序列? | 01-大模型基础.md（attention 已由主干章节讲解） |
| 01-大模型基础/01.大模型基础与Transformer.md | 151. 多头注意力相比单头注意力增加了哪些表达能力，你怎样解释实际作用？ | 通用知识/2026-10-模型与算法面试题与参考答案.md（attention 已由主干章节讲解） |
| 01-大模型基础/03.量化与推理优化.md | 1. 什么是 KV cache?它是如何加速推理的? | 08-部署与推理优化.md（inferopt 已由主干章节讲解） |
| 01-大模型基础/03.量化与推理优化.md | 2. 什么是模型量化(quantization)?它如何减小模型体积、加速推理? | 08-部署与推理优化.md（quant 已由主干章节讲解） |
| 01-大模型基础/03.量化与推理优化.md | 3. 什么是 Flash Attention?它解决了什么问题? | 08-部署与推理优化.md（attention/inferopt 已由主干章节讲解） |
| 01-大模型基础/03.量化与推理优化.md | 10. 什么是模型蒸馏(distillation)?大模型是怎么'教'小模型的? | 08-部署与推理优化.md（inferopt 已由主干章节讲解） |
| 04-工程化与安全/03.安全与治理.md | 2. 如何给 AI Agent 加护栏(guardrails),防止它做出有害操作? | 11-应用实战与安全.md（safety 已由主干章节讲解） |
| 04-工程化与安全/03.安全与治理.md | 5. 如何用沙箱(sandbox)安全地运行一个会执行代码的 Agent? | 11-应用实战与安全.md（safety 已由主干章节讲解） |
| 04-工程化与安全/03.安全与治理.md | 9. LLM 可能把训练数据里的隐私/专有信息泄露出来,如何防止? | 11-应用实战与安全.md（safety 已由主干章节讲解） |

### 未收录的源文件

以下源文件未单独成页，原因是内容与已有页面重复，或属于索引与元数据：

| 源文件 | 处理方式 |
|--------|----------|
| 通用知识/八股文完整答案集.md、通用知识/八股文题库-DataWhale开源.md | 与 01~04 章专题页重复，已合并 |
| 通用知识/核心概念详解与参考答案.md、通用知识/技术知识点汇总.md | 同上，属于跨主题速查汇总 |
| 通用知识/最新AI-Agent面经索引.md、通用知识/Agent高频题证据模型.md、通用知识/2026-10-Agent面试题索引.md | 属于索引与元数据，无独立知识点 |
| 通用知识/2026-10-Agent面经来源与答案资料.md | 面经出处的证据清单，题目本身已在公司面经章节保留 |
| 通用知识/RAG核心知识与面试题.md、通用知识/MCP与工具生态.md、通用知识/LangChain与LangGraph深度解析.md | 讲解口径被同章主干页覆盖，已合并 |
| 通用知识/GitHub热门Agent资源整理.md | 资源清单，与面试复习无直接关系 |
| 01-面试八股文/07-大模型基础.md 的「前沿模型与选型」小节 | 内容偏速查且时效性强，已并入大模型基础页，不再单列 |
| 商汤科技、初创公司、谷歌、微软四个公司页 | 题量偏少，已合并为「其他公司面经」一页 |
| agents/、data/、scripts/、legacy/、diagrams/ | 工程代码与站点资源，非面试内容；图片资源已挑选复制到 assets/ |

## 三、使用与免责

- 内容为社区整理与个人笔记，**不构成标准答案**，也不代表任何公司的官方考察口径。
- 公司面经来自公开分享（牛客、社交平台等），题目与流程可能被转述、简化或改写，请以实际面试为准。
- 建议配合动手项目使用：只背答案在「追问链」环节很容易露馅，[项目实战](../07-项目实战/) 与 [面试实战](../05-面试实战/) 两章提供了可复用的表达框架。