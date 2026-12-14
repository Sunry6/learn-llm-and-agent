# 产品与交互设计

## 1. 定位

公司只有 Copilot 企业版。日常使用 Copilot CLI 时，人只是在“喂信息”，工作流没有打通。copilot-code 把 **Jira → Confluence → GitHub → Jenkins** 接进同一个 UI，以**任务（Jira Task）**为中心组织从设计到提测的完整流程，而不是以“终端/会话”为中心。

与 Orca 的差异：功能更少，但对 Copilot 做深——直接消费 SDK 的结构化事件（而不是包装终端），并内建公司流程（Release、阶段、证据门禁）。

**非目标**：远程/SSH、移动端控制、多模型厂商支持、通用终端复用器。

## 2. 领域模型

```
Release (Jira label 标识)
 ├─ 开发分支、发布分支、测试环境分支
 ├─ Jenkins 流水线配置
 └─ Task (Jira issue)
     └─ StageRun (design | build | ship；可重复)
         ├─ 0 或 1 个 SDK Session（可 resume；ship 默认没有会话）
         ├─ Evidence（门禁脚本结果、截图、PR/Actions/Jenkins 状态、文档链接）
         └─ 使用统计（tokens、缓存、压缩、premium 请求）
```

- **三段式**：设计（design）、构建（build = 开发 + 自测）、交付（ship = 部署 + 提测）。界面上仍可展示 5 个细分步骤，但会话边界只有这三段。
- **会话边界按“上下文是否需要连续”划分，而不是按步骤**。开发与自测在同一会话：自测失败后的自动修复需要开发时的上下文。实测缓存只有 5 分钟有效，新开会话只多写约 2 万 token 的缓存，几乎没有成本，所以分会话不是成本问题。
- 段与段之间通过**产出物**交接（Confluence 设计、diff 摘要、门禁报告）。
- **StageRun 可重复**：交付失败回到构建 = 新建一个 build StageRun，携带失败日志。
- MVP 先做 build 段纵深，数据模型保留 `stage` 字段。

## 3. 阶段与产出物

| 段 | 步骤 | 产出物 | 通过条件 | 谁来做 |
|---|---|---|---|---|
| 设计 | 设计 | Confluence 技术方案（模板由用户后续提供） | 人工评审：文末 @leader | agent 起草，人评审 |
| 构建 | 开发 | 多仓库代码改动 + 摘要；reviewer 一轮审查 | 无阻断问题 | agent |
| 构建 | 自测 | lint/UT/typecheck 报告；前端 UI 截图；多服务联调记录；UT 与 TC 文档 | 脚本退出码 + 证据齐全 | **应用跑脚本**，失败时交给 agent 修 |
| 交付 | 部署 | PR → 合并到 Release 开发分支 → Actions → Jenkins（ci → release → cd） | 各仓库流水线全绿 | **应用**观察；失败时可叫 agent 分析日志 |
| 交付 | 提测 | Jira In Progress → Done，指派给 QA（**人工选择 QA**） | 一键完成 | **应用** |

原则：
- **门禁由证据驱动**（退出码、截图、Actions/Jenkins 状态），门禁判断里只有设计评审需要人。注意“门禁”和“动作确认”是两回事：部署、写外部系统等动作即使门禁已过，仍按 architecture.md §7 始终需要人确认。
- **验收标准要有证据链**：每条 Jira 验收标准关联设计版本、commit、门禁命令与退出码、截图、流水线运行；无法自动证明的条目标“需人工检查”。测试全绿不等于需求满足。
- **确定性的事由应用做，不交给 agent**：门禁脚本、观察流水线、改 Jira 状态、指派 QA 都由应用直接执行；agent 只在需要判断时介入（修复失败、分析日志、写文档）。这样更稳定，也省 premium 请求。
- 失败后是否自动修复，**按段在 harness 中配置**。

> 待确认：代码如何到达测试环境分支的细节；目前按“PR 合并到 Release 开发分支 → Actions → Jenkins”建模为通用的 `repo + 目标分支 + 流水线运行`。

## 4. Agent 拓扑

- 默认 **1 个主 agent**；可选 **1 个 reviewer**。
- reviewer 用 SDK 的**自定义 agent**（`agents.definitions`）定义：独立提示词、只读工具白名单、可指定不同模型，作为子 agent 运行，天然是全新上下文。
- 同一段内，一个 agent 操作所有挂载的仓库。
- UI 上仍展示会话里开了几个 agent（Orca 式），但不鼓励并行多 agent。

## 5. 多仓库（微服务/微前端）

- 一个 Task 可挂多个仓库，**按需/按功能**查看代码。
- 本地 bare 仓库缓存（`--filter=blob:none`）+ 按需 worktree；应用接管 clone 与 worktree 管理（用户现有 clone 位于固定目录，可导入）。
- **开任务时手动选仓库**：按最近使用排序 + 搜索（范围为用户 GitHub 权限内的仓库）。
- agent 运行中需要别的仓库时，调用自定义工具 `repo_attach`，**由用户确认**后挂载；`repo_list` / `repo_search` 用于查找。
- 任务目录布局：`<tasks>/<JIRA-KEY>/<repo>/`，会话的 `workingDirectory` 为任务目录。需实测 runtime 能否读到各子仓库自己的 `AGENTS.md` / `copilot-instructions.md`。
- **自动生成服务地图推迟**：靠 README 推断仓库关系不可靠，等积累了“哪些任务一起改了哪些仓库”的历史数据后再考虑。

## 6. Harness（agent 的工作环境）

- 独立 git 仓库，分层：公司 → 支柱 → 个人；公司层可锁定。仓库自身的 `AGENTS.md` 等由 runtime 读取，**harness 不重复注入**。
- **harness 编译成 SDK 自带的机制，不自己拼系统提示词**：

  | harness 内容 | 编译为 |
  |---|---|
  | 规范、约定、语言设置 | `instructions` / `systemMessage`（append） |
  | 可复用的操作说明 | `skills` |
  | reviewer、设计文档起草等角色 | `agents.definitions`（提示词 + 工具白名单 + 模型） |
  | 工具调用前后的检查 | `hooks` |
  | 不需要的内置工具 | `tools.availableTools` 过滤（同时减少固定上下文开销） |
  | 门禁命令、自动修复策略、一键脚本 | 应用自己执行（GateRunner / Actions），不进 SDK |

- 门禁命令按技术栈给默认值：mvn/gradle test + checkstyle；npm lint/test/tsc；ng lint/test。
- 每个 StageRun 记录所用 harness 版本。
- 目前仅用户本人维护。
- **MCP 立场**：遵守企业 MCP 策略，如被禁用**不绕过**。外部系统通过 ① SDK 自定义工具（`defineTool`）② 本地脚本 ③ 应用侧 REST 接入，并尽早与 IT 确认。
- 外部内容（Jira、Confluence、PR 评论、流水线日志）进入 agent 时一律视为**不可信数据**，见 architecture.md §7。

## 7. UI 原则（清晰、流畅、好看）

- 参考 Orca：安静的单色基调（shadcn + Tailwind，Geist 字体）；仅用 4 种状态色（蓝 进行中 / 琥珀 待处理 / 红 失败 / 绿 通过）。
- 参考 cromma：**实时“触及文件树”**、**流水线泳道/地铁图**；不采用游戏化元素。
- 明/暗主题跟随系统。
- 每屏一个主操作；所有状态变化 150–400ms 过渡；操作就地完成；键盘优先（收件箱 J/K/A/X）。
- 最耗时的两个阶段——**自测、部署**——要有最强的视觉反馈。

### 多语言（i18n）

- 界面支持 **English / 简体中文 / 繁體中文（香港用词，locale `zh-HK`）**；默认跟随系统语言，设置中可手动切换，切换即时生效（无需重启）。
- 范围：所有界面文案、状态栏、通知、错误提示、日期/数字格式（按 locale）。
- **Agent 输出语言独立于界面语言**：在 harness 中配置并写入系统指令。agent 对话回复默认跟随界面语言；对外产出物（Jira 评论、Confluence 文档、PR 描述）**默认为英语**（已确认），可按 Release/仓库覆盖。
- 不翻译：Jira/Confluence/Jenkins 的原始内容、日志、代码、SDK 事件名。
- 文案不硬编码；布局需容忍文本长度差异（英文通常最长）。原型页面后续补充语言切换演示。

### 界面结构

**对话是唯一的主界面**，其余都是围绕它的侧栏和面板，避免维护两套布局。

```
┌ 左栏 ─────────┬ 中间：对话（见 §9）────────────┬ 右侧面板（可切换/折叠）┐
│ Release       │ 顶部条：Task · 当前段 · 步骤进度 │ 检查清单 / 证据       │
│  └ Task       │                                  │ 触及文件树 + diff     │
│     └ 段/会话 │ 对话流                           │ 自测（门禁实时输出）  │
│ 自由会话      │                                  │ 部署泳道              │
│ 待你处理 (n)  │ 输入框                           │ 上下文与成本          │
└───────────────┴──────────────────────────────────┴───────────────────────┘
状态栏：机器 · 分支 · 仓库数 · premium 用量 · harness 版本 · VPN
```

- **待你处理（收件箱）**：跨任务聚合需要人介入的事项，点开后跳到对应会话。
- **Release 总览**：唯一的独立页面（看板），按 Release 看所有任务进度。
- **设计评审**、**部署泳道**、**自测**、**上下文与成本**：都是右侧面板，对应原型 02–05 的内容。
- 原型 `01-main-ui.html` 是旧布局，以本节为准。

## 8. 上下文、缓存与成本可观测

需求：展示**整体**以及**每个会话**的上下文优化/压缩状态与缓存命中率。原型：`prototypes/05-context-and-cache.html`。

### 重点

实测连续对话时缓存命中率接近 100%，单看命中率没有信息量。面板优先展示：

1. **成本**：每个任务、每段的 premium 请求数和 AIU（`totalPremiumRequests`、`totalNanoAiu`）。
2. **缓存断点**：哪一次因为空闲超过 5 分钟、压缩或切换模型导致缓存失效（`promptCacheBreakState`、`cacheExpiresAt`），以及因此多花的输入 token。
3. **固定开销**：系统提示和工具定义占的 token（实测约 2.1 万，其中工具定义 1.25 万）。给出可行动建议，例如关掉用不到的内置工具。
4. 其次才是上下文占用、压缩次数与节省、命中率。

**范围说明**：数据存在本地 SQLite，“全局”是**当前用户自己的全局**。团队级统计需要服务端，目前不做。

### 指标与 SDK 来源

| 指标 | 来源（SDK 事件） | 计算 |
|---|---|---|
| 上下文占用 | `session.usage_info`：`tokenLimit`、`currentTokens`、`systemTokens`、`conversationTokens`、`toolDefinitionsTokens` | `currentTokens / tokenLimit`，并按系统/工具定义/对话拆分堆叠条 |
| 压缩次数与节省 | `session.compaction_start` / `session.compaction_complete`（`preCompactionTokens`、`postCompactionTokens`、`messagesRemoved`、`success`）；`session.truncation` | 节省 = pre − post；趋势图上以 ◆ 标记 |
| 缓存命中率 | `assistant.usage` 与 `session.shutdown` 的 usage metrics：`cacheReadTokens`、`cacheWriteTokens`、`inputTokens`（输入已包含缓存读写） | `cacheRead / input` |
| 缓存有效期 | `session.usage_checkpoint.modelCacheState`（含 TTL） | 空闲接近 TTL 时提示 |
| premium 用量 / AIU | `session.usage_checkpoint.totalPremiumRequests`、`totalNanoAiu` | 按任务、按段累计 |
| 缓存断点 | `session.usage_checkpoint.promptCacheBreakState`、`assistant.usage.cacheExpiresAt` | 列出断点及原因 |

### 展示

- **当前会话**：指标卡（premium、上下文占用、缓存断点次数、压缩次数及节省）、占用构成堆叠条、占用随轮次折线（标记压缩点、缓存断点与 80% 阈值）。
- **全局（个人）**：按任务、按段的 premium 用量；近 7/14 天趋势；缓存断点原因分布。
- **可行动的提示**，例如“这个会话空闲超过 5 分钟 3 次，缓存失效多花 7 万输入 token”“工具定义占 1.25 万 token，可关闭未使用的内置工具”。
- 数据按 StageRun 落 SQLite（见 architecture.md），全局视图为聚合查询。

> macOS 实测（p0 脚本）：`assistant.usage` 逐次带 `cacheReadTokens` / `cacheWriteTokens`（`inputTokens` 已包含二者），`cacheTtlSeconds` 为 300（**缓存仅 5 分钟有效**），`session.usage_info` 提供 `tokenLimit`（200000）及系统/工具定义/对话拆分，手动压缩 `session.rpc.history.compact` 可用并产生 `session.compaction_*` 事件。企业账号下是否一致，待企业环境验证。

## 9. 对话模式（Chat）

参考 Orca 的对话界面。原型：`prototypes/06-chat-mode.html`。

| 能力 | 交互 | SDK 对应 |
|---|---|---|
| 流式回复 | 逐字输出，Markdown + 代码块 | `assistant.message_delta` |
| 实时状态块 | “已工作 24s”计时、“正在使用 N 个工具 + 当前命令”、“思考中/正在阅读代码” | `tool.execution_start/progress`、`assistant.reasoning_delta`、`assistant.intent` |
| 工作过程折叠 | 完成后折叠成“已工作 Ns · N 个工具”，点击展开工具明细 | `tool.execution_*` |
| 中断 | 发送键变停止键（Esc 也可），显示“Ns 后中断” | `session.abort()` |
| 运行中排队 | 运行时可继续输入，消息显示“排队中”，完成后自动发送 | `pending_messages.modified` |
| 右侧消息导航条 | 每条消息一根刻度，悬停预览、点击跳转，随滚动高亮 | 纯前端 |
| 消息操作 | 复制、从这里分叉、回退到此处、时间戳 | `session.snapshot_rewind`、会话分叉（P2 验证） |
| 输入框 | `＋` 附件/截图/引用 Jira；`@` 引用文件；`/` 命令（compact、plan、model、fork、review、clear） | `MessageOptions.attachments`、对应 RPC |
| 权限档位 | 盾牌菜单：每次询问 / 任务内自动 / 全部允许 | `permissions.onRequest` |
| 模型与推理强度 | 底部下拉，随时切换，如 “Claude Sonnet 5.5 · High” | `session.setModel(model, {reasoningEffort})` |
| 上下文占用环 | 输入框内小环形图，点击进入上下文与缓存面板 | `session.usage_info` |
| 会话标题 | 首轮后自动生成，显示在 tab | `session.title_changed` |
| 状态栏 | 机器 / 分支 / 仓库数 / premium 用量 | 本地 + `usage_checkpoint` |

设计要点：
- 对话就是主界面（见 §7 界面结构）；任务、段、证据信息在顶部条和右侧面板。不绑定 Jira 的“自由会话”使用同一界面。
- 暂不做语音输入（Orca 有麦克风按钮；Electron 下语音识别依赖外部服务，企业网络下不确定可用）。
