# 7 天渐进落地执行清单

建议不要第一天就全自动提 PR，而是按照「先看清报错 -> 再跑通只读分析 -> 最后放开低风险自动修复」的节奏灰度上线。

---

## Day 1：摸底环境与准备前置权限
- [ ] 确认 Self-hosted Runner 机器的 Node 版本（需 Node 22+）、包管理器（`pnpm`/`npm`/`yarn`）、`gh` CLI 和 `snyk` CLI。
- [ ] 验证 Runner 能否通过直连或企业代理访问 GitHub Copilot API（可执行 `npx -y @github/copilot --version` 测试拉包与网络）。
- [ ] 确认 Copilot 鉴权方式：
  - 若组织已开启 `Allow use of Copilot CLI billed to the organization`，保留 Workflow 的 `permissions.copilot-requests: write`；
  - 否则准备一个带 `Copilot Requests` 权限的 Fine-grained PAT，存入仓库 Secret `COPILOT_GITHUB_TOKEN`。
- [ ] 在目标 GitHub 仓库创建两个 Label：`ai-autofix`、`needs-human`。

## Day 2：接入 Jenkins 错误精准抽取（纯观察模式）
- [ ] 将 `scripts/jenkins-incident/` 复制到你们现有的“合并 PR 后触发 & 轮询 Jenkins”脚本仓库中。
- [ ] 调整 `parsers.ts` 中 `inferStageType` 的正则，对齐你们 Jenkinsfile 实际的 Stage 名称。
- [ ] （可选但强烈建议）参考 `Jenkinsfile.snippet.groovy`，在 Jenkinsfile 的 `post { always { ... } }` 补上 JUnit、Snyk JSON、ESLint JSON 的归档。
- [ ] 跑 1~2 天观察模式：每次失败只打印或保存 `incident-packet.json`，人工抽查：
  - 失败节点定位准不准？
  - 基建报错（超时、OOM）有没有被正确标为 `INFRA_ABORT`？
  - 生成的 `reproCommand` 在本地能不能复现？

## Day 3：跑通 Workflow 与 `ANALYZE_ONLY` 只读分析
- [ ] 将 `.github/workflows/ai-autofix.yml` 与 `scripts/ai-autofix/harness.mjs` 放入目标 React 仓库。
- [ ] 在 GitHub Actions 页面通过 **Run workflow** 手动粘贴一份前一天抓到的 `incident-packet.json`（先手动把 `category` 改成 `ANALYZE_ONLY`）。
- [ ] 验证：
  - Copilot CLI 能否顺利拉起并读取仓库代码；
  - Actions 的 **Step Summary** 是否展示出了 `impact_report.md`；
  - 日志 Artifact（`.ai-context/logs`）是否成功上传；
  - 是否自动生成了诊断 Issue。

## Day 4：放开 `TYPECHECK` 与 `LINT` 自动修复（最低风险）
- [ ] 构造一次合并后 TS 类型冲突或 ESLint 报错，走完整的 `CODE_FIXABLE` 链路。
- [ ] 验证确定性 Harness 的 5 道关卡是否逐一生效：
  1. `fingerprint` 查重生效；
  2. 本地前置 `reproCommand` 确实复现了失败；
  3. Diff 护栏能拦截 `@ts-ignore` / `.skip` 等作弊改动；
  4. `regressionCommands` 全绿后自动提了 **Draft PR**；
  5. PR 正文包含完整的影响评估和验证结果表。

## Day 5：接入公司现有的 Snyk 修复 Skill
- [ ] 把你们公司电脑上已有的 Snyk 修复 Skill 提交到 `.github/skills/fix-snyk/SKILL.md`（可参考本套件里的模板补上无交互约束与 `impact_report.md` 输出规范）。
- [ ] 在 Runner 环境变量中配置 `SNYK_TOKEN`。
- [ ] 用一个 Patch/Minor 级别的真实 Snyk Issue 测试 `/fix-snyk` 在 Harness 下的自动升级、锁文件更新、回归测试与 Draft PR 产出。
- [ ] 再用一个 Major 升级漏洞测试，确认系统会熔断为 `ANALYZE_ONLY` 而不会盲目跨大版本破坏代码。

## Day 6：接入 `UT` 自动修复与 PR 评论区 `/ai-fix` 交互
- [ ] 将 `.github/workflows/ai-pr-comment.yml` 与 `scripts/ai-autofix/pr-comment-handler.mjs` 加入仓库。
- [ ] 找一个已生成的 Draft PR，在评论区回复：`/ai-fix 请补充一个边界条件单测，不要修改原有组件 Props`。
- [ ] 验证 Workflow 收到评论后会自动在原分支修改代码、重新跑校验、Push 新 Commit 并回复执行摘要。

## Day 7：打通现有轮询脚本的全自动 Dispatch + 整理团队规范
- [ ] 在你们现有轮询脚本的失败分支接入 `scripts/jenkins-incident/dispatch.ts`。
- [ ] 复核安全底线：
  - `fix/ai-*` 分支绝不二次触发自动修复（防套娃）；
  - AI 永远只提 Draft PR，禁止 Auto-merge；
  - 重试上限锁定 3 轮，Job 超时锁定 20 分钟。
- [ ] 结合这几天的真实案例，把可观测看板和排障链路沉淀成团队内部分享材料。
