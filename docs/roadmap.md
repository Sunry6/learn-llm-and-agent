# 路线图

推广节奏：**作者自用 → 5–10 人试用 → 全员**。每个阶段都要先让作者本人每天在用，再往后走。

## P0：风险验证（先于任何功能开发）

- [x] macOS：`p0/` 验证脚本 10 项全部通过（自定义工具、权限回调、压缩、缓存字段），见 [p0/README.md](../p0/README.md)。缓存有效期实测 5 分钟。
- [ ] **Windows + 企业网络（代理/VPN）**：用同一脚本验证 SDK 能否启动、认证、调通模型（含代理/Kerberos）。
- [ ] **企业策略禁用 MCP 时，`defineTool` 自定义工具是否可用**。不可用则启用 architecture.md §4 的退路方案。
- [ ] 企业账号下 runtime 访问的主机名，确认防火墙放行。
- [ ] 与 IT 确认：应用合规性、代码签名证书、内部分发渠道。
- [x] 用录制模式（`P0_RECORD=1`）在 macOS 上录一份事件流，作为回放测试数据。
- [x] macOS：第 11 项通过。子进程 runtime + `env` 白名单下认证正常，父进程变量不会进入 agent shell；对照组（默认进程内、子进程继承）都会泄漏。
- [ ] **Windows 上第 11 项**：白名单下能否认证（可能需要补 Windows 变量）。

**通过标准**：Windows 上第 1–5 项和第 11 项通过；或第 5 项失败但退路方案可接受。

## P1：作者自用的最小版本（目标 4–6 周）

范围只有一条主线：**从 Jira 选任务 → 选仓库建 worktree → 在对话里让 agent 改代码 → 看 diff → 提 PR**。

- 脚手架：electron-vite + React + TS + SQLite；SDK 锁定版本；`AgentRuntime` + 回放测试。
- 对话界面（流式、状态块、中断、排队、消息导航条、模型/权限切换）作为唯一主界面。
- Jira（Atlassian Cloud）只读：列出我的任务、选任务。
- RepoManager：bare 缓存 + worktree，开任务时手动选仓库，导入已有 clone。
- 右侧面板：触及文件树 + diff；上下文与成本（当前会话）。
- 用 Octokit 创建 PR（github.com Enterprise）。
- 安全基线：runtime 以子进程启动（`forSpawnedStdio`）+ 环境变量白名单、权限回调三档、外部写操作始终确认、审计表。
- i18n 只搭框架：所有文案走 `t()`，先提供 zh-CN 和 en；zh-HK 推迟到试用前。

**验收标准**：作者连续两周日常开发都用它完成任务，不需要退回 Copilot CLI。

## P2：构建段完整化

- StageRun（design / build / ship）与段间产出物交接；开发与自测同一会话。
- GateRunner：应用执行门禁脚本（按技术栈默认命令），实时输出到自测面板；失败按 harness 配置决定是否交给 agent 修。
- `ui_check`（隐藏窗口截图 + 控制台错误 + 失败请求）。
- reviewer：SDK 自定义 agent，只读工具白名单。要有测试证明 shell 和写类自定义工具确实被挡住。
- Harness 最小版：编译成 SDK 的 `instructions` / `skills` / `agents` / `hooks` / `availableTools`。
- 待你处理（收件箱）。

**验收标准**：一个跨 2 个以上仓库的任务能在一个构建会话里完成开发、门禁全绿、reviewer 无阻断问题。

## P3：设计段与交付段

- 设计段：agent 起草 Confluence 技术方案，右侧设计评审面板，发布 + @leader。
- 交付段（应用驱动，不开会话）：部署泳道（PR 合并 / Actions / Jenkins ci→release→cd 状态与日志），失败时一键“带日志回到构建”或叫 agent 分析。
- 提测：Jira 状态流转 + 人工选择 QA。
- Release 总览页。
- 验收标准证据链：每条 Jira 验收标准关联设计版本、commit、门禁结果、截图、流水线运行，无法自动证明的标“需人工检查”。
- 前置条件：确认测试环境的部署流程。

**验收标准**：一个任务从选中到提测全程不离开应用（设计评审除外）。

## P4：试用与推广

- 打包分发：Windows / macOS 签名与公证、内部自动更新（含灰度）、诊断包导出。
- zh-HK 翻译补齐，三语 key 一致性检查进 CI。
- Harness 分层（公司 → 支柱 → 个人）与版本记录、一键脚本。
- 个人全局统计：按任务/段的 premium 用量、缓存断点、固定开销建议。
- 行为回归集：升级 SDK、模型或 harness 时批量运行，例如“外部写入必须等确认”“测试失败不能报告通过”“reviewer 不能写文件”。
- 结果度量：按服务观察 DORA 指标（变更提前期、部署频率、变更失败率、恢复时间）和人工审查负担；不按 token 或代码行数给个人排名。
- 5–10 人试用，收集反馈后再面向全员。

**验收标准**：试用者无需作者协助即可安装、登录、完成一个任务。

## 待确认

- 测试环境分支的代码到达方式。
- Confluence 模板（需用户提供）。
- IT 对应用的许可、签名证书、分发渠道。
- **代码托管位置**：项目面向几百人，长期应迁到公司内部的 GitHub Enterprise 组织。
- 应用名：“copilot-code”容易被误认为 GitHub 官方产品，找 IT 审批前可考虑换名。

## 待讨论（review 中未采纳）

- Windows 多仓库的已知坑（长路径 `core.longpaths`、Defender 扫描 `node_modules`、文件锁导致删除 worktree 失败、每个 worktree 一份依赖的磁盘占用）是否放进 P0/P1。
