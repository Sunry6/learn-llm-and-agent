---
name: fix-snyk
description: Evaluate impact and fix Snyk SCA/SAST vulnerabilities in React/TypeScript projects under unattended CI Harness rules.
---

# Fix Snyk Vulnerabilities (CI Harness Edition)

> 提示：请用你们公司现有的 Snyk 修复 Skill 替换或合并此文件；保留「CI 无交互约束」和「impact_report.md 输出规范」即可与 Harness 无缝配合。

## 执行原则

1. **禁止交互提问**：运行在无人值守 CI 中，不得等待用户输入。
2. **先评估再改码**：先分析漏洞依赖链路（直接依赖 vs 传递依赖）、是否涉及 Breaking Change，以及业务代码受影响范围。
3. **升级优先级决策树**：
   - **优先（Low Risk）**：直接依赖的 Patch / Minor 升级 -> 更新 `package.json` 并运行 `pnpm install` 刷新锁文件。
   - **次选（Medium Risk）**：仅在顶层直接依赖无可用修复版本时，对传递依赖使用 `pnpm.overrides`（或 npm `overrides`），并在影响报告中标注兼容风险。
   - **熔断（High Risk）**：若需要跨 Major 大版本升级核心库（如 `react`、`react-router`、`vite`、UI 组件库），或无官方安全版本 -> **不要强行升级**，仅在 `.ai-context/impact_report.md` 写明 Breaking API 影响清单和人工替代方案后退出。
4. **严格禁止**：
   - 禁止添加 `.snyk` ignore 规则绕过扫描；
   - 禁止删除或跳过现有单测；
   - 禁止执行 `git commit` 或 `git push`。

## 必须产出的报告格式（`.ai-context/impact_report.md`）

```markdown
### Root Cause & Vulnerability Summary
- **CVE / Snyk ID**: ...
- **Affected Package & Path**: `direct-pkg -> transitive-pkg@x.y.z`
- **Risk Level**: Low / Medium / High

### Fix Strategy
- 说明采用的是直接依赖升级、overrides 还是建议人工介入。

### Impact Scope
- 受影响的源码文件 / 运行时行为评估。
```
