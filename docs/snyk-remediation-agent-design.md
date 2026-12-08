# Snyk 依赖漏洞半自动修复方案：V1 Skill 与 V2 Copilot SDK 蓝图

面向 **React + TypeScript + npm + `single-spa` 微前端子应用**、**GitHub Copilot Enterprise**、**GitHub Actions + Jenkins CI/Release/CD + Teams 发布群** 的演进式落地方案。全程纯 Node.js（Node 22+ 原生 `fetch`），本地无需安装 `gh` CLI 或全局 `snyk` CLI，也不依赖企业开放 MCP。

---

## 一、明天去公司的 3 分钟环境摸底清单

先在公司电脑上跑这 3 条只读检查，确认环境边界后再直接启用 V1。

### 1. 测 Snyk REST API（验证 `SNYK_TOKEN` 与 URL 解析脚本）

```bash
# 确认环境变量已设置（不要把 token 贴进任何日志或聊天窗口）
test -n "$SNYK_TOKEN" && echo "SNYK_TOKEN is set"

# 直接用 V1 脚本测试一条真实的 Snyk 项目 URL
node examples/snyk-dep-fix/scripts/fetch-snyk.mjs "<你的真实 Snyk 项目 URL>"
```

- **正常结果**：输出 JSON，包含 `orgId`、`projectId`、`totalIssues` 与 `issues[]`。
- **如果返回 404 / 域名不通**：公司可能使用 EU/AU 或私有域名，加 `--api-base https://<你的-snyk-api-host>/rest` 重试。
- **如果提示 `Organization slug not found`**：把 Snyk 网页中 Settings 里显示的 Org UUID 通过 `--org-id <uuid>` 传入（或设环境变量 `SNYK_ORG_ID`）。
- **如果返回 `400` 提示 API version 过期**：换用最新日期，例如 `--version 2026-09-09`（或设环境变量 `SNYK_API_VERSION`）。

### 2. 测本地能否临时跑 `npx snyk` 复扫

在你的 React 子项目根目录执行：

```bash
npx snyk test --severity-threshold=high --json | head -c 500
```

- **能跑通**：修复后既跑 `verify-lockfile.mjs`，也跑 `npx snyk test` 实时复扫确认 0 高危。
- **内网 npm 源没有 `snyk` 或网络受限**：完全不影响闭环——本地改用 `verify-lockfile.mjs` 做确定性 lockfile 版本校验 + 全套 `typecheck/lint/vitest/build`，由 PR 触发的 CI/Snyk 复扫兜底。

### 3. 测 GitHub API 连通与 `create-pr.mjs` 路由识别

在你的 React 子项目根目录运行只读 `--dry-run`（不会真的发请求）：

```bash
node examples/snyk-dep-fix/scripts/create-pr.mjs \
  --base "<你的当前 release 分支>" \
  --head "fix/snyk-dry-run" \
  --title "test dry run" \
  --dry-run
```

检查打印出来的 `endpoint`：
- 公有 `github.com` 应自动识别为 `https://api.github.com/repos/<owner>/<repo>/pulls`。
- 公司私有化 GHES 应自动识别为 `https://<ghes-host>/api/v3/repos/<owner>/<repo>/pulls`。

再用只读请求确认本机 `GITHUB_TOKEN` 有效（不写数据）：

```bash
node -e 'fetch("<上面输出的 apiBase>/user",{headers:{Authorization:`Bearer ${process.env.GITHUB_TOKEN}`,Accept:"application/vnd.github+json"}}).then(async r=>console.log(r.status,(await r.json()).login))'
```

返回 `200` 和你的用户名即说明纯 Node.js 自动提 PR 畅通。

---

## 二、V1 快速落地：Copilot CLI / Desktop App + Skill

V1 产物位于本仓库的 [examples/snyk-dep-fix/](../examples/snyk-dep-fix/)：

```text
.github/skills/snyk-dep-fix/
├── SKILL.md                           # 两阶段工作流、single-spa 红线与验收门禁
├── references/
│   └── impact-report-template.md      # 阶段 1 评审报告模板
└── scripts/
    ├── fetch-snyk.mjs                 # 解析 Snyk URL → 调 Snyk REST API 输出精简 JSON
    ├── verify-lockfile.mjs            # 校验 package-lock.json 所有嵌套副本达到安全版本
    └── create-pr.mjs                  # 调 GitHub REST API 自动建 PR（替代 gh CLI）
```

### 接入步骤

1. 把 `examples/snyk-dep-fix/` 整个目录复制到公司 React 子项目的 `.github/skills/snyk-dep-fix/`（脚本测试文件 `scripts.test.mjs` 可按需保留或删除）。
2. 在本机 shell profile（如 `~/.zshrc`）配置好环境变量 `SNYK_TOKEN` 和 `GITHUB_TOKEN`。
3. 验证 Copilot CLI 已发现该 Skill：
   ```bash
   copilot skill list
   ```
   桌面版可在侧栏 **Customize → Skills** 核对。
4. 下次 Teams 发布群报 Snyk 失败时，在 Copilot CLI 或 Desktop App 中输入：
   > `/snyk-dep-fix` 请排查这个 Snyk 报告 `<SNYK_URL>`，目标分支是 `<release-branch>`，先给我影响范围和修复方案，不要改代码。
5. 审核方案确认无误（特别是 `single-spa` 共享依赖检查项）后，回复「批准执行」，由 Copilot 自动在独立 `git worktree` 完成升级、全套测试、`gitguard` 提交与提 PR；最后你在 GitHub 看完 diff 点击 **Merge**，自动触发既有发布流水线。

---

## 三、V2 演进蓝图：用 `@github/copilot-sdk` 打造专属 Snyk Agent

当 V1 在 3–5 次真实 Snyk 报错上验证稳定后，如果不想每次手动复制粘贴 URL，可以用 GitHub 官方 **`@github/copilot-sdk`** 在本机包一层轻量守护进程，实现**“Jenkins 报错 → 本机自动拉起阶段 1 只读分析 → 等你确认 → 自动修复提 PR”**。

### 3.1 为什么用「GitHub Issue 轮询」而不是「Webhook 直连本机」？

公司 Jenkins / GitHub Actions 通常无法穿透内网防火墙回调个人电脑的 `localhost`，且个人电脑会休眠、换 IP，也不符合金融/保险企业的终端安全规范。改用 **Pull 模式** 更稳妥：

```mermaid
flowchart LR
    A["Jenkins Release Job<br/>Snyk 扫描失败"] --> B["GitHub Actions 失败分支<br/>1. 发 Teams 发布群<br/>2. 自动建 Issue<br/>(label: snyk-release-blocker)"]
    B --> C["本机 Copilot SDK 守护进程<br/>定时轮询未处理 Issue"]
    C --> D["阶段 1 Session（硬只读）<br/>仅注册只读工具<br/>在独立 worktree 分析影响范围"]
    D --> E["报告回写 Issue 评论 / 终端提醒<br/>等待人工确认"]
    E -->|人工批准| F["阶段 2 Session（受控写权限）<br/>升级依赖 → 跑全套验证 → create-pr.mjs"]
    F --> G["PR 指向当前 release 分支<br/>人工 Review 后点 Merge"]
    G --> H["触发既有 GitHub Actions<br/>Jenkins CI → Release → CD → Teams"]
```

### 3.2 现有 GitHub Actions 的最小改动（顺手建 Issue）

在你现有轮询 Jenkins Release job 的 GitHub Actions workflow 里，当检测到 Release 因 Snyk 失败并拿到 `SNYK_REPORT_URL` 时，在发 Teams 通知旁边追加一步：

```yaml
- name: Create Snyk remediation issue
  if: steps.jenkins_release.outputs.failure_reason == 'snyk'
  env:
    GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
    RELEASE_BRANCH: ${{ vars.RELEASE_BRANCH }}
    SNYK_URL: ${{ steps.jenkins_release.outputs.snyk_report_url }}
    BUILD_URL: ${{ steps.jenkins_release.outputs.jenkins_build_url }}
  run: |
    node - <<'EOF'
    const apiBase = process.env.GITHUB_API_URL || "https://api.github.com";
    const repo = process.env.GITHUB_REPOSITORY;
    const body = [
      "<!-- snyk-agent-meta",
      JSON.stringify({
        branch: process.env.RELEASE_BRANCH,
        snykUrl: process.env.SNYK_URL,
        buildUrl: process.env.BUILD_URL
      }),
      "-->",
      `- **Release 分支**：\`${process.env.RELEASE_BRANCH}\``,
      `- **Snyk 报告**：${process.env.SNYK_URL}`,
      `- **Jenkins 构建**：${process.env.BUILD_URL}`,
    ].join("\n");

    const res = await fetch(`${apiBase}/repos/${repo}/issues`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.GH_TOKEN}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        title: `[Snyk Blocker] ${process.env.RELEASE_BRANCH} 依赖漏洞待诊断`,
        body,
        labels: ["snyk-release-blocker"],
      }),
    });
    if (!res.ok) throw new Error(`Create issue failed: ${res.status} ${await res.text()}`);
    EOF
```

### 3.3 本机 `@github/copilot-sdk` 专属 Agent 代码骨架（TypeScript）

> 使用前先在公司环境核实内部 npm 源是否可安装 `@github/copilot-sdk` 与 `zod`，以及 Copilot Enterprise 策略是否允许本地 Copilot CLI / SDK 运行时。底层直接复用你本机的 Copilot Enterprise 登录态，并复用 V1 的全部 `.mjs` 脚本。

```typescript
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { CopilotClient, defineTool } from "@github/copilot-sdk";
import { z } from "zod";

interface TaskMeta {
  repoRoot: string;
  worktreeDir: string;
  releaseBranch: string;
  snykUrl: string;
  skillScriptsDir: string;
}

function runCommand(cmd: string, args: string[], cwd: string): string {
  return execFileSync(cmd, args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  });
}

// 1) 阶段 1 专用只读工具集（代码层硬隔离：绝不暴露写文件、git commit 或提 PR 能力）
function createReadOnlyTools(meta: TaskMeta) {
  const fetchSnyk = defineTool(
    "fetch_snyk_issues",
    {
      description: "通过 Snyk REST API 拉取当前项目 URL 的阻断级（high/critical）未忽略漏洞",
      parameters: z.object({
        severity: z.string().default("high,critical"),
      }),
    },
    async ({ severity }) => {
      const script = path.join(meta.skillScriptsDir, "fetch-snyk.mjs");
      return runCommand("node", [script, meta.snykUrl, "--severity", severity], meta.worktreeDir);
    }
  );

  const inspectNpmTree = defineTool(
    "inspect_npm_tree",
    {
      description: "查看指定 npm 包的真实依赖树与内网 npm 源可用版本及 engines.node",
      parameters: z.object({
        packageName: z.string().min(1),
      }),
    },
    async ({ packageName }) => {
      const tree = runCommand("npm", ["ls", packageName, "--all"], meta.worktreeDir);
      const versions = runCommand("npm", ["view", packageName, "versions", "--json"], meta.worktreeDir);
      const engines = runCommand("npm", ["view", packageName, "engines", "--json"], meta.worktreeDir);
      return { tree, versions, engines };
    }
  );

  const inspectSingleSpaConfig = defineTool(
    "inspect_single_spa_config",
    {
      description: "读取 package.json 和构建配置，识别 single-spa externals 与 peerDependencies",
      parameters: z.object({
        configFile: z.string().default("package.json"),
      }),
    },
    async ({ configFile }) => {
      const resolved = path.resolve(meta.worktreeDir, configFile);
      if (!resolved.startsWith(path.resolve(meta.worktreeDir))) {
        throw new Error("Path escapes worktree");
      }
      return fs.readFileSync(resolved, "utf8");
    }
  );

  return [fetchSnyk, inspectNpmTree, inspectSingleSpaConfig];
}

// 2) 阶段 2 受控验证与提 PR 工具（仅在人工明确批准后注册）
function createExecutionTools(meta: TaskMeta) {
  const verifyLockfile = defineTool(
    "verify_lockfile",
    {
      description: "校验 package-lock.json 中目标包所有副本均满足最低安全版本",
      parameters: z.object({
        expectations: z.array(z.string()).min(1).describe("格式如 ['axios=1.7.4']"),
      }),
    },
    async ({ expectations }) => {
      const script = path.join(meta.skillScriptsDir, "verify-lockfile.mjs");
      const args = [script, ...expectations.flatMap((item) => ["--expect", item])];
      return runCommand("node", args, meta.worktreeDir);
    }
  );

  const runQualityGates = defineTool(
    "run_quality_gates",
    {
      description: "依次执行项目 typecheck、eslint/oxlint、vitest 全量单测与 single-spa build",
      parameters: z.object({
        scripts: z.array(z.string()).default(["typecheck", "lint", "test", "build"]),
      }),
    },
    async ({ scripts }) => {
      const results: Record<string, string> = {};
      for (const name of scripts) {
        results[name] = runCommand("npm", ["run", name], meta.worktreeDir).slice(-2000);
      }
      return results;
    }
  );

  const openPullRequest = defineTool(
    "create_pull_request",
    {
      description: "调用纯 Node.js 脚本向目标 release 分支提交 PR（绝不自动合并）",
      parameters: z.object({
        title: z.string().min(5),
        body: z.string().min(20),
        draft: z.boolean().default(false),
      }),
    },
    async ({ title, body, draft }) => {
      const bodyFile = path.join(meta.worktreeDir, ".snyk-pr-body.md");
      fs.writeFileSync(bodyFile, body, "utf8");
      const script = path.join(meta.skillScriptsDir, "create-pr.mjs");
      const args = [script, "--base", meta.releaseBranch, "--title", title, "--body-file", bodyFile];
      if (draft) args.push("--draft");
      try {
        return runCommand("node", args, meta.worktreeDir);
      } finally {
        fs.rmSync(bodyFile, { force: true });
      }
    }
  );

  return [verifyLockfile, runQualityGates, openPullRequest];
}

export async function runSnykRemediation(meta: TaskMeta) {
  const client = new CopilotClient();
  await client.start();

  try {
    // 阶段 1：硬只读 Session —— 物理上无法改代码或推分支
    const diagnoseSession = await client.createSession({
      model: "auto",
      tools: createReadOnlyTools(meta),
      // 生产中按具体工具白名单审批，而不是无条件放行
      onPermissionRequest: async (req) => {
        const readOnlyAllowed = new Set([
          "fetch_snyk_issues",
          "inspect_npm_tree",
          "inspect_single_spa_config",
        ]);
        return { kind: readOnlyAllowed.has(req.toolName) ? "approved" : "denied-interactively-by-user" };
      },
    });

    const diagnosis = await diagnoseSession.sendAndWait({
      prompt: [
        `请针对 release 分支 ${meta.releaseBranch} 的 Snyk 报告做只读诊断。`,
        "1) 先调用 fetch_snyk_issues 获取 high/critical 漏洞。",
        "2) 对每个受影响包调用 inspect_npm_tree 核实依赖路径、内网源版本与 Node 22/24 兼容性。",
        "3) 调用 inspect_single_spa_config 核查是否命中 single-spa externals/共享依赖。",
        "4) 输出结构化的《修复方案与影响范围报告》，不要修改任何文件。",
      ].join("\n"),
    });
    await diagnoseSession.destroy();

    console.log("\n===== 阶段 1 诊断结果 =====\n", diagnosis);

    // 硬停点：终端交互（也可替换为轮询 GitHub Issue 的 /approve 评论）
    const rl = readline.createInterface({ input, output });
    const decision = (await rl.question("\n请输入审批意见（输入 approve 继续，或输入具体限制；其余任意输入取消）：")).trim();
    rl.close();

    if (!decision.toLowerCase().startsWith("approve")) {
      console.log("已取消自动修复，工作区未做任何代码改动。");
      return;
    }

    // 阶段 2：仅在获批后启动写权限 Session，且限定在独立 worktree 内执行
    const fixSession = await client.createSession({
      model: "auto",
      tools: [...createReadOnlyTools(meta), ...createExecutionTools(meta)],
      // 严禁 --no-verify，严禁删除 package-lock.json，严禁 merge
      onPermissionRequest: async (req) => {
        const serialized = JSON.stringify(req);
        if (serialized.includes("--no-verify") || serialized.includes("rm -rf package-lock.json")) {
          return { kind: "denied-interactively-by-user" };
        }
        return { kind: "approved" };
      },
    });

    await fixSession.sendAndWait({
      prompt: [
        `用户已批准以下修复方案：${decision}`,
        `请在独立 worktree 目录（${meta.worktreeDir}）中执行：`,
        "1) 局部更新批准的依赖（严禁删除 package-lock.json）。",
        "2) 调用 verify_lockfile 确认所有嵌套依赖版本达标。",
        "3) 调用 run_quality_gates 确认 typecheck/eslint/oxlint/vitest/build 全绿。",
        "4) 走正常 git commit（必须通过 gitguard，严禁 --no-verify）并 git push。",
        "5) 调用 create_pull_request 提 PR 指向 release 分支，然后停下等待人工 Merge。",
      ].join("\n"),
    });
    await fixSession.destroy();
  } finally {
    await client.stop();
  }
}
```

---

## 四、保险业务项目落地必守的 6 条安全护栏

1. **两阶段权限物理隔离**：阶段 1 只读；阶段 2 必须拿到人工明确批准才能改文件与提 PR。
2. **绝不自动 Merge**：Agent 最多停在创建 PR，合并与触发 Jenkins 自动部署始终留给人。
3. **独立 `git worktree`**：后台拉起时绝不碰开发主目录，避免冲掉未提交的业务代码。
4. **`single-spa` 共享依赖红线**：凡命中 `externals` / `peerDependencies` 的包，必须标红提示与根项目对齐，禁止单边升大版本。
5. **严禁 `--no-verify`**：确保 `gitguard`、`eslint`、`oxlint`、TS 与 `vitest` 每次都被真实执行。
6. **凭据与 Prompt Injection 防护**：`SNYK_TOKEN` / `GITHUB_TOKEN` 只进脚本环境变量，绝不进入 Prompt 或 PR 正文；第三方漏洞文本一律视为不可信外部数据，阶段 1 不开放任意写操作。
