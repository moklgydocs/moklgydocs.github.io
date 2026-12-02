---
title: 大模型基础
icon: fa6-solid:brain
index: true
order: 1
category:
  - 面试题
  - AI 面试
tag:
  - AI
  - Agent
---

# 大模型基础

> 面试的第一层筛子：能不能把 Transformer、注意力、Tokenizer、微调与推理优化讲清楚。这一章是后面所有 Agent 话题的底座。

| 页面 | 核心考点 |
|------|----------|
| [01.大模型基础与Transformer](./01.大模型基础与Transformer.md) | Transformer 结构、自注意力推导、位置编码 / RoPE、BPE 与 WordPiece、解码策略（Greedy / Beam / Top-K / Top-P）、Scaling Laws、MHA / MQA / GQA、MoE、涌现能力；附模型选型口径与大模型基础综合题库 |
| [02.微调与对齐](./02.微调与对齐.md) | 全量微调 vs PEFT、LoRA / QLoRA、指令微调、灾难性遗忘、SFT 数据构造、RLHF / DPO / GRPO 的区别与适用边界 |
| [03.量化与推理优化](./03.量化与推理优化.md) | KV Cache 与显存估算、INT8 / INT4 / GPTQ / AWQ、FlashAttention、PagedAttention、Continuous Batching、投机采样、蒸馏、流式输出与线上监控 |
| [04.向量与Embedding](./04.向量与Embedding.md) | Embedding 生成原理、稀疏 vs 稠密、余弦 / 点积 / 欧氏距离、HNSW、维度与成本、向量漂移、混合检索 |
| [05.多模态](./05.多模态.md) | VLM、CLIP 对比学习、扩散模型、多模态 RAG 扩展、模态对齐难点 |

---

返回 [AI 面试题总览](../README.md)。
