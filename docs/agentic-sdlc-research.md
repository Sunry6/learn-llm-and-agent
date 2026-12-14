# Agentic SDLC 调研

> 调研日期：2026-12-14。第 6 节为五家厂商（Anthropic、OpenAI、Google、Microsoft/GitHub、xAI）的深挖。资料以一手来源为主：厂商官方文档、SDK 源码与 README、研究机构原文。外部链接均已确认能访问；关键结论附原文要点。各节注明证据类型：**厂商自述** / **独立研究** / **本仓库实测**。

## 1. 结论先行

1. **“Agentic SDLC”不是标准术语**。没有找到任何标准组织或一手资料给出统一定义，它是行业对“让 agent 参与软件生命周期各阶段”这一做法的统称。各厂商的叫法不同：
   - GitHub 把 agent 定义为“会规划、调用工具、检查结果并调整”的系统，以此区别于普通聊天和固定自动化。
   - Microsoft 用的是“Agentic DevOps”。
2. **核心不是“更多 agent”，而是“agent + 确定性流程 + 权限边界 + 证据”**。各家做法高度一致：
   - 写操作和凭据放在 agent 之外，凭据由应用或流水线持有。
   - 默认只读。
   - 高风险动作必须由人确认。
   - 产出要可追溯。
3. **审批不是安全边界**。GitHub 官方明确写了：审批只是工作流上的便利，有权限的 agent 可以直接调用 API 绕过它。真正的边界是身份与权限、进程和网络隔离。
4. **生产率证据还不能直接外推**。METR 2025 年的随机对照试验发现，资深开源开发者使用 AI 后耗时反而增加 19%；其 2026 年的后续研究也承认，新数据存在选择偏差，不能可靠量化当前效果。
5. **对 copilot-code 最直接的影响**：本次调研顺带发现，SDK 默认的进程内连接会让 agent 的 shell 看到应用进程的全部环境变量，也就是令牌会泄漏，我们原先“runtime 环境变量白名单”的设计在默认连接下不成立。已用 P0 实测证实，并修正了设计（见 §5）。

## 2. 定义与术语

| 来源 | 说法 | 类型 |
|---|---|---|
| GitHub Docs：About GitHub Copilot agents | agent 能自主规划、使用工具、检查结果并迭代，区别于一问一答的聊天和固定步骤的自动化 | 厂商自述 |
| Microsoft Learn：Agentic DevOps Engineer 认证 | 以 “Agentic DevOps” 覆盖交付、监控、反馈环节的 agent 实践 | 厂商自述 |
| Anthropic：Building effective agents | 区分 **workflow**（预定义路径编排 LLM）和 **agent**（LLM 自主决定流程）；建议先用最简单的方案，只有确实需要时才加复杂度 | 厂商工程实践 |

可以这样理解：**Agentic SDLC = 在需求、设计、开发、测试、部署、运维各阶段，让 agent 承担“需要判断”的部分，把“可预定义”的部分留给确定性流程，并由人把关关键节点。**

来源：
- [GitHub：About Copilot agents](https://github.com/github/docs/blob/9fb65586695730468eb620cc391d312f00094793/content/copilot/concepts/agent-capabilities/about-agents/about-github-copilot-agents.md)
- [Microsoft：Agentic DevOps Engineer](https://learn.microsoft.com/en-us/credentials/certifications/agentic-devops-engineer-expert/)
- [Anthropic：Building effective agents](https://www.anthropic.com/engineering/building-effective-agents)

## 3. 各阶段的厂商实践（均为厂商自述）

| 阶段 | 代表做法 | 要点 |
|---|---|---|
| 需求 / 规格 | **Kiro** Specs | 需求、设计、任务拆成三份可追踪文件，任务回链到需求 |
| 需求 → 代码核对 | **Atlassian Rovo Dev** | 在代码评审中把 Jira 验收标准与 PR 对比，逐条标记“满足 / 缺失 / 需人工检查” |
| 开发（异步） | **GitHub Copilot cloud agent**、**Google Jules** | 从 issue 或 PR 接任务，在隔离环境中改代码并开 PR；Jules 在 VM 中克隆仓库，并支持先审阅计划再改代码 |
| 开发（本地） | GitHub Copilot CLI | 面向本地终端的交互式 agent |
| 编排平台 | **GitLab Duo Agent Platform** | 把 issue 转 MR、代码审查、CI 修复做成预定义 flow |
| 仓库自动化 | **GitHub Agentic Workflows** | 默认只读；写操作只能通过声明好的 `safe-outputs`，并经过验证；凭据留在 agent runtime 外的下游 job；写之前做威胁检测；在隔离的 Actions 环境运行 |
| 代码评审 | GitHub Copilot code review | 官方要求由人补充审查。它的评审默认不计入必需审批，但管理员可以显式开启计入 |
| 运维 | **Azure SRE Agent** | 汇总告警、部署和运行数据，给出或执行缓解建议；Review 模式下需要审批 |

来源：
- [Kiro Specs](https://kiro.dev/docs/specs/)
- [Atlassian：Check acceptance criteria](https://support.atlassian.com/rovo/docs/check-acceptance-criteria-in-a-code-review/)
- [Jules](https://jules.google/docs/)
- [GitLab Duo Agent Platform](https://docs.gitlab.com/user/duo_agent_platform/)
- [GitHub Agentic Workflows（Security guardrails 一节）](https://github.com/github/docs/blob/9fb65586695730468eb620cc391d312f00094793/content/copilot/concepts/agent-capabilities/agent-powered-workflows-and-operations/about-github-agentic-workflows.md)
- [GitHub Copilot code review](https://github.com/github/docs/blob/9fb65586695730468eb620cc391d312f00094793/content/copilot/concepts/agent-capabilities/agent-powered-workflows-and-operations/code-review.md)
- [Azure SRE Agent](https://learn.microsoft.com/en-us/azure/sre-agent/overview)

## 4. 共性模式与风险

### 4.1 共性模式

1. **确定性流程包住 agent**：步骤能预定义的就用 workflow 实现，agent 只处理需要判断的部分。Anthropic、GitLab flow 和 GitHub Agentic Workflows 都是这个思路。
2. **凭据与写操作在 agent 之外**：agent 只产出“意图”，由外层验证后再执行写入。GitHub Agentic Workflows 的 `safe-outputs` 是最清楚的例子。
3. **计划先审**：Jules 和 Kiro 都让人先审阅计划或规格，再开始改代码。
4. **需求可追溯**：需求、验收标准、代码改动、测试、交付证据要能串起来（Kiro、Rovo Dev）。
5. **AI 评审是辅助**：不能把它当作质量证明，人工审查不可省略。

### 4.2 风险与治理

- **审批不等于安全控制**。GitHub 原文：
  > Approvals are a workflow convenience, not a security control. They don't enforce a server-side boundary, so an agent with permission to change issues can apply changes directly instead of proposing them, including through the REST and GraphQL APIs.

  [来源](https://github.com/github/docs/blob/9fb65586695730468eb620cc391d312f00094793/content/copilot/concepts/agent-capabilities/agent-powered-workflows-and-operations/about-automation-rationale-and-approvals.md)
- **worktree 不隔离机器和网络**。VS Code 的 Copilot 安全指南原文：“Agents can change files, run programs, and act on external services using the access available to their session.” 它建议在支持的地方开启沙箱，并配置文件和网络访问；还提到 Copilot 沙箱默认允许出站网络。[来源](https://code.visualstudio.com/docs/copilot/security)
- **MCP 由企业策略控制**。企业可以禁用 Copilot 客户端中的 MCP。SDK 的 `defineTool` 在这种策略下能否使用，**还没在企业环境验证**；即使技术上能用，也不能推断为策略允许。[来源](https://github.com/github/docs/blob/9fb65586695730468eb620cc391d312f00094793/content/copilot/concepts/enterprise/mcp-management.md)
- **提示注入**：Jira、Confluence、PR 评论、日志都是不可信输入（见 architecture.md §7）。

### 4.3 效果度量（独立研究）

- **METR 2025 随机对照试验**：16 名资深开源开发者在自己熟悉的大型仓库里工作，使用 AI 时耗时**增加 19%**，而他们自己估计的是加快了 20%。样本较特殊，不能直接推广。[来源](https://metr.org/blog/2025-07-10-early-2025-ai-experienced-os-dev-study/)
- **METR 2026 更新**：研究者认为参与者和任务的选择存在偏差，新数据不能可靠量化当前工具的效果。[来源](https://metr.org/blog/2026-02-24-uplift-update/)
- **DORA**：建议用交付结果来衡量，包括变更提前期、部署频率、变更失败率、失败恢复时间和返工率，而不是代码行数或 token 数。[来源](https://dora.dev/guides/dora-metrics/)

## 5. 对 copilot-code 的启示

### 5.1 已经做对的

| 行业做法 | 我们的设计 |
|---|---|
| 确定性流程包住 agent | 门禁脚本、流水线观察、Jira 流转都由应用执行（product-design.md §3） |
| 凭据不进 agent | 令牌存钥匙串，由应用侧连接器调用（architecture.md §4、§7） |
| 写外部系统必须确认 | “始终确认”列表（architecture.md §7） |
| 1 个主 agent + reviewer，AI 评审只是辅助 | product-design.md §4 |
| 不绕过 MCP 策略 | product-design.md §6 |

### 5.2 本次修正的问题（已实测）

**环境变量白名单在默认连接下不成立**。在 SDK 2.0.12 中：
- 默认连接（`RuntimeConnection.forDefault`）是**进程内（FFI）**，不接受 `env`。
- 只有 `forSpawnedStdio` / `forSpawnedTcp` 这两种拉起子进程的连接才接受 `env`。[SDK README](https://github.com/microsoft/copilot-sdk/blob/v2.0.12/nodejs/README.md)

P0 对照实验（macOS）：在父进程设一个金丝雀变量，再让 agent 在 shell 里打印它。

| 连接方式 | agent shell 能否看到父进程变量 |
|---|---|
| 默认（进程内） | **能**（泄漏） |
| 拉起子进程，不传 `env` | **能**（继承） |
| 拉起子进程 + `env` 白名单 | **不能**，且认证正常 |

由此作出决策 #29：**必须用 `RuntimeConnection.forSpawnedStdio({ env: 白名单 })`**。这种连接只做环境隔离，不是沙箱：agent 仍以当前用户身份运行，能读当前用户能读的文件（例如钥匙串之外的配置文件）。P0 已新增第 11 项检查，Windows 上也要跑一遍。

### 5.3 建议补充的（已写入 roadmap）

1. **验收标准证据链**（决策 #30，P3）：每条 Jira 验收标准关联设计文档版本、commit、门禁命令与退出码、截图、流水线运行。无法自动证明的条目明确标“需人工检查”。不能把“测试全绿”等同于“需求满足”。
2. **统一“门禁”与“确认”的表述**：product-design.md §3 原文“只有设计评审需要人”指的是**门禁判断**；部署、外部写入等**动作确认**仍按 architecture.md §7 执行。已在文档中写清。
3. **上下文刷新**：SDK 对自定义指令的发现有进程级缓存。新建会话时可用 `instructions.refreshCustomInstructions` 刷新，已在运行的会话不会自动更新。harness 版本记录要考虑这一点。
4. **结果度量**（决策 #31，P4）：个人统计之外，按服务观察 DORA 指标和人工审查负担；不按 token 或代码行数给个人排名。

## 6. 五家厂商深挖

> 本节全部是**厂商自述**，除非另有标注。访问日期 2026-12-14。关键数字已对照原文核实。

### 6.1 Anthropic

- **产品**：[Claude Code](https://code.claude.com/docs/en/overview) 有 CLI、IDE 扩展、桌面应用和云端会话三种用法。[Claude Agent SDK](https://platform.claude.com/docs/en/agent-sdk/overview) 把同一套 agent loop、工具、会话和 hooks 开放给应用调用。另有 [GitHub Actions 集成](https://code.claude.com/docs/en/github-actions)（`@claude` 把 issue 转成 PR）和多 agent 的 [Code Review](https://code.claude.com/docs/en/code-review)。
- **推荐做法**（[最佳实践](https://code.claude.com/docs/en/best-practices)）：
  - 复杂需求先写 spec，再**开新会话**去实施。
  - `CLAUDE.md` 保持精简，只写测试命令和代码里看不出来的约定。
  - 把“告诉模型怎么做”和“系统强制执行”分开：不能违反的规则交给测试、CI、deny 规则或 hooks 来保证。
- **内部使用**：
  - [团队案例](https://www.anthropic.com/news/how-anthropic-teams-use-claude-code)：用 Claude Code 导航代码、写测试、处理 PR 反馈、排查生产问题。
  - [审查策略案例](https://claude.dev/blog/our-prs-doubled-every-45-days/)：6–10 月间，Claude Code 和 Claude 各端应用落地的变更增加到 **7 倍以上**，**回滚率下降约三分之二**。他们用历史事故、回滚和 fix-forward 构造评估集，决定哪些变更需要人审。这是相关性观察，不能证明是 AI 审查带来的改善。
- **安全**：权限决定工具能不能运行。可选的 [Bash sandbox](https://code.claude.com/docs/en/sandboxing) 限制命令的文件和网络访问，但不覆盖所有工具；云会话跑在隔离 VM 里。Code Review 文档自己承认会漏报。

### 6.2 OpenAI

- **产品**：Codex 有 [CLI](https://developers.openai.com/codex/cli/)、[IDE](https://developers.openai.com/codex/ide/)、[桌面应用](https://openai.com/index/introducing-the-codex-app/)（并行 agent、worktree、diff 审阅）和 [Cloud](https://developers.openai.com/codex/cloud/) 异步任务。[Agents SDK](https://openai.github.io/openai-agents-python/) 是通用 agent 框架，和 Codex 是两回事。
- **推荐做法**：
  - [AGENTS.md](https://developers.openai.com/codex/guides/agents-md/) 按全局、仓库、子目录分层读取，离工作目录越近的优先。
  - [Harness engineering](https://openai.com/index/harness-engineering/)：
    - `AGENTS.md` 写短，当作一张地图；详细设计、执行计划、架构约束放进可检索的版本化文件。
    - 关键约束用 lint 和结构测试来强制。
    - 每个 worktree 都配一套可运行的应用，带截图、日志和指标，让 agent 能自己复现、验证问题。
- **内部使用**（同一篇文章）：
  - 3 名工程师驱动 Codex，约 5 个月写出约**百万行**代码，合并约 **1,500 个 PR**，估计耗时约为手写的 **1/10**。
  - 文章承认这依赖专门搭建的环境和工具，长期架构一致性还有待观察。
- **安全**：[本地 Codex](https://developers.openai.com/codex/agent-approvals-security/) 把 **OS 沙箱**（限制技术上能访问什么）和**审批策略**（决定什么时候问人）分成两层。

### 6.3 Google

- **产品**：
  - [Jules](https://jules.google/docs/)：异步 agent，跑在 VM 里，先给计划再改代码，读取 `AGENTS.md`。
  - [Gemini CLI](https://geminicli.com/docs/)：读取分层的 `GEMINI.md`。文档提到部分用户层级正迁往 Antigravity CLI。
  - [Antigravity](https://antigravity.google/)：IDE、agent 管理界面、CLI 和 SDK。agent 可以跨编辑器、终端、浏览器干活，并交付计划、截图等 **artifacts**。
  - [Gemini Code Assist](https://developers.google.com/gemini-code-assist/docs/review-github-code)：可以审查 GitHub PR。
- **推荐做法**（[Harness 评估](https://developers.googleblog.com/the-anatomy-of-harness-engineering-how-to-evaluate-iterate-and-guard-ai-coding-agents/)）：
  - 行为评估（例如 agent 有没有运行验证器）和端到端评估结合着用。
  - 批量运行，用统计结果观察模型或提示升级带来的回归。
- **内部使用**（[代码迁移](https://research.google/blog/accelerating-code-migrations-with-ai/)）：
  - 流程：静态分析定位 → 模型改代码 → 编译和单测验证 → 失败自动修 → 工程师和 owner 审查。
  - Google Ads 一个迁移项目里，落地的改动约 **80% 由 AI 编写**，工程师估计总耗时减少约 **50%**。这只是特定迁移项目的数据。
- **安全**：Gemini CLI 的[沙箱](https://geminicli.com/docs/cli/sandbox/)要显式开启；macOS 默认的 Seatbelt profile 仍允许大范围读取和联网。“开了沙箱”不等于断网。

### 6.4 Microsoft / GitHub

- **产品**：
  - Copilot 有 IDE agent mode、CLI、桌面应用和[云 agent](https://github.com/github/docs/blob/9fb65586695730468eb620cc391d312f00094793/content/copilot/concepts/agent-capabilities/about-agents/about-github-copilot-agents.md)（issue → PR），还有 Code Review 和 Agentic Workflows。
  - [Copilot SDK](https://github.com/microsoft/copilot-sdk)：我们用的就是它。
  - [Agent Framework](https://learn.microsoft.com/en-us/agent-framework/overview/)：通用 agent 框架。
  - [Azure SRE Agent](https://learn.microsoft.com/en-us/azure/sre-agent/overview)：运维 agent。
- **推荐做法**：
  - 不是所有自动化都需要 agent。
  - Agentic Workflows 默认只读，写操作只能走 safe outputs，凭据放在隔离的后续 job 里。
  - [Copilot CLI 的委派调优](https://blog.github.com/ai-and-ml/how-we-made-github-copilot-cli-more-selective-about-delegation/)：简单任务由主 agent 直接做，只在需要独立上下文或真正能并行时才委派。线上 A/B 测试中，每个会话的工具失败数**下降 23%**，P95 等待时间**下降 5%**，质量没有回归。
- **内部使用**：[GitHub 工程师](https://blog.github.com/ai-and-ml/github-copilot/how-copilot-helps-build-the-github-platform/)把 issue 分给 Copilot，拿到 PR 后由人决定合并、继续改还是关闭。案例包括清理 feature flag、修 flaky test、开发功能。
- **安全**：审批不是安全控制（见 §4.2）；企业 MCP 策略可以禁用 MCP；SDK 默认进程内运行（见 §5.2）。

### 6.5 xAI / Grok

- **产品**：
  - [Grok Code Fast 1](https://x.ai/news/grok-code-fast-1) 是**模型**，不是工具，可以在 Copilot、Cursor 等产品里选用。
  - [Grok Build](https://github.com/xai-org/grok-build)（`grok`）是开源的终端编码 agent，支持交互、headless 和 ACP 编辑器集成。
  - [Grok API](https://docs.x.ai/developers/tools/overview) 提供服务端搜索、代码执行和函数调用。
- **推荐做法**（Grok Build 文档）：
  - 读取分层 `AGENTS.md`，兼容部分 `CLAUDE.md`。
  - Plan mode 需要用户审批计划，但文档写明它**不拦 Bash 写入**，父会话的限制也不自动作用到子 agent。
- **安全**：[沙箱](https://github.com/xai-org/grok-build/blob/2bdd1d6a6369de0e8c68132ea4539e9abd9e14a8/crates/codegen/xai-grok-pager/docs/user-guide/18-sandbox.md)默认关闭。子进程断网只在 Linux 上强制，macOS 上不起作用；某些 profile 应用失败时只警告，然后继续运行。
- **未验证**：
  - xAI 文档里列出的“云 agent / Bugbot / Agent SDK”页面混有 Cursor 的产品名和域名，归属不清，不当作已确认的 xAI 功能。
  - xAI 内部怎么用 agent 开发，没有找到具体流程或数据。

### 6.6 横向对比

| 厂商 | 本地 CLI | 云端异步 agent | SDK | 指令文件 | 隔离 / 审批 | 内部使用自述 |
|---|---|---|---|---|---|---|
| Anthropic | Claude Code | 云会话 | Claude Agent SDK | `CLAUDE.md` | 权限 + 可选 Bash sandbox；云 VM | 变更 7 倍、回滚降约 2/3 |
| OpenAI | Codex CLI | Codex Cloud | Agents SDK（通用） | `AGENTS.md` | OS 沙箱与审批分两层 | 3 人约 5 个月约百万行代码 |
| Google | Gemini / Antigravity CLI | Jules | Antigravity SDK | `GEMINI.md`；Jules 用 `AGENTS.md` | CLI 可选沙箱；Jules 用 VM | 迁移项目 80% AI 编写 |
| Microsoft / GitHub | Copilot CLI | Copilot 云 agent | **Copilot SDK** | `AGENTS.md` 等 | 策略 + 权限；Actions safe outputs | issue → PR；委派 A/B 测试 |
| xAI | Grok Build | 归属待核实 | Grok API SDK | `AGENTS.md`（兼容 `CLAUDE.md`） | 可选沙箱，平台差异大 | 未找到具体数据 |

### 6.7 跨厂商共性与对 copilot-code 的补充

1. **交付可验证的产物，而不是一句“完成了”**：计划、diff、测试结果、截图、运行记录（Antigravity artifacts、OpenAI 的可运行 worktree）。→ GateRunner 除了退出码，还要保存截图、失败请求和日志链接，并归入验收标准证据链（决策 #30）。
2. **指令和强制执行分层**：规则文件只提供上下文，边界靠权限、隔离、CI 和受控的写接口来守。→ harness 里“必须遵守”的规则要落到 hooks、门禁或工具白名单上，不能只写进 instructions。
3. **先把单 agent 做好，再有选择地委派**：GitHub 的 A/B 测试数据支持这一点。→ 维持“1 个主 agent + 只读 reviewer”的结构。
4. **“只读”和“计划模式”要实测覆盖所有工具**：Grok 的 Plan mode 不拦 Bash 就是反例。→ 验证 reviewer 的 `availableTools` 真的挡住了 shell 和写类自定义工具（决策 #32）。
5. **用真实失败构造持续评估**：Anthropic 用历史事故、Google 批量跑行为评估。→ SDK、模型或 harness 升级时，跑一套行为回归，例如“外部写入必须等确认”“测试失败不能报告通过”（决策 #32）。

## 7. 未验证 / 局限

- 企业策略下 `defineTool`、企业账号主机名、Windows + 企业网络的情况，都要等 Windows 上的 P0 结果。
- spawned 连接 + 白名单 `env` 只在 macOS 个人账号上验证过。Windows 认证依赖哪些变量（如 `APPDATA`、`LOCALAPPDATA`）要看 Windows 上第 11 项的结果。
- 第 3 节各厂商能力均为厂商自述，没有独立核实效果。
- 没有找到能证明 “Agentic SDLC” 存在统一行业定义的一手标准。
- 后续可调研：Copilot 自带的 agent 沙箱（VS Code 文档的 “Configure Agent Sandboxing”；P0 事件流里出现过 `sandbox.decision`），看能否通过 SDK 限制文件和网络访问，补上“进程隔离不是沙箱”的缺口。
