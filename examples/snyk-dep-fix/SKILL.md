---
name: snyk-dep-fix
description: 针对 React + TypeScript（npm、single-spa 微前端子应用）项目的 Snyk 依赖包漏洞报告链接，执行只读诊断、影响范围评估、人工评审后隔离修复、本地验证与提 PR。适用于 Jenkins Release 阶段 Snyk 报错并给出 Snyk 平台项目 URL，需要定位并安全修复依赖漏洞的场景。仅查询单个 npm 包信息或普通业务功能开发时不使用本 Skill。
---

# Snyk 依赖包漏洞修复工作流（React + TS / single-spa）

把 Snyk 依赖漏洞修复严格拆成两个阶段：**阶段 1 只读诊断与影响评估**，**阶段 2 获批后隔离修复、确定性验证与提 PR**。最终 PR 由人工评审并合并，以安全衔接既有 CI/Release/CD 流水线。

## 前置约束

- **凭据安全**：`SNYK_TOKEN` 与 `GITHUB_TOKEN` 只由脚本从本机环境变量读取，绝不在对话、日志、代码或 PR 描述中打印或硬编码。
- **不绕过本地护栏**：严禁使用 `git commit --no-verify` 跳过 `gitguard`、`eslint`、`oxlint`、TypeScript 检查或 `vitest`。
- **不破坏 Lockfile**：严禁删除整个 `package-lock.json` 重装。优先局部升级，留意本机 Node 22（npm 10）与 Jenkins Node 24（npm 11）的兼容性。
- **微前端红线**：本项目是 `single-spa` 子应用，改动共享/external 依赖前必须标红提示与根项目（root-config）对齐。
- **绝不自动合并**：只推进到提 PR，合并操作始终留给人。

---

## 阶段 1：只读诊断与影响范围评估（禁止改文件）

1. **确认输入**：获取本次报错的 **Snyk 平台 URL** 和目标 **release 分支名**（如未提供，先向用户确认）。
2. **拉取结构化漏洞清单**：运行脚本获取当前分支的阻断级依赖漏洞（默认 `high,critical`），不要直接抓取 Snyk 网页 HTML：
   ```bash
   node .github/skills/snyk-dep-fix/scripts/fetch-snyk.mjs "<SNYK_URL>"
   ```
   - 若 Snyk 平台使用私有域名，传 `--api-base https://<api-host>/rest`。
   - 若接口报错（401/403/网络不通），停止并报告状态码与排查建议，不要凭猜测编造漏洞列表。
3. **核查真实依赖树**：对每个受影响包执行：
   ```bash
   npm ls <pkg> --all
   ```
   确认是**直接依赖**还是**传递依赖**，并记录完整引入路径。
4. **排查 `single-spa` 共享依赖红线**：
   - 检查构建配置（如 Webpack/Vite 配置中的 `externals` / import-map 共享声明）以及 `package.json` 的 `peerDependencies`。
   - 如果受影响包属于共享/external 依赖（例如 `react`、`react-dom`、`single-spa`、`single-spa-react`、公共路由/UI 库），在报告中**标红警告**，说明不能只在子应用单边跨大版本升级，需确认根项目版本。
5. **核实内部 npm Registry 可用版本与 Node 兼容性**：
   - 对拟升级的目标包执行 `npm view <pkg> versions --json`（走项目当前 `.npmrc` 指向的内部源），确认安全版本在内网源已存在。
   - 检查目标版本的 `engines.node`（`npm view <pkg>@<ver> engines --json`），确保兼容本机 Node 22 与 Jenkins Node 24。
6. **分类并评估代码影响范围**：
   - **直接依赖 Patch/Minor**：评估变更日志与仓库引用点。
   - **传递依赖**：优先评估升级顶层父依赖；若父依赖无安全版或跨大版本风险高，再评估在 `package.json` 使用 `overrides` 定向覆盖，并说明对父包功能的潜在风险。
   - **Major 跨大版本**：在 `src/` 中全局搜索该包的 `import` 和核心 API 调用点，列出受影响文件清单和需要的代码适配。
   - **无安全版本 / 不可达**：明确标出，不强行改动，给出替代方案或带过期时间的临时豁免建议。
7. **输出报告并硬停等待评审**：
   - 读取 [影响范围报告模板](references/impact-report-template.md) 按其结构输出《修复方案与影响范围报告》。
   - **立即停下等待用户明确批准**（全部批准、部分批准或调整方案）。获批前不得修改任何仓库文件或切换当前工作目录分支。

---

## 阶段 2：获批后隔离修复、验证与提 PR

仅在用户明确批准当前方案后执行：

8. **准备隔离工作区**：
   - 优先使用独立 `git worktree` 从目标 release 分支拉出修复分支 `fix/snyk-<日期或简短标识>`，避免影响用户当前开发目录：
     ```bash
     git fetch origin <release-branch>
     git worktree add -b fix/snyk-<id> ../<repo>-snyk-fix origin/<release-branch>
     ```
   - 若用户要求在当前目录操作，先确认工作区干净再切分支。
9. **执行批准的修复**：
   - 直接依赖：执行 `npm install <pkg>@<safe-ver>`（或开发依赖加 `-D`）。
   - 传递依赖：按批准方案升级父包或配置 `overrides` 后执行局部更新，再运行 `npm ls <pkg> --all` 确认整棵依赖树已落到目标版本。
   - 如有跨版本 API 适配，仅修改影响报告中确认的文件，并补充或更新相关 `vitest` 单测。
   - 检查 `git diff --stat package-lock.json`，确认未引入异常的大面积无关重写。
10. **确定性验证（全部通过才允许提 PR）**：
    - **Lockfile 版本校验**：运行确定性脚本核对所有目标包（含嵌套传递依赖）均已达到安全版本：
      ```bash
      node .github/skills/snyk-dep-fix/scripts/verify-lockfile.mjs --expect <pkg>=<min-safe-ver>
      ```
    - **可选本地 Snyk 复扫**：若本机环境支持 `npx snyk`，运行：
      ```bash
      npx snyk test --severity-threshold=high --json
      ```
      核对原阻断漏洞归零且无新增 High/Critical 漏洞；若内网限制无法运行，如实记录为「未在本地运行，待 PR CI 复扫」。
    - **项目完整质量门禁**（按项目 `package.json` 实际脚本执行）：
      1. TypeScript 类型检查（如 `npm run typecheck` / `npx tsc --noEmit`）
      2. 代码规范检查（`eslint` + `oxlint`）
      3. 全量单元测试（`vitest`）
      4. 微前端构建验证（`npm run build`，核对产物与 `single-spa` 入口导出无报错）
    - 任一步失败时分析日志并尝试修复（最多尝试 3 轮）。超过 3 轮仍未通过则停止并向用户汇报完整错误日志，**绝不带病提 PR**。
11. **提交并提 PR（不合并）**：
    - 走正常 `git commit`（必须完整通过 `gitguard` 等 commit 钩子，严禁 `--no-verify`）。
    - `git push -u origin <fix-branch>`。
    - 写入 PR 说明草稿文件（含 Snyk 原 URL、版本前后对比、影响评估摘要、每项验证命令与真实结果、`single-spa` 共享依赖核查结论），调用纯 Node 脚本创建 PR（自动兼容 github.com 与 GHES，无需 `gh` CLI）：
      ```bash
      node .github/skills/snyk-dep-fix/scripts/create-pr.mjs \
        --base <release-branch> \
        --title "fix(security): remediate Snyk dependency issues for <release-branch>" \
        --body-file <pr-body-path>
      ```
12. **交接给人**：输出 PR 链接、worktree 清理命令提示以及需要人工重点复核的改动点。等待人在 GitHub 上评审并手动 Merge，触发既有发布流水线。
