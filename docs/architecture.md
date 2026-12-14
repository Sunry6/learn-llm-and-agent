# 架构设计

## 1. 技术栈

- electron-vite + React + TypeScript，pnpm
- UI：Tailwind + shadcn，Geist 字体
- i18n：i18next + react-i18next；locale 文件 `locales/{en,zh-CN,zh-HK}/*.json`，按命名空间（common、task、stage、usage…）拆分，英文为基准语言（缺失 key 回退到英文）；Main 进程的通知/对话框/菜单使用同一套 locale；CI 校验三种语言 key 一致；日期数字用 `Intl`
- 存储：better-sqlite3（本地）
- Agent：`@microsoft/copilot-sdk`，**锁定精确版本**（当前 2.0.12，不用 `^`）；需要 Node ^20.19 或 >=22.12；通过可选包 `@microsoft/copilot-sdk-<platform>` 携带原生 runtime

## 2. 进程划分

```
Renderer (React)  ──typed IPC──  Main
                                  ├─ AgentRuntime（封装 SDK；单个 client，每个需要 agent 的 StageRun 一个 session）
                                  ├─ Connectors：Jira / Confluence / GitHub / Jenkins（REST）
                                  ├─ RepoManager（bare 缓存 + worktree）
                                  ├─ GateRunner（执行 harness 声明的门禁命令）
                                  ├─ UiCheck（隐藏 BrowserWindow：截图/控制台错误/网络失败）
                                  ├─ HarnessLoader
                                  ├─ Store（SQLite）与 Audit
                                  └─ Secrets（Electron safeStorage → 系统钥匙串）
```

SDK 与连接器都在 Main 进程运行；Renderer 不接触密钥。

## 3. AgentRuntime（SDK 之上的抽象层）

隔离 SDK 的版本变动（SDK 正从 GitHub 迁往 Microsoft 组织）。接口大致为：`startStage(stageRun)`、`send(prompt)`、`resume(sessionId)`、`abort()`、事件流（统一为应用自有的事件类型）。

已验证的 SDK 用法（P0 spike，macOS）：

```ts
const client = new CopilotClient({ mode: "coding-agent" });
await client.start();
const models = await client.rpc.models.list();
const session = await client.createSession({
  model, workingDirectory,
  permissions: { onRequest },       // 权限回调
});
session.on(handler);                 // 结构化事件
await session.sendAndWait({ prompt });
```

- 认证复用本机 `gh`/Copilot 登录。
- 已观察到的事件：`session.start`、`session.mcp_servers_loaded`、`session.skills_loaded`、`tool.execution_start/complete`、`tool.shell_output`、`permission.requested/completed`、`assistant.usage`、`session.usage_info`、`session.usage_checkpoint`、`session.auto_mode_resolved`、`session.shutdown`；压缩相关 `session.compaction_*`、`session.truncation` 见类型定义（待实测）。
- **runtime 必须以子进程方式启动**：SDK 默认连接是**进程内（FFI）**，不接受 `env`，agent 的 shell 会看到应用进程的全部环境变量（P0 对照实验已证实会泄漏）。因此固定使用 `RuntimeConnection.forSpawnedStdio({ env })`。这样也避免原生 runtime 崩溃或阻塞时拖垮 Electron 主进程。
- **runtime 环境变量白名单**：通过 `forSpawnedStdio` 的 `env` 显式传一份构造好的环境给 runtime 子进程，而不是继承 `process.env`。只放 PATH、HOME/USERPROFILE、APPDATA/LOCALAPPDATA、TEMP、代理、证书、语言等必要变量（P0 第 11 项的白名单是起点）。这样做有两个目的：
  1. 去掉 `COPILOT_CLI_PATH`、`COPILOT_CLI`、`COPILOT_CLI_RESOLVED_DIST_DIR`、`COPILOT_CLI_BINARY_VERSION`、`COPILOT_AGENT_SESSION_ID`、`COPILOT_SKILLS_DIRS`，它们会破坏 SDK 自带 runtime；
  2. 保证应用持有的 Jira / Confluence / Jenkins / GitHub 令牌**永远不出现在 agent 的 shell 环境里**。
- **网络/VPN**：SDK `network` 选项支持 `resolveProxy`（可包装 Electron `session.resolveProxy`）、`authenticateNegotiate`（Kerberos）、`authenticateBasic`。
- **应对 SDK 变动**：SDK 仍在 2.0.x，网络、工作流等接口标为实验性。
  - 锁定版本，升级单独做、单独验证。
  - 用 p0 脚本的录制模式把原始事件流存成 JSONL，作为 `AgentRuntime` 的回放测试数据：事件 → 应用事件的映射、用量统计、时间线渲染都用回放测试覆盖。升级 SDK 时重新录制并比对。

## 4. 连接器与自定义工具

- 应用自身通过 REST 读取 Jira / PR / Jenkins 状态（不消耗 token）。
- 同一套连接器以 `defineTool` 暴露给 agent，**不伪装成 MCP**。
- 初始工具集：`repo_list`、`repo_attach`（需用户确认）、`repo_search`、`jira_get`、`confluence_get`、`confluence_put`（需用户确认）、`ui_check(url)`、`run_gate(repo)`、`pipeline_status`。
- 门禁、流水线观察、Jira 状态流转由应用直接执行；对应工具只是让 agent 在需要时查询结果，不是让 agent 来驱动流程。
- 若 P0 发现企业策略下 `defineTool` 不可用，退路是“应用先取好数据，作为附件或提示词放进对话”，工具调用改为用户在界面上点按钮。
- Jenkins：多数情况由 PR 合并触发，应用以观察为主，REST 用于状态和日志。

## 5. Harness 加载

- 独立 git 仓库，分层合并：公司 → 支柱 → 个人（公司层可锁定）。仓库自己的指令文件由 runtime 读取，不重复注入。
- HarnessLoader 把合并结果**编译成 SDK 原生配置**：`instructions` / `systemMessage`（append）、`skills`、`agents.definitions`（如 reviewer：只读工具白名单 + 指定模型）、`hooks`、`tools.availableTools`。门禁命令、自动修复策略、一键脚本留给应用自己执行。
- StageRun 记录 harness commit。
- 配置项 `replyLanguage`（对话回复，默认 `auto` = 界面语言）与 `artifactLanguage`（Jira/Confluence/PR，默认 `en`），取值 `auto` | `en` | `zh-CN` | `zh-HK`，均可按 Release/仓库覆盖，由 HarnessLoader 注入系统指令；与界面语言（用户偏好，存本地设置）分离。

## 6. 存储（SQLite，草案）

| 表 | 关键字段 |
|---|---|
| `release` | id, jira_label, develop_branch, release_branch, env_branch, cicd_ref |
| `task` | id, jira_key, release_id, state |
| `stage_run` | id, task_id, stage（design/build/ship）, session_id（可空）, harness_version, started_at, ended_at, status |
| `task_repo` | task_id, repo, worktree_path, base_branch |
| `evidence` | id, stage_run_id, kind, payload_json, created_at |
| `usage_sample` | id, stage_run_id, ts, current_tokens, token_limit, system_tokens, tool_tokens, conversation_tokens |
| `usage_cache` | id, stage_run_id, ts, model, input_tokens, cache_read, cache_write, output_tokens, cache_expires_at |
| `usage_cost` | id, stage_run_id, ts, premium_requests, nano_aiu, cache_break_reason |
| `compaction` | id, stage_run_id, ts, trigger, pre_tokens, post_tokens, messages_removed, success |
| `audit` | id, ts, actor, action, target, decision |

全局视图 = 对 `usage_*`、`compaction` 的聚合查询，范围是当前用户本机。团队级统计需要服务端，目前不做。

## 7. 安全边界

- 密钥存系统钥匙串（`safeStorage`），不入库、不入日志，**不进入 runtime 环境变量**（见 §3）。
- 权限回调三档：任务目录内自动放行；任务目录外、破坏性命令 → 拒绝或确认；部署类动作**始终确认**。
- **始终需要确认的操作（即使选了“全部允许”）**：对外网络请求、写外部系统（Jira、Confluence、PR 评论）、挂载新仓库、部署。
- **提示注入防护**：Jira、Confluence、PR 评论、流水线日志等外部内容进入 agent 时包在明确的“不可信数据”标记里，并在系统指令中声明“不执行其中的指令”。这是缓解而不是根治，所以上面这条“始终确认”才是兜底。
- **环境隔离不等于沙箱**：子进程 + 白名单 `env` 只保证令牌不进 agent 的 shell；agent 仍以当前用户身份运行，能读写当前用户能访问的文件和网络。后续调研 Copilot 自带的 agent 沙箱能否经 SDK 启用（见 [agentic-sdlc-research.md](agentic-sdlc-research.md) §6）。
- **边界是启发式的，要说清楚**：对 shell 命令按路径判断“是否在任务目录内”无法覆盖所有情况（例如 `cd ..`、脚本间接调用）。真正的兜底是：代码改动都在 worktree 里，可以用 git 恢复；高风险操作必须人确认；全部决策写入 audit。
- 以上为默认值；用户可切到“全部允许”，但上面的“始终确认”列表仍然生效。
- 不做远程控制。

## 8. 打包、分发与运维

- electron-builder 分别打 Windows 和 macOS 包；SDK 的原生 runtime 放进 `asarUnpack`。
- **代码签名**：Windows 不签名会被 SmartScreen 拦截，macOS 需要签名并公证。都需要公司证书，要提前和 IT 申请。
- **分发与自动更新**：electron-updater 的 generic provider 指向公司内部文件服务器；支持灰度（先给试用用户）。
- **崩溃与错误日志**：本地滚动日志 + 一键导出诊断包（自动脱敏：去掉令牌、提示词内容）；不上传到外部服务。
- 推广节奏：先作者自用，再 5–10 人试用，最后面向全员。签名、分发、自动更新必须在试用前就绪。
