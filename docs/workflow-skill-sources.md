# Workflow Skill 一手资料与核验笔记

核验于 2026-12-02。阅读顺序按用途排列，适合配合 `feature-form-jira` 案例回看原文。

## 先做出一个 Skill

- **Agent Skills Quickstart** 用一个不足 20 行的 `SKILL.md` 演示创建、发现、触发和执行。适合作为第一次动手练习。示例在 VS Code 上运行，各宿主的发现目录和调用方式查各自文档。[官方 Quickstart](https://agentskills.io/skill-creation/quickstart)
- **Agent Skills 规范** 给出了可移植的目录结构。`SKILL.md` 的 YAML frontmatter 包含 `name` 和 `description`，正文使用 Markdown。`name` 与目录同名，1–64 个字符，使用小写字母、数字和连字符，连字符不能连续或放在两端。`description` 为 1–1024 个字符，写清用途和适用时机。`scripts/`、`references/` 和 `assets/` 按需添加。[Agent Skills Specification](https://agentskills.io/specification)
- 规范推荐渐进式加载。先提供名称和描述用于发现，选中后加载 `SKILL.md`，各步骤再读取引用资料。建议主文件少于 500 行、核心指令少于约 5,000 tokens，引用路径相对 Skill 根目录，尽量一层可达。[规范 · Progressive disclosure](https://agentskills.io/specification#progressive-disclosure)

## 从真实工作提炼流程

- **Agent Skills 编写指南** 从一次真实执行开始，提取成功步骤、人工纠正、输入输出和项目约定。用步骤表达动作，用模板约束交付物，用校验结果决定下一步。适合把「我每次都要提醒 Agent 先等 Plan Review」改成「提交 Plan 后停在审阅状态，等对当前版本的确认再写设计」。后一句是对本案例的应用。[官方 Best practices](https://agentskills.io/skill-creation/best-practices)
- **Anthropic 完整手册** 第 8–9 页以「触发、步骤、结果」描述用例。第 22 页的顺序编排模式强调步骤依赖、阶段校验和失败恢复。应用到案例中，Jira 读取交给现有项目能力，Plan 和 Design 的顺序、评审条件及 Jira 读取失败后的处理写进 workflow。[手册 · 用例设计](https://resources.anthropic.com/hubfs/The-Complete-Guide-to-Building-Skill-for-Claude.pdf#page=8) · [手册 · 顺序编排模式](https://resources.anthropic.com/hubfs/The-Complete-Guide-to-Building-Skill-for-Claude.pdf#page=22)
- **Anthropic skill-creator 实践** 将 Skill 的常见价值概括为能力提升和流程偏好编码。`feature-form-jira` 主要体现后者，价值可以用行为验证，例如 Plan 未获同意时，Agent 是否停住并交付待审版本。手册第 15–17 页可用于理解触发测试、功能测试和基线比较。自动评估与基准能力以 Anthropic 2026 年 3 月 3 日的更新为准。[手册 · 测试与迭代](https://resources.anthropic.com/hubfs/The-Complete-Guide-to-Building-Skill-for-Claude.pdf#page=15) · [Anthropic · Test, measure, and refine Agent Skills](https://claude.com/resources/articles/improving-skill-creator-test-measure-and-refine-agent-skills)
- **Matt Pocock 的 `writing-for-agents`** 适合起草和审阅 Agent 会读的文件。给每步写可观察的结束条件，把每次都需要的动作留在主文件，为分支才用的模板注明何时读、去哪读。删一句后跑一次案例，检查 Agent 的行为是否改变。单次跑通提供素材，发布前抽掉票号、文件名等个案细节，用同类的另一个任务验证。[AI Hero · The /writing-for-agents Skill](https://www.aihero.dev/skills-writing-for-agents) · [Skill 源码](https://github.com/mattpocock/skills/blob/main/skills/productivity/writing-for-agents/SKILL.md)

## Copilot CLI 与桌面版参考

- **共享路径。** CLI 支持项目目录 `.github/skills/<name>/SKILL.md`，个人目录可用 `~/.copilot/skills/<name>/SKILL.md`。桌面版继承仓库和 CLI 已配置的 Skills，也可从侧栏的 Customize → Skills 管理。仓库级配置便于评审、版本管理和分享。[GitHub · CLI Skills](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-skills) · [GitHub · 桌面版自定义](https://docs.github.com/en/copilot/how-tos/github-copilot-app/customize-github-copilot-app)
- **找到 skill 与调用是两步。** CLI 支持 `/skills list` 查看、`/skills get <name>` 核对、`/skills reload` 重载，并在请求中用 `/<name>` 显式指定。桌面版支持从会话内管理 Skills，也可用 `/skills reload` 刷新。测试自动匹配时用一个没有显式指定技能名的新会话。[GitHub · CLI Skills](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-skills) · [GitHub · 桌面版 Slash commands](https://docs.github.com/en/copilot/reference/github-copilot-app-reference/slash-commands)
- **模型、会话模式和工具权限各有作用。** CLI 用 `/model`，桌面版在输入框下选模型。回放时记录具体 GPT 模型和推理设置。桌面版的 Interactive 模式便于分步交流，工具权限另行设置。企业可按策略管理 MCP 的启用与允许范围。[GitHub · CLI 命令参考](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference) · [GitHub · 桌面版会话](https://docs.github.com/en/copilot/how-tos/github-copilot-app/agent-sessions) · [GitHub · 企业 MCP 管理](https://docs.github.com/en/enterprise-cloud@latest/copilot/concepts/enterprise/mcp-management)

## 核对 Matt Pocock 的工作流

`mattpocock/skills` 在本次查看的 GitHub 快照约有 33.8 万 stars。用它学习访谈、规格和任务拆解的组合方式，可从作者的 Main Flow 或端到端演示开始。[GitHub 原仓库](https://github.com/mattpocock/skills) · [作者的 Skill 导览](https://www.aihero.dev/skills) · [作者的端到端演示](https://www.youtube.com/watch?v=M6mYodf0dJM)

- 当前上游 `/grill-me` 是用户发起的入口，内部调用 `grilling`。`grilling` 按决策依赖分轮提问，每轮问当前能决定的问题，给出建议并等待答复。能从代码库或工具核实的事实先核实，把产品决策留给人。教学示例可以按这套原则组织澄清轮次。[`grill-me` 源码](https://github.com/mattpocock/skills/blob/main/skills/productivity/grill-me/SKILL.md) · [`grilling` 源码](https://github.com/mattpocock/skills/blob/main/skills/productivity/grilling/SKILL.md)
- 案例中的「write plan」沿用使用者对所在项目的叫法，具体包名和固定版本回公司后核对。当前公开上游记录显示，旧 `to-plan` 与 `to-issues` 合并到 `to-tickets`，旧 `to-prd` 改名 `to-spec`。`to-spec` 会发布规格到配置的 issue tracker，`to-tickets` 会按项目配置把拆分结果写入本地文件或发布到 tracker。评审前只需本地 Plan 草稿时，应选符合这项约束的版本或在 workflow 中直接写明草稿输出规则。[Matt Pocock · 规划 Skill 合并记录](https://github.com/mattpocock/skills/pull/464) · [`to-spec` 源码](https://github.com/mattpocock/skills/blob/main/skills/engineering/to-spec/SKILL.md) · [`to-tickets` 源码](https://github.com/mattpocock/skills/blob/main/skills/engineering/to-tickets/SKILL.md)

## 评估和更新时查什么

1. **触发准确性**。写真实表达及相近的负例，例如「从 DEMO-123 开发一个表单功能」和「帮我看下 DEMO-123 的状态」。自动触发随模型和客户端变化，同一输入用干净会话重复多次。保留一组用来验证、未参与改写描述的提示词。[Agent Skills · Optimizing skill descriptions](https://agentskills.io/skill-creation/optimizing-descriptions)
2. **执行质量**。用同一输入、模型和工具比较无 Skill、旧版与候选版。首轮选少量覆盖成功路径、边界和依赖失败的案例，按可观察结果评分，例如当前版本获批前是否写了实现文件。[Agent Skills · Evaluating skill output quality](https://agentskills.io/skill-creation/evaluating-skills) · [Claude · Skill authoring best practices](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices)
3. **改版复验**。用真实失败日志写复现输入，做最小修订，再重跑这个场景和已有场景。在目标宿主和模型更新、项目 Jira 读取方式或测试入口变更时，优先重跑依赖与评审停点。保留触发、执行和人工评审证据便于定位回归。[Anthropic · Skill Creator 源码](https://github.com/anthropics/skills/blob/main/skills/skill-creator/SKILL.md)

## 相近的公开案例与教学参考

| 参考 | 采用的讲法 |
| --- | --- |
| Matt Pocock 的真实功能交付复盘 | 从一次具体需求讲起，沿真实的澄清、评审产物和复盘走完。Pillar 分享沿用这个顺序，以 `feature-form-jira` 贯穿各节。[AI Hero · 端到端实践](https://www.aihero.dev/watch-me-ship-a-21-000-line-feature-with-mattpocock-skills~ez95n) |
| Box 的元数据提取 Skill | 源码和演示步骤一同提供。演示先预览，再确认实际效果。Pillar 分享也先展示一条可观察的结果，再回到指令解释 Agent 为什么停下。[Box · 演示与公开源码](https://github.com/box-community/box-mcp-agent-skill-metadata-extraction) |
| OpusClip 的续约分析 | 先验证一份实际交付，再把重复的输入和输出写进共享 Skill。这个案例可用来说明沉淀的起点也可以是非研发工作。[Anthropic · OpusClip 案例](https://claude.com/customers/opusclip) |
| OpenAI Cookbook 的开发工作流 | 用实际变更、工具记录、评审意见和用户纠正做复盘，据此决定改 Skill、项目说明还是校验工具。教程中的「错过设计评审」按这个思路定位。[OpenAI Cookbook · Retrospective](https://developers.openai.com/cookbook/examples/codex/iterating-development-workflows-with-codex#retrospective) |
| Philipp Schmid 的 Skill 评估演讲 | 先讲可观察行为，再演示如何把评估留在 Skill 旁边。可从 12:35 的小型评估示例开始看。[AI Engineer · Don't Ship Skills Without Evals](https://ai.engineer/talks/0vphxNt4wyk-dont-ship-skills-without-evals) |
