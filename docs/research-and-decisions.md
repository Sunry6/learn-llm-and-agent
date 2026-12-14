# 调研、环境与决策记录

## 1. 同类项目调研（结论）

| 项目 | 取舍 |
|---|---|
| Orca（MIT） | 参考 UI 风格与 worktree/多 agent 展示；它是通用 ADE，功能面大，我们只取任务中心视角 |
| cromma（CrommaCode，Rust/GPUI） | 借鉴“agent 触及文件的实时树”和流水线泳道/地铁图；不采用游戏化 |
| Superset / Emdash / Crystal / Vibe Kanban / claude-squad | 多 agent + worktree 的常见做法；我们默认 1 主 agent + 1 reviewer |
| Copilot SDK / Copilot CLI / ACP | 选用 SDK：直接获得结构化事件，而不是包装终端 |

## 2. 环境事实

- 公司使用 Copilot 企业版作为 AI 工具。
- Atlassian Cloud（Jira、Confluence）；github.com Enterprise；Jenkins 参数化 job，API token 访问。
- 技术栈：Java Spring、Node、React、Angular；微服务 / 微前端。
- 规模：公司几百人；个人常同时 3–5 个任务。
- 平台：Windows + macOS；不做远程 / SSH / 移动端。
- 企业 Copilot 的 **MCP 被策略禁用**。
- Confluence 模板需用户后续提供。

## 3. 发布流程事实

- 每个需求一个 Jira 任务 + 必备的 Confluence 技术方案；编码后补 UT 和 TC 文档。
- 每个 Release 有各自的开发分支和发布分支，另有测试环境分支；Jenkins 配置按发布管理。
- Release 由 **Jira label** 标识；提测时 **人工选择 QA**；部署后 Jira 任务 In Progress → Done 并指派 QA。
- 部署链路：PR 合并 → GitHub runner（Actions）→ Jenkins job（ci → release → cd）。
- 设计评审：在 Jira / Confluence 文末 @leader。

## 4. 决策日志

| # | 决策 | 原因 / 备注 |
|---|---|---|
| 1 | 桌面端 Electron，Win + Mac | 需求 |
| 2 | 任务中心（Release → Task → StageRun），而非会话中心 | 把 Jira→部署流程打通 |
| 3 | MVP 做 dev 阶段纵深（方案 A），数据模型预留 `stage` | 先把最核心体验做好 |
| 4 | 每阶段新会话，阶段间以产出物交接 | 上下文干净、可恢复、便于统计 |
| 5 | 1 主 agent + 可选 reviewer | 多数场景无需多 agent |
| 6 | 一个会话内挂多个仓库，按需查看代码 | 微服务 / 微前端 |
| 7 | 应用接管 clone 与 worktree；服务地图自动生成 + 人工修正 | 目前没有服务地图 |
| 8 | 门禁由证据驱动，仅设计评审需人工 | 减少人为打断 |
| 9 | 自动修复策略按阶段在 harness 中配置 | 灵活 |
| 10 | Harness 为独立 git 仓库，分层，目前仅用户维护 | 可版本化、可追溯 |
| 11 | **遵守企业 MCP 策略，不绕过**；改用 SDK 自定义工具、本地脚本、应用侧 REST，并尽早联系 IT | 合规 |
| 12 | 密钥放系统钥匙串；权限回调三档；审计落 SQLite | 安全 |
| 13 | UI：Orca 风格，明/暗跟随系统，强调流畅动画 | 用户质量要求 |
| 14 | 展示整体与每会话的上下文压缩 / 缓存命中率 | 新增需求 |
| 15 | 多语言：en / zh-CN / zh-HK；Jira、Confluence 产出物默认英语 | 已确认 |
| 16 | 应用名暂定 copilot-code | 可改；可能被误认为官方产品 |
| 17 | 加入 Orca 式对话模式 | 用户需求 |
| 18 | P1 收缩为“作者自用的最小版本”，推广节奏为自用 → 5–10 人试用 → 全员 | review #1：范围过大 |
| 19 | 交付段（部署 + 提测）由应用驱动，agent 只在失败时介入；门禁脚本由应用执行 | review #2：确定性操作不交给 agent |
| 20 | 会话按 设计 / 构建（开发+自测）/ 交付 三段划分 | review #3：自动修复需要开发上下文；缓存 5 分钟，分会话无成本差异 |
| 21 | runtime 环境变量白名单；外部内容标记为不可信；对外请求和外部写操作始终确认 | review #4：提示注入 + “全部允许”权限的风险 |
| 22 | harness 编译成 SDK 原生的 instructions / skills / agents / hooks / availableTools；reviewer 用自定义 agent | review #5：不重复造轮子 |
| 23 | 对话是唯一主界面，其余为右侧面板；Release 总览是唯一独立页面 | review #6：避免维护两套布局 |
| 24 | 用量面板以成本、缓存断点、固定开销为主；“全局”限于个人 | review #7：实测命中率接近 100%，单看无信息量 |
| 25 | 推迟自动服务地图，开任务时手动选仓库，agent 挂新仓库需确认 | review #8 |
| 26 | 签名、内部分发、自动更新、诊断包在试用前就绪 | review #10 |
| 27 | SDK 锁定精确版本；录制事件流做回放测试 | review #11 |
| 28 | Windows 适配由作者在 Windows 环境中完成 | 分工 |
| 29 | runtime 固定用 `RuntimeConnection.forSpawnedStdio({ env: 白名单 })` 启动 | SDK 默认进程内连接不接受 `env`，P0 对照实验证实会把父进程变量泄漏给 agent shell |
| 30 | 验收标准证据链（P3） | Agentic SDLC 调研：Kiro / Rovo Dev 的需求可追溯做法 |
| 31 | 结果度量看 DORA 指标和审查负担，不做个人 token/代码行排名（P4） | Agentic SDLC 调研：METR、DORA |
| 32 | reviewer 的“只读”要实测覆盖 shell 和自定义工具；升级 SDK/模型/harness 时跑行为回归集 | 厂商深挖：Grok Plan mode 不拦 Bash；Google、Anthropic 的评估做法 |

## 5. P0 spike 结果（macOS）

- `@microsoft/copilot-sdk` 2.0.12：复用 `gh`/Copilot 登录，成功建会话、收到结构化事件、`permissions.onRequest` 回调有效。
- 陷阱：shell 中若有 `COPILOT_CLI_PATH` 等变量会破坏 SDK 自带 runtime，应用启动时需清理。
- 未验证：Windows、企业网络代理、企业 MCP 策略下自定义工具是否可用。

## 6. 设计 review（2026-12-14，claude-opus-5.5）

对全部设计做了一轮 review，共 11 条建议：采纳 1–8、10、11（见决策 18–27），第 9 条（Windows 多仓库的已知坑）记为待讨论。保留不变的部分：用 SDK 而非包装终端、任务中心、证据驱动门禁、1 主 agent + reviewer、不绕过 MCP 策略、密钥进钥匙串、`AgentRuntime` 抽象层、先 P0 后开发。
