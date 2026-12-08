# Snyk 依赖漏洞修复方案与影响范围报告（待评审）

- **Snyk 报告链接**：`<SNYK_URL>`
- **目标 Release 分支**：`<release-branch>`
- **扫描范围 / 阈值**：`<high,critical>`
- **微前端共享依赖检查结论**：`未命中 externals` 或 `⚠️ 命中共享依赖：<包名>，需与 root-config 确认`

## 1. 阻断漏洞与修复方案总览

| # | 漏洞 / CVE | 严重级别 | 受影响包与当前版本 | 引入方式（直接 / 传递路径） | 建议方案与目标版本 | 内部 npm 源可用？ | Node 22/24 兼容？ | 风险级别 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `<标题 / CVE>` | `high` | `<pkg@x.y.z>` | `direct` 或 `parent -> pkg` | `升级至 a.b.c` / `overrides` / `暂不改` | 是 / 否 | 是 / 待确认 | 低 / 中 / 高 |

## 2. 详细影响范围分析

### 2.1 `single-spa` 微前端边界核查
- 检查的配置文件：`<webpack/vite config、package.json peerDependencies>`
- 是否涉及 `externals` / import-map 共享包：`<是 / 否 + 具体说明>`
- 是否影响 `bootstrap` / `mount` / `unmount` 导出或构建产物格式：`<结论>`

### 2.2 业务代码引用与破坏性变更（Minor/Major 或 overrides 必填）
- 受影响的源码文件：`src/...`（列出实际搜索到的 import 和关键调用点）
- 潜在行为变化或需要同步修改的代码：`<具体说明，或「无业务代码改动」>`

### 2.3 无法直接升级的项（如有）
- 原因：`<无安全版本 / 内部源未同步 / 强依赖根项目版本>`
- 建议处理：`<替代包 / 临时 Snyk ignore 及建议过期时间>`

## 3. 获批后的执行与验证计划

1. 从 `origin/<release-branch>` 在独立 `git worktree` 切出 `fix/snyk-<id>`。
2. 局部更新依赖（不删除整个 `package-lock.json`），核对 `npm ls <pkg> --all`。
3. 依次验证：`verify-lockfile.mjs` → `npx snyk test`（若环境允许）→ `typecheck` → `eslint` / `oxlint` → `vitest` 全量 UT → `npm run build`。
4. 走完整 `gitguard` 提交流程后推送分支并创建 PR 指向 `<release-branch>`（不自动合并）。

---

**请确认**：是否同意按上述方案执行？（可回复「全部批准」、「只修第 X 项」或指定调整意见）
