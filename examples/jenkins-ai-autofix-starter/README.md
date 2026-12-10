# Jenkins CI/CD 可观测 + AI AutoFix 落地套件（React 前端版）

本仓库套件整理了面向 React/TypeScript 前端项目的 **Jenkins 可观测性 + 失败精准抽取 + AI 自动分析修复闭环** 完整方案与脚手架代码。

## 核心设计原则

1. **高信噪比上下文（Context Collector）**：绝不把几万行 Jenkins Console Output 直接丢给 AI，而是通过 `wfapi`、`testReport`、`artifact` 精准提取结构化报错、触发 PR Diff 与复现命令，封装为 `incident-packet.json`。
2. **确定性分诊与熔断（Triage）**：网络超时、代理抖动、Agent OOM、凭证过期等基建问题直接 `INFRA_ABORT`，不消耗 AI 额度、不误改业务代码；Snyk Major 升级或 Release CD 异常降级为 `ANALYZE_ONLY`（仅输出影响报告）。
3. **外置确定性 Harness（Verification Harness）**：Copilot CLI 跑在你们自己的 Self-hosted Runner 上，只负责读代码、调用 Skill 分析与改码；**前置复现、Diff 防作弊护栏、回归验收、重试上限与创建 Draft PR** 全部由确定性脚本接管。
4. **异步人在回路（Human-in-the-Loop）**：自动产出的结果默认是 **Draft PR**，支持在 PR 评论区输入 `/ai-fix <修改意见>` 持续唤醒 AI 返工并追加 Commit。

---

## 目录结构

```text
.
├── README.md                                  # 项目总览与快速推送指南
├── ROADMAP.md                                 # 按天拆分的 7 天渐进落地清单
├── Jenkinsfile.snippet.groovy                 # Jenkinsfile 最小增强片段（归档 JUnit/Snyk/ESLint 报告）
├── docs/
│   ├── 01-jenkins-agent-observability.md      # Jenkins Agent 四维可观测与告警设计
│   └── 02-architecture-and-guardrails.md      # 端到端架构、Runner 常见问题与安全防线
├── .github/
│   ├── skills/
│   │   └── fix-snyk/
│   │       └── SKILL.md                       # 适配无人值守 CI Harness 的 Snyk Skill 参考模板
│   └── workflows/
│       ├── ai-autofix.yml                     # 主修复工作流（接收 incident_json，运行 Harness）
│       └── ai-pr-comment.yml                  # PR 评论区 `/ai-fix` 异步交互返工工作流
└── scripts/
    ├── jenkins-incident/                      # 嵌入你现有轮询脚本的 Jenkins 报错抽取模块（零依赖）
    │   ├── types.ts
    │   ├── jenkins-client.ts
    │   ├── parsers.ts
    │   ├── extract-incident.ts
    │   └── dispatch.ts
    └── ai-autofix/                            # Runner 侧确定性控制脚本（Node 22+ 原生 ESM）
        ├── harness.mjs
        └── pr-comment-handler.mjs
```

---

## 快速导入到你的 GitHub 仓库

将压缩包解压到你的本地 Git 仓库根目录后，执行：

```bash
git checkout -b feat/jenkins-ai-autofix-blueprint
git add .
git commit -m "docs & feat: add Jenkins AI autofix blueprint, scripts and workflows"
git push -u origin feat/jenkins-ai-autofix-blueprint
```

然后按 `ROADMAP.md` 中的每日清单逐项改造和灰度验证即可。
