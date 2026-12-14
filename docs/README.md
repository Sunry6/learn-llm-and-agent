# copilot-code 设计文档

基于 GitHub Copilot 企业版（`@microsoft/copilot-sdk`）的任务驱动型 ADE（Agentic Development Environment），Electron 桌面应用，支持 macOS / Windows。

> 状态：设计阶段，尚无项目代码。

| 文档 | 内容 |
|---|---|
| [product-design.md](product-design.md) | 定位、领域模型（设计/构建/交付三段）、产出物、界面结构、多语言、上下文/缓存/成本、对话模式 |
| [architecture.md](architecture.md) | 进程划分、AgentRuntime、连接器、Harness 编译、存储、安全边界、打包分发 |
| [roadmap.md](roadmap.md) | P0–P4 分期与验收标准、待确认、待讨论 |
| [research-and-decisions.md](research-and-decisions.md) | 同类项目调研、环境与流程事实、决策日志、P0 结果、设计 review 记录 |
| [agentic-sdlc-research.md](agentic-sdlc-research.md) | Agentic SDLC 调研：定义、风险与度量、五家厂商（Anthropic / OpenAI / Google / Microsoft / xAI）深挖与对比、对本项目的启示 |
| [../p0/](../p0/) | P0 验证脚本（macOS / Windows 通用） |
| [prototypes/](prototypes/) | 可交互 HTML 原型（浏览器直接打开，自动跟随系统明/暗主题） |

## 原型索引

| 文件 | 展示 |
|---|---|
| `01-main-ui.html` | 早期主界面布局（**已过时**，以 product-design.md §7“界面结构”为准：对话为唯一主界面） |
| `02-deploy-pipeline.html` | 部署泳道：repo × 流水线阶段（PR 合并 / Actions / ci / release / cd） |
| `03-selftest-deploy-handoff.html` | 自测 → 部署 → 提测的交互动画 |
| `04-inbox-release-design-review.html` | 待办收件箱、Release 总览、设计评审页 |
| `05-context-and-cache.html` | 上下文占用 / 压缩 / 缓存命中率面板（重点已调整为成本、缓存断点、固定开销，见 product-design.md §8） |
| `06-chat-mode.html` | Orca 式对话模式：流式回复、实时状态块、消息导航条、排队、中断、模型/权限菜单、`@` 和 `/` |
