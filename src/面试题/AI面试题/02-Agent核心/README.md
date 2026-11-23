---
title: Agent 核心
icon: fa6-solid:robot
index: true
order: 2
category:
  - 面试题
  - AI 面试
tag:
  - AI
  - Agent
---

# Agent 核心

> Agent 岗的面试主战场。概念题只是开场，真正的分水岭在「范式怎么选、上下文怎么管、多 Agent 什么时候不要用」。

| 页面 | 核心考点 |
|------|----------|
| [01.Agent基础概念](./01.Agent基础概念.md) | Agent 定义与四要素、与 ChatBot / Workflow 的边界、工作流程、分类、设计模式（主管 / 编排 / 反思）、常见风险与落地前置条件 |
| [02.推理范式与规划](./02.推理范式与规划.md) | ReAct 的 Thought-Action-Observation 循环、Plan-and-Execute、Reflexion、LATS 树搜索、CoT 与 ReAct 的关系、规划能力怎么赋予 |
| [03.框架选型与LangGraph](./03.框架选型与LangGraph.md) | LangChain 抽象与 AgentExecutor、LangGraph 状态机与条件边、AutoGen / CrewAI 气质差异、Dify 等平台选型、何时不该用框架 |
| [04.Prompt工程](./04.Prompt工程.md) | 设计原则、Few-shot、CoT / 自洽性、结构化输出、System Prompt 分层、Prompt 注入与越狱防御、模板化与版本管理 |
| [05.记忆系统](./05.记忆系统.md) | 短期 / 长期记忆、摘要压缩、情景与语义记忆、记忆检索与打分、Generative Agents 检索思想、生产中记忆污染 |
| [06.上下文工程](./06.上下文工程.md) | 上下文窗口管理、裁剪与压缩、Prompt Caching、长上下文 vs RAG、上下文注入攻击、父子 Agent 上下文隔离 |
| [07.多智能体系统](./07.多智能体系统.md) | 协作模式、通信机制、任务分配与冲突解决、状态同步、死循环与容错、评估与「要不要上多 Agent」的决策 |

---

返回 [AI 面试题总览](../README.md)。
