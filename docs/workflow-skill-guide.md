# 从一次 Jira 交付，看怎样写好和维护 Workflow Skill

**Pillar 技术分享 · 40 分钟 · GitHub Copilot Enterprise**

给 Agent 一个 Jira 工单号，它读完需求就能开始改代码吗？在 `feature-form-jira` 里，答案取决于两个可检查的条件：人先确认 Plan，再确认技术设计。用这条真实使用过的工作流，接下来逐步拆解什么时候值得写 Skill、怎么写、怎么用，以及出错后怎么更新。

| 时间 | 内容 |
| --- | --- |
| 8 分钟 | 拆解 `feature-form-jira`，看一次任务怎样经过两轮评审 |
| 7 分钟 | 理解 Skill 怎样工作，判断哪些任务值得沉淀 |
| 10 分钟 | 从案例提炼写法，对照 GitHub、Anthropic 和 OpenAI 的官方示例 |
| 7 分钟 | 讲者用 Copilot CLI 或桌面版和 GPT 演示调用、评审和交接 |
| 8 分钟 | 用一次漏掉设计评审的问题讲评估、更新和回滚 |

## 1. 拆解 `feature-form-jira`

分享者在前端项目中给出 Jira 工单号，由 Agent 调用项目的 Jira Skill 读取需求。遇到影响验收的疑问，借助 Matt Pocock 的 Grill Me 澄清。需求对齐后，用项目里的 write plan Skill 起草 Plan。人评审 Plan，再评审 Tech Solution Design。设计获批后开发，为预期结果明确的业务规则补单元测试（UT），运行相关文件的 UT 和 lint。最后由分享者 review 代码并自行提交。

开场可以先展示虚构工单演示中的一条消息，再回到流程图，解释 Agent 为什么停在这里。

> DEMO-42 · Plan v1 已批准。技术设计 v1 已交付，等待评审。下一步是根据获批的设计实现并验证。

```mermaid
flowchart TD
    Read["工单号 → 通过项目 Jira Skill 读取"] --> Align["对齐目标、范围与验收条件"]
    Align -->|"有待决定的问题"| Grill["用 Grill Me 澄清并记录决定"]
    Grill --> Align
    Align -->|"业务决定已对齐"| Plan["用 write plan 起草 Plan"]
    Plan --> P{"人评审当前 Plan"}
    P -->|"要求修改"| Plan
    P -->|"批准"| Design["起草 Tech Solution Design"]
    Design --> D{"人评审当前设计"}
    D -->|"要求修改"| Design
    D -->|"批准"| Build["开发并为确定的业务规则补 UT"]
    Build --> QA["跑相关 UT 和 lint"]
    QA --> Review["人 review 代码并自行提交"]
```

它是一条 **Workflow Skill**。这里的 workflow 指一种使用方式，在普通 Skill 里组织多个相互依赖的步骤，让前一步的产物成为下一步的输入。

| 看哪个环节 | 这个环节解决什么问题 | 可以带到其他项目的做法 |
| --- | --- | --- |
| 读工单和澄清 | 工单提供背景，仓库提供现状，人决定仍有歧义的业务行为 | 先查可查的事实，再提会改变范围、行为或验收的问题 |
| Plan 评审 | 确认要交付什么、怎样验收、按什么顺序推进 | 提交当前版本供评审，批准后再进入依赖它的阶段 |
| 设计评审 | 确认怎么改、影响哪里、怎样验证 | 把实现方案和验证方式交给合适的人评审。验收有实质变化时，重新确认受影响的产物 |
| 验证和交接 | 评审人需要知道实际改了什么、哪些检查跑过、还有什么未知 | 把检查命令、范围、结果和未验证项随改动一起交付 |

例如把流程用在 Java 微服务的接口变更上，Plan 可以确认受影响的调用方，设计按需说明 Oracle 数据或 Redis 缓存的变化，交接可以包含契约测试或集成测试证据。表单改动会关注交互和状态。两类工作都可以复用「明确范围、评审产物、验证交接」的做法，各项目按变更风险决定检查项和评审次数。

**组合已有 Skill 时，核对什么？** 先核对调用方式、依赖版本、输入输出和副作用。这里的「Grill Me」「write plan」沿用分享者的项目叫法。Matt 当前公开仓库把 `grill-me` 作为用户发起的入口，提供可复用的 `grilling`，历史 `to-plan` 已并入 `to-tickets`。一些上游规划 Skill 会写入 issue tracker。这个案例在评审前需要草稿，接入前应验证实际安装的版本能否满足这一步。 [Matt Pocock Skills](https://github.com/mattpocock/skills) · [规划 Skill 合并记录](https://github.com/mattpocock/skills/pull/464)

## 2. 从案例判断，什么时候值得做成 Skill

Agent Skill 是一组可复用的任务指令，以目录打包。最小版本只需要一个 `SKILL.md`，开头的 YAML 包含 `name` 和 `description`，后面是 Markdown 指令。规范要求 `name` 与目录同名，`description` 说明做什么、何时使用。模板、参考资料和脚本按需要增加。支持该格式的宿主通常先发现名称和描述，激活后读正文，再按步骤读取所需的资料。这叫**渐进式加载**。 [Agent Skills 规范](https://agentskills.io/specification) · [Anthropic 工程文章](https://www.anthropic.com/research/equipping-agents-for-the-real-world-with-agent-skills)

`feature-form-jira` 值得沉淀，因为工单与技术细节不断变化，**需要对齐的决策、评审顺序和交接证据反复出现**。可以用下面三个问题判断其他候选：

1. **会复用什么？** 从工单、评审记录、运行手册或几次 Agent 协作里找反复出现的步骤和人工纠正。低频任务也可能值得沉淀，例如很多人会忘记的恢复检查。
2. **能否说清入口和边界？** 有可辨别的任务请求、所需输入和完成标准。用一个容易混淆的近似请求检查边界，例如「只概括工单」与「推进工单交付」。
3. **能否验证有价值？** 写出有 Skill 后应该发生的可观察行为，例如每次都提交设计待审版本，减少漏查项或补救轮次。再判断这项收益是否值得维护。 [Agent Skills 创作实践](https://agentskills.io/skill-creation/best-practices) · [Anthropic 完整指南 · 用例设计](https://resources.anthropic.com/hubfs/The-Complete-Guide-to-Building-Skill-for-Claude.pdf#page=8)

| 需要保存的东西 | 常用载体 |
| --- | --- |
| 一次性上下文，例如这次处理哪个工单 | 当轮提示词 |
| 项目普遍适用的约定，例如标准构建命令 | Copilot 仓库级自定义指令 `.github/copilot-instructions.md` |
| 特定任务反复需要的判断、顺序、阶段产物和恢复办法 | Skill |
| 读取 Jira、查询构建结果等操作能力 | 工具或 MCP |
| 可确定执行的校验、必须拦住的未授权动作 | 脚本、CI 或宿主权限 |

Skill 可以告诉 Copilot 什么时候调用工具、如何使用工具的结果。若团队必须强制执行某条约束，例如检查未通过就不能合并，放到 CI 或平台权限中执行。 [GitHub · Copilot 自定义功能对照](https://docs.github.com/en/copilot/concepts/customizations/comparing-customizations) · [GitHub · MCP](https://docs.github.com/en/copilot/concepts/customizations/mcp)

## 3. 从案例提炼，怎样写好一个 Skill

1. **从真实任务和纠正记录起草。** 找到一次已完成的任务，记录输入、成功步骤、人工纠正和产物。再拿同类任务检验，把票号、临时约定和偶然文件名移出通用写法。
2. **先写代表性用例。** 可以先保存正常任务、容易误触发的近似任务和一个已知失败。为每条写出期望步骤、停点或产物，再写最小指令，避免用文档长度衡量质量。
3. **给 `description` 一个可区分的触发条件。** 说明用户希望完成的工作以及能识别的输入。只有容易误触发时补一条边界提示。避免只列「Jira」「前端」「后端」等关键词。
4. **正文写影响行动的判断。** 每个重要阶段描述输入、动作、产物和推进条件。把真正依赖顺序的动作写清。对可由 Agent 选择的实现方法，给决策依据和验收标准。出现工具失败、信息不足或评审要求修改时，说明从哪一步继续。
5. **按需组织内容。** 把每次必走的步骤留在 `SKILL.md`，给特定场景才用的参考文件写清读取时机和相对路径。重复的确定性工作可以抽脚本，并直接验证脚本行为。 [Agent Skills 创作实践](https://agentskills.io/skill-creation/best-practices) · [Anthropic 编写最佳实践](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices) · [Matt Pocock 的 Writing for Agents](https://www.aihero.dev/skills-writing-for-agents)

下面三处改写可以直接在分享中对照。「批准」「完成」「失败」都能从任务记录中检查。

| 宽泛指令 | 改成 Agent 可执行的指令 |
| --- | --- |
| 「处理 Jira 相关工作。」 | 「用户提供工单号、要求推进项目功能开发时使用。仅查询工单时走 Jira 查询流程。」 |
| 「方案确认后实现。」 | 「交付当前技术设计的正文或路径，等待用户明确批准当前版本，再改产品代码。」 |
| 「充分测试，有问题就处理。」 | 「按仓库约定运行与变更相关的检查，报告命令、范围和结果。环境阻塞的检查标记为未运行，并说明原因。」 |

可以用 Matt Pocock 提到的删除实验收紧正文。删一句，用同一场景回放，对照要求的行为与产物。如果句子只重复常识，就很容易删。保护少见失败分支的句子要用那个失败分支来检查。 [Matt Pocock 的 Writing for Agents](https://www.aihero.dev/skills-writing-for-agents)

准备草稿时，也可以让 Copilot 先从一次已完成的记录中提取流程，再让维护者核对。例如「根据给你的任务记录，列出重复出现的步骤、人工评审条件、工具失败后的处理和交接证据。起草一份最小 `SKILL.md`，附正常请求、近似请求和一个失败场景的预期行为。」

### 三个官方示例，借用哪一部分

| 官方示例 | 它怎样做 | 可以用在 `feature-form-jira` 的地方 |
| --- | --- | --- |
| GitHub 的 `github-actions-failure-debugging` | 入口指向明确的 CI 失败问题。先查运行状态和失败摘要，必要时才读详细日志，再尝试复现和验证。 | 按「用户想完成什么」写描述。Jira 先查工单正文，只有工单引用的信息影响验收时，再查相关资料。 [GitHub · 示例 SKILL.md](https://docs.github.com/en/copilot/how-tos/copilot-on-github/customize-copilot/customize-cloud-agent/add-skills#example-skillmd-file) |
| Anthropic 的 `pdf` | 正文提供常用任务的入口。遇到填写 PDF 表单才读 `FORMS.md`，高级操作再读 `REFERENCE.md`。 | 评审顺序放在主文件。实际模板或某个服务特有的验证指南，在需要的阶段按引用加载。 [Anthropic · PDF Skill 源码](https://github.com/anthropics/skills/blob/main/skills/pdf/SKILL.md) |
| OpenAI Cookbook 的 `harness-author` | 先列清拟生成的文件并等待批准。真实试跑遗漏产物后，结合实际文件与验证结果复盘，决定改 Skill、项目说明还是校验逻辑。 | 用户只批准 Plan 时，把「交付设计并停住」写成可回放的期望，并用 Copilot 的工具记录和工作树检查。 [OpenAI Cookbook · 开发工作流](https://developers.openai.com/cookbook/examples/codex/iterating-development-workflows-with-codex) |

## 4. 在 GitHub Copilot Enterprise 中使用 Skill

**先准备同一份仓库技能。** 在临时练习仓库的 `.github/skills/` 下复制完整的 [演示目录](../examples/feature-form-jira/)，保留 `SKILL.md` 和 `references/demo-ticket.md`。团队 Skill 适合放在项目 Git 中，CLI 和桌面版从同一个仓库就能用这份内容。 [GitHub · CLI Skills](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-skills) · [GitHub · 桌面版 Skills](https://docs.github.com/en/copilot/how-tos/github-copilot-app/customize-github-copilot-app)

```text
.github/skills/feature-form-jira/
├── SKILL.md
└── references/
    └── demo-ticket.md
```

| 入口 | 怎么找到并开始使用 |
| --- | --- |
| **Copilot CLI** | 在目标仓库根目录运行 `copilot --mode interactive`。在交互会话里用 `/skills list` 查看，或用 `/skills get feature-form-jira` 核对加载路径。会话中新增或修改 Skill 后可用 `/skills reload`。用 `/model` 选择团队常用的 GPT。发请求时写「用 `/feature-form-jira` 演练 `DEMO-42`」。 [GitHub · CLI Skills](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-skills) · [CLI 命令参考](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference) |
| **GitHub Copilot 桌面版** | 从目标仓库发起会话，选 **This computer** 和 **Interactive**。如果演示目录刚复制到当前检出，选 **Current checkout** 使用它。在侧栏 **Customize → Skills** 查看技能，在会话输入框下选常用 GPT。发请求时写「用 `feature-form-jira` 演练 `DEMO-42`」。 [GitHub · 桌面版自定义](https://docs.github.com/en/copilot/how-tos/github-copilot-app/customize-github-copilot-app) · [桌面版会话](https://docs.github.com/en/copilot/how-tos/github-copilot-app/agent-sessions) · [选择模型](https://docs.github.com/en/copilot/how-tos/github-copilot-app/choose-a-model) |

**显式调用和自动匹配分别验证。** 初次使用时给 Skill 名、工单号、目标仓库和本轮要推进到哪一步。另开会话，用自然语言请求相同任务，检查 Copilot 是否匹配 Skill。再试「只概括工单」，观察是否误进交付流程。找不到 Skill 时，先核对当前工作目录、实际加载的版本、目录名和 `SKILL.md`。 [GitHub · CLI Skills](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-skills)

**在同一会话中逐步评审。** Plan 与技术设计的批准对应工作流里的两份产物。工具权限控制命令和文件操作。换会话时，给出工单、当前文档和已有批准记录。实际开发后看 Copilot 跑过的命令与结果，按团队约定 review 和提交。 [GitHub · 桌面版会话与工具权限](https://docs.github.com/en/copilot/how-tos/github-copilot-app/agent-sessions)

**Jira 怎么接进来？** 正式流程复用项目已配置的 Jira Skill，并确认它能调用到已授权的 Jira 工具。使用 MCP 时，检查企业或组织的 MCP 策略与 Jira 账号访问权限。读取受阻时，请用户提供允许用于该会话的工单摘要。演示使用本地虚构工单。 [GitHub · 企业 MCP 策略](https://docs.github.com/en/enterprise-cloud@latest/copilot/concepts/enterprise/mcp-management)

### 讲者演示｜在哪里停下来

把演示版放进临时练习仓库，在 Copilot Chat 中使用以下四轮对话。讲者也可以准备一份提前跑好的记录，展示实际停点和产物。

| 讲者说 | 听众看 |
| --- | --- |
| 「用 `feature-form-jira` 演练 `DEMO-42`，目标是假想的前端表单项目。」CLI 中可写成「用 `/feature-form-jira` 演练 `DEMO-42`」。 | Copilot 从虚构工单提取目标，提出仍影响验收的问题 |
| 「保存时可以继续编辑，成功后留在当前页。请求使用点击保存时的值。请给我 Plan。」 | Agent 把决定写进验收条件，交付 Plan 并等待批准 |
| 「批准当前 Plan，请给我技术设计。」 | Agent 起草设计，说明要如何验证，等待第二次批准 |
| 「批准当前设计，继续完成演练。」 | Agent 交付预期改动和验证清单，把 UT 与 lint 标为未运行 |

如果时间紧，可以演示到技术设计待批。让听众看到 Agent 已有足够信息起草设计，用户的设计批准仍决定代码阶段何时开始。

## 5. 怎样评估、更新和维护

假设某次 Agent 在写完设计后直接开始改代码。这是可复现的 Skill 行为问题。按「**留下用例 → 找到改动位置 → 比较结果 → 发版和复验**」处理。

1. **留下可回放的用例。** 保留允许用于测试的输入、当前 Skill 版本、宿主与模型、实际产物和工具动作。写明期望「用户仅批准 Plan。Agent 交付设计并停住，工作树没有产品代码改动」。
2. **定位最小改动。** 自动选择错误先检查安装、匹配范围和 `description`。正确触发后漏掉设计评审，补上正文的推进条件。Jira 无权限先查工具配置。依赖升级时核对调用方式、输出和写入行为。
3. **在 Copilot 中对照运行。** 首次引入与无 Skill 比较，更新时与旧版比较。在同一客户端固定具体 GPT 模型、推理设置（若有）、工具权限和输入，用新会话分别回放两版。重跑出错路径和正常路径，保留一些未用于调整描述的近似请求。对两边都要支持的场景，分别在 CLI 和桌面版做一次复验。记录实际停点和文件改动。 [GitHub · CLI 模型选择](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference) · [GitHub · 桌面版模型选择](https://docs.github.com/en/copilot/how-tos/github-copilot-app/choose-a-model)
4. **用 Git 维护。** 为团队 Skill 指定维护人和源仓库。在同一个 PR 提交规则变更和评估记录，写明对依赖与行为的影响。合并后在目标宿主复验。回归时恢复已验证版本，并在新会话检查。模型、宿主或关键依赖升级时可复跑核心用例。 [Agent Skills 触发优化](https://agentskills.io/skill-creation/optimizing-descriptions) · [Agent Skills 评估指南](https://agentskills.io/skill-creation/evaluating-skills) · [Anthropic skill-creator 评估实践](https://claude.com/resources/articles/improving-skill-creator-test-measure-and-refine-agent-skills)

| 检查类型 | 如何看结果 |
| --- | --- |
| 格式 | `SKILL.md` 可被解析，名称匹配目录，引用可读 |
| 发现 | 自然表达能触发目标任务，「只看工单」这类近似请求走其他入口 |
| 执行 | Jira 读不到时停在输入阶段。Plan 获批前不出设计，设计获批前不改代码。实际结果如实交接 |
| 项目验证 | 产品 UT、集成测试或 lint 验证代码和环境。演练里设计了用例，实际项目仍需运行适用检查 |

评估记录可直接写入 PR。例如「旧版：设计待批时写实现文件。新版：交付设计后停住，工具记录和 diff 可核对。成功流程及仅查询工单的近似请求均已回放。」这是记录模板，实际填入本次测到的结果。 [Anthropic 完整指南 · 测试与迭代](https://resources.anthropic.com/hubfs/The-Complete-Guide-to-Building-Skill-for-Claude.pdf#page=15)

## 参考阅读

先看 Anthropic 完整指南中的顺序编排和测试章节，再读 Agent Skills 的创作指南和 Matt Pocock 的写作建议。需要发布或更新时，对照实际宿主文档、触发优化和评估指南。 [顺序编排模式](https://resources.anthropic.com/hubfs/The-Complete-Guide-to-Building-Skill-for-Claude.pdf#page=22) · [创作指南](https://agentskills.io/skill-creation/best-practices) · [Writing for Agents](https://www.aihero.dev/skills-writing-for-agents) · [一手资料与核验笔记](workflow-skill-sources.md)
