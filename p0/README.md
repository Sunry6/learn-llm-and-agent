# P0 验证脚本

验证 copilot-code 的核心技术假设：Copilot SDK 在你的机器（尤其是 Windows + 企业网络）上能否工作。同一份脚本支持 macOS 和 Windows。

## 运行

要求 Node ≥ 20.19 或 ≥ 22.12，且本机已登录 GitHub Copilot（例如 `gh auth login` 或 Copilot CLI 已登录）。

```bash
cd p0
npm install
npm run check
```

Windows PowerShell 用法完全相同，**不需要单独的 Windows 版本**。可选环境变量：

- `P0_MODEL`：指定模型。
- `P0_TIMEOUT_MS`：单轮超时，默认 120000。
- `P0_RECORD=1`：额外保存原始事件流 `events-*.jsonl`，用作回放测试数据。**其中包含提示词、回复和工具输出**，只在本机使用，不要分享或提交。

脚本会自动清理继承的 `COPILOT_CLI_*` 等变量，避免破坏 SDK 自带 runtime。

## 检查项

| # | 检查 | 关注点 |
|---|---|---|
| 1 | 启动 runtime | 原生二进制能否在该系统启动（杀毒软件/权限） |
| 2 | 认证 + 模型列表 | 登录态、VPN/代理是否通 |
| 3–5 | 建会话、普通对话、**自定义工具 `defineTool`** | **企业策略禁用 MCP 时，自定义工具是否可用（最关键）** |
| 6 | 内置 shell 工具 + 权限回调 | `permissions.onRequest` 是否触发 |
| 7–9 | 第二轮对话、手动压缩、用量字段 | 上下文占用、压缩、缓存读写字段是否齐全 |
| 10 | MCP / skills 状态 | 企业策略下 MCP 的实际状态 |
| 11 | 子进程 runtime + 环境变量白名单 | 白名单下能否认证；父进程的变量（模拟令牌）不能出现在 agent 的 shell 里 |

脚本结束会列出 runtime 请求过的主机名（用于排查代理/防火墙），并生成 `report-<平台>-<时间>.json`。报告不含提示词、令牌或文件内容，已被 `.gitignore` 忽略。报告里有模型列表和访问过的主机名；分享时也可以只给终端输出里的 PASS/FAIL 行。

## Windows 注意

- `npm install` 需要能下载可选包 `@microsoft/copilot-sdk-win32-x64`（如公司有内部 npm 镜像，需要能代理到该包）。
- 如失败，请把终端输出和报告一起带回来。

## macOS 基线结果（2026-12-14，darwin/arm64，SDK 2.0.12）

11 项全部通过（第 11 项为后加）。关键事实：

- 自定义工具可调用，且触发权限回调（`kind: custom-tool`）。
- `assistant.usage` 逐次带 `inputTokens`、`cacheReadTokens`、`cacheWriteTokens`；`inputTokens` 已包含缓存读写，命中率 = `cacheRead / input`。
- `session.usage_info` 提供 `tokenLimit`（本次 200000）及系统/工具定义/对话三部分 token。
- **缓存有效期为 300 秒（5 分钟）**，来自 `cacheTtlSeconds` / `cacheExpiresAt`。
- 手动压缩（`session.rpc.history.compact`）可用，并产生 `session.compaction_*` 事件。
- SDK 默认连接是进程内，agent shell 会看到父进程全部环境变量；改用 `forSpawnedStdio({ env: 白名单 })` 后不再泄漏，认证正常（第 11 项）。
- 运行时访问的主机：`api.individual.githubcopilot.com`、`api.github.com`（个人账号；企业账号的主机可能不同，需要确认网络放行）。
