# Jenkins 报错自动交 AI 分析修复：架构与防线设计

## 一、端到端 5 阶段闭环

```text
PR 合并 -> 现有脚本触发并轮询 Jenkins
  │
  ▼ (检测到 FAILURE / UNSTABLE)
[1. Context Collector]  wfapi + testReport + artifact 精准抽取，封装 incident-packet.json
  │
  ▼
[2. Deterministic Triage]
  ├── INFRA_ABORT  (超时/5xx/OOM/鉴权失败) ──► 熔断不调 AI（自动重跑或告警）
  ├── ANALYZE_ONLY (Snyk Major/CD配置异常) ──► 仅只读分析，建诊断 Issue
  └── CODE_FIXABLE (TS/Lint/UT/Minor Snyk) ──► workflow_dispatch 触发 ai-autofix.yml
        │
        ▼
[3. Runner Harness]  查重 -> 切分支 -> 本地先复现 -> 调用 Copilot CLI + Snyk Skill
        │
        ▼
[4. Guardrails & Verify]  Diff 防作弊检查 + repro/regression 命令全量验证（最多重试 3 轮）
        │
        ▼
[5. Human-in-the-Loop]  提交 Draft PR + Summary 报告 -> 支持 PR 评论区 `/ai-fix` 异步返工
```

## 二、为什么选 Runner 本地跑 Copilot CLI（方案 A）

- **代码与内网依赖留在企业内部**：Self-hosted Runner 原生连通私有 npm 源、内网 Snyk 与 Jenkins，只需通过 HTTPS（或企业代理）出网调用 Copilot API 做推理。
- **强 Harness 控制力**：外部确定性脚本完全掌控复现、工具白名单/黑名单、Diff 拦截和回归门禁。
- **原生复用项目 Skill**：Checkout 后仓库里的 `.github/skills/fix-snyk/SKILL.md` 直接对 Runner 上的 Copilot CLI 可见。

## 三、Runner 落地常见 3 个问题解答

### 1. Runner 没装 Copilot CLI 怎么办？
- Workflow 内直接通过 `npx -y @github/copilot` 或官方用户目录脚本 `curl -fsSL https://gh.io/copilot-install | PREFIX="$HOME/.local" bash` 按需拉取，无需 root 权限。
- 后续可用 `actions/cache` 缓存或打进 Runner Docker 基础镜像提速。

### 2. 修复过程能在 Actions 里看到吗？
- **能**。Harness 透传标准输出（`stdio: 'inherit'`），实时日志可见；
- 同时开启 `--log-dir .ai-context/logs --log-level debug` 并在 Job 结束时上传 Artifact 留档审计；
- 将 `impact_report.md` 与验证结果表写入 `$GITHUB_STEP_SUMMARY`，打开 Actions 页面一眼即可看清结论。

### 3. 能在 Actions 里和 AI 实时交互吗？
- **不能实时打字交互**（CI 必须加 `--no-ask-user` 防挂起）。
- 采用 **PR 评论区异步交互**替代：在 Draft PR 下回复 `/ai-fix 你的修改意见`，由 `ai-pr-comment.yml` 再次唤醒 Copilot CLI 在原分支上追加修复并重新验收。

## 四、4 条上线安全底线

1. **禁止套娃递归**：`fix/ai-*`、`copilot/*` 分支绝不触发自动修复。
2. **绝不自动合并**：AI 提交的 PR 永远是 `--draft`，受分支保护与 `CODEOWNERS` 约束。
3. **防作弊 Diff 护栏**：新增代码行中出现 `.skip`/`xit`/`@ts-ignore`/`@ts-nocheck`/`eslint-disable`/`snyk ignore`，或改动超过 10 个非锁文件，或修改 `.github/` 与 `Jenkinsfile`，一律拦截。
4. **硬性成本封顶**：`INFRA_ABORT` 熔断 + `fingerprint` 查重 + 最大 3 轮重试 + Job 20 分钟超时。
