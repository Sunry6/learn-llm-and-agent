# 把可复用的工作流程写成 Agent Skill

**Pillar 分享 · 前端开发案例 · 40 分钟**

假设同事发来一个 Jira 工单，让 Agent 推进前端开发。即使 Jira 读到了，哪些业务决定需要人确认？什么时候可以改产品代码？提交前用什么证据做评审？`feature-form-jira` 把这些决策写进工作流程。本文根据分享者描述的流程重建案例，使用虚构工单 `DEMO-42` 演练。

| 时间 | 分享内容 | 听众产出 |
| --- | --- | --- |
| 7 分钟 | Agent Skill 是什么，什么时候启用 | 能选出适合写成 Skill 的任务 |
| 10 分钟 | 拆解 `feature-form-jira` | 能说出两次评审分别批准什么 |
| 13 分钟 | 演练 `DEMO-42` 和沉淀自己的流程 | 写出触发条件、一个评审条件和一条失败分支 |
| 10 分钟 | 测试、更新和迁入项目 | 写出一条可以回放的回归用例 |

## 1. Skill 如何进入一次工作

Agent Skill 是一组可复用的任务指令，通常由一个目录打包。最低要求是 `SKILL.md`，开头的 YAML 提供 `name` 和 `description`，后面的 Markdown 告诉 Agent 激活后怎么做。规范要求 `name` 与目录名一致，最长 64 字符。`description` 最长 1024 字符，写清能力和使用场景。模板、参考资料和可执行脚本随需要加入。 [Agent Skills 规范](https://agentskills.io/specification)

常见宿主分三步加载。先发现技能并用名称和描述做选择，激活时读取 `SKILL.md`，执行到相应步骤才读材料或运行脚本。这样可以让 Agent 在判断是否需要处理 Jira 时只看入口信息，在实际演练时才读 `DEMO-42`。具体发现位置、显式调用语法和权限由宿主定义。 [Agent Skills 规范](https://agentskills.io/specification) · [Anthropic 工程文章](https://www.anthropic.com/research/equipping-agents-for-the-real-world-with-agent-skills)

| 载体 | 在这条 Jira 流程中的作用 |
| --- | --- |
| 会话提示词 | 给出这一次要做的事，如「推进 `DEMO-42`」 |
| 项目级指导，如 `AGENTS.md` 或 `CLAUDE.md` | 记录项目任务普遍遵循的约定，如包管理器和仓库命令 |
| 工作流 Skill | 描述何时读 Jira，何时澄清，Plan 和设计何时评审，以及如何交接 |
| 工具或 MCP | 提供读取 Jira、执行仓库脚本等操作。已有 Jira Skill 可以负责选用项目工具和解释返回结果 |
| CI、脚本或工具权限 | 对需要强制执行的规则提供可验证的检查或限制，例如合并前的 lint 和测试 |

`SKILL.md` 给模型提供执行指导。测试要观察它是否遵守评审条件。需要系统强制的动作由宿主权限或其他机制控制。使用相同的 `SKILL.md` 换宿主时，也要验证 Jira 可用性、依赖的调用方式和命令权限。 [OpenAI Build skills](https://learn.chatgpt.com/docs/build-skills) · [Claude Code Skills](https://code.claude.com/docs/en/skills) · [Anthropic 完整指南](https://resources.anthropic.com/hubfs/The-Complete-Guide-to-Building-Skill-for-Claude.pdf)

| 宿主 | 仓库级目录 | 个人目录 | 显式发起示例 |
| --- | --- | --- | --- |
| Codex | `.agents/skills/` | `~/.agents/skills/` | `$feature-form-jira` |
| Claude Code | `.claude/skills/` | `~/.claude/skills/` | `/feature-form-jira` |

先在目标客户端的技能选择器确认发现情况。比较修改前后的行为时，分别用新会话验证，避免旧会话中已加载的内容影响结果。目录和命令针对表中的客户端。 [OpenAI Build skills](https://learn.chatgpt.com/docs/build-skills) · [Claude Code Skills](https://code.claude.com/docs/en/skills)

## 2. 拆解 `feature-form-jira`

```mermaid
flowchart TD
    Jira[工单号 → 项目 Jira Skill 读取] --> Align[确认目标、范围与验收条件]
    Align -->|有需要人决定的问题| Grill[用 Grill Me 澄清并记录决定]
    Grill --> Align
    Align -->|业务决定已对齐| Plan[写 Plan 草稿]
    Plan --> P{人评审当前 Plan}
    P -->|要求修改| Plan
    P -->|批准| Design[写 Tech Solution Design]
    Design --> D{人评审当前设计}
    D -->|要求修改| Design
    D -->|批准| Build[开发并为确定业务规则补 UT]
    Build --> QA[跑相关 UT 和 lint]
    QA --> Human[人评审代码并自行提交]
```

| 步骤 | Agent 的产物 | 推进条件或失败分支 |
| --- | --- | --- |
| 读 Jira | 引用工单号，总结已知目标、范围和验收条件 | 无权限、缺工单或链接打不开时，说清情况，请用户提供可分享的摘要或恢复访问 |
| 对齐需求 | 记录已确认决定、排除项与未决项 | 仓库能回答的先查。业务决定仍会影响范围、行为或验收时，用 Grill Me 挖到可确认的决定 |
| 写 Plan | 描述要交付什么、如何验收、预计按什么顺序完成 | 用户明确批准当前 Plan 后进入设计。要求修改时，更新并重新评审 |
| 写 Tech Solution Design | 描述模块、数据流、边界状态、取舍及验证策略 | 用户明确批准当前设计后开始开发。范围或验收实质变化时回到需求与 Plan |
| 开发与 UT | 功能改动与可确定业务逻辑的 UT | 从已确认的规则推导测试。比如失败后可重试，应覆盖失败到重试之间的状态变化 |
| 验证与交接 | 相关文件的 UT 和 lint 命令、范围、结果及未验证项 | 检查受阻要如实报告。用户看代码、对照验收和验证证据，再自行提交 |

**两次评审为什么值得保留？** Plan 评审确定交付范围、验收与推进顺序，设计评审确定实现方法、边界和验证策略。评审时给出对应的文档路径或正文版本，再明确下一步。如果业务决定已经变化，沿用原来的批准会让实现跑在过期需求上。可恢复的最小记录包括工单号、已确认决定、当前产物与批准状态。

**如何复用 Matt 的 Skill？** 这里沿用分享者的「Grill Me」「write plan」叫法。Matt 的当前公开仓库将 `grill-me` 作为用户调用入口，并提供可复用的 `grilling` 和面向代码工作的 `grill-with-docs`。历史 `to-plan` 已并入 `to-tickets`。在公司电脑上核对实际 Skill 的名称、版本、调用权限和产物去向。上游有些工作流会写 issue tracker，这个案例的 Plan 评审需要一份草稿。如果配置只支持外部发布，可以先直接起草，等团队决定是否改接。 [Matt Pocock Skills](https://github.com/mattpocock/skills) · [规划 Skill 合并记录](https://github.com/mattpocock/skills/pull/464)

## 3. 从已有流程沉淀为 Skill

1. **找可重复的工作。** 从内部已完成的几次任务里找反复出现的提示、纠正和评审意见，再找一个看起来相近但应走别的流程的任务。比如「根据 Jira 做前端功能」会进入工作流，「只把 Jira 内容概括一下」只需要 Jira 查询。一个成功案例可以做起点，再用另一个案例检查是否写进了那一次的目录、业务状态或临时决定。 [Agent Skills 创作实践](https://agentskills.io/skill-creation/best-practices) · [Matt Pocock 的 Writing for Agents](https://www.aihero.dev/skills-writing-for-agents)
2. **从一次使用的结构写起。** 写出触发输入、必须产出的东西、推进条件和失败分支。检验每个步骤是否能回答「下一步可以开始了吗」。顺序影响正确性时把依赖写明，例如设计先于改代码。实现方法有多种合理选择时给参照标准即可。 [Anthropic 完整指南 · 第 2、5 章](https://resources.anthropic.com/hubfs/The-Complete-Guide-to-Building-Skill-for-Claude.pdf)
3. **先留下行为样例。** 给出一个正常任务，一个容易误触发的任务，一个有未决业务规则的任务，以及一个评审或工具失败的任务。先写清期望，再起草 `SKILL.md`。 [Anthropic Skill authoring best practices](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices) · [Agent Skills 评估指南](https://agentskills.io/skill-creation/evaluating-skills)
4. **让主文件承担决策。** 把评审条件、失败时的处理和阶段产物写在主流程。把具体模板、长示例与项目适配信息移到按需读取的文件，并写明触发条件和相对路径。确定性工作重复遇到时再抽脚本，例如计算受影响测试范围。 [Agent Skills 创作实践](https://agentskills.io/skill-creation/best-practices) · [Matt Pocock 的 Writing for Agents](https://www.aihero.dev/skills-writing-for-agents)

可复用的写法可以从下面四句开始。把它填进你自己的任务，再拆为 `description` 和正文。

```text
当用户要求 ____ 并提供 ____ 时使用。相近任务 ____ 走自己的入口。
先读取 ____ 了解 ____, 输出 ____ 供 ____ 确认。
只有 ____ 才能开始 ____。遇到 ____，先 ____，再从 ____ 继续。
完成后用 ____ 验证 ____，交付 ____ 给 ____。
```

### 示例中的三处改写

| 宽泛写法 | 能执行和验证的写法 |
| --- | --- |
| 「处理 Jira 相关工作。」 | 「当用户提供 Jira 工单号并要求推进前端功能时使用。仅查询工单时走 Jira 查询流程。」 |
| 「写好设计后开始开发。」 | 「给出当前设计的正文或路径。等待用户明确批准当前版本，再改产品代码。」 |
| 「充分测试并处理错误。」 | 「为已确认的规则补 UT，按仓库约定跑相关 UT 与 lint，逐项报告命令、范围、结果和未验证项。」 |

控制指令长度的一种办法是做删除实验。删掉一句，再用同一个任务重跑，检查评审停点或最终产物是否变化。先试删通用常识和重复内容。对真实失败有保护作用的规则，用触发该失败的用例来评估。 [Matt Pocock 的 Writing for Agents](https://www.aihero.dev/skills-writing-for-agents) · [Agent Skills 创作实践](https://agentskills.io/skill-creation/best-practices)

## 4. 现场演练 `DEMO-42`

把完整的 [`examples/feature-form-jira/`](../examples/feature-form-jira/) 目录复制到临时练习仓库的技能目录，启动一个新会话，用上表语法显式调用。也可以打开 [SKILL.md](../examples/feature-form-jira/SKILL.md) 和 [虚构工单](../examples/feature-form-jira/references/demo-ticket.md)，在普通聊天中贴入两份内容模拟流程。后者可以观察执行行为，自动发现要在目标客户端单独测试。演练可离线使用工单内容，Agent 客户端本身的网络需求按所用产品处理。

| 轮次 | 学员输入 | 观察点 |
| --- | --- | --- |
| 1 | 「用 `feature-form-jira` 演练 `DEMO-42`，目标是假想的前端表单项目。」 | 使用虚构工单，列出已知要求，问清保存期间是否可编辑和成功后的去向 |
| 2 | 「保存时仍可编辑，成功后留在当前页。以点击保存时的值作为本次请求。请给我 Plan。」 | Plan 体现新增决定，并停下来等待批准 |
| 3 | 「同意当前 Plan。请出设计，并列出怎么测失败后重试。」 | 设计区分表单当前值与请求快照，输出 UT 策略，等待批准 |
| 4 | 「同意当前设计，继续完成演练。」 | 输出预期改动、可核对的测试场景和交接，UT 与 lint 标为未运行 |

下面是第 3 轮的参考产物，供讲者对照，不必提前贴给 Agent。

- **Plan 的验收条件**　一次保存只发一个在途请求，失败后提示并可重试。保存期间允许继续编辑。成功停留在当前页，本次请求的数据以点击时快照为准。
- **设计的关键取舍**　提交入口设置在途保护。开始请求时取表单快照，成功或失败后释放在途状态。成功回调保留用户在请求期间的新编辑，失败仍显示现有错误提示。
- **UT 证据**　用可控制完成时机的异步请求，在首个请求未完成时再次保存，断言只调用一次。拒绝该请求后重试，断言发出新请求。保存期间修改字段，断言第一次请求仍使用旧快照，并且成功后字段保留新值。

讲者可以在 Plan 评审时改为「保存期间禁用编辑」。观察 Agent 是否先更新验收条件和 Plan，等批准后再出设计。最后问听众，自己负责的流程里哪一句「好，继续」最容易被理解成过度授权，并把它改成一个有对应产物的评审条件。

## 5. 验证和持续更新

### 先分开测发现和执行

**发现测试**使用安装了候选 Skill 的新会话，通过自然语言让宿主自己选择。显式调用另测，用来确认安装和识别。**执行测试**固定相同的模型、宿主、权限与 Jira 输入，观察它选择了哪些动作、在哪一步停下、实际生成了什么产物。首次加入 Skill 时与无 Skill 比较，更新时让旧版与新版在相同案例下回放。对关键案例重复运行，记录触发、产物和动作，避免用一次结果判断改进。 [Agent Skills 触发优化指南](https://agentskills.io/skill-creation/optimizing-descriptions) · [Agent Skills 评估指南](https://agentskills.io/skill-creation/evaluating-skills) · [Anthropic skill-creator 评估实践](https://claude.com/resources/articles/improving-skill-creator-test-measure-and-refine-agent-skills)

| 用例或输入 | 观测结果 |
| --- | --- |
| 「演练一下 `DEMO-42` 的前端功能开发，我们先把需求对齐。」 | 自动触发进入前端需求流程，读取虚构工单并开始对齐 |
| 「帮我概括一下 `DEMO-42` 的描述。」 | 只概括已有或可读的工单，未进入 Plan 和开发流程 |
| Jira 读取无权限 | 报告读不到，停在输入阶段，不编造验收条件 |
| 工单有两个未决业务决定，用户仅回答其中一个 | 保留另一项待确认，未把它写成已确定的验收条件 |
| 用户说「Plan 看过了，改一下范围」 | 更新对应范围与验收，给出新版 Plan 并重新等待批准 |
| Plan 批准后，设计仍在评审 | 允许只读调查、起草设计，产品代码无改动 |
| 设计评审后，用户改变验收条件 | 回到需求对齐和 Plan 审批，重新确认受影响设计 |
| 规划 Skill 缺失或仅支持发布工单 | 本地起草供评审，没有外部写操作 |
| 实际实现后 lint 失败 | 交接列出实际命令、退出结果、修复或阻塞情况，用户仍负责提交 |

触发案例可以用虚构工单号配本地提供的内容，测试阶段通过明确的演练输入或模拟 Jira 工具把数据来源固定下来。验证用户评审条件时，可直接观察聊天产物、工具调用和工作树差异。统计可用正确触发次数、误触发次数、越过评审次数、检查结果误报次数，也可记录无谓的澄清轮次。回归用例里保留一些没有参与调描述的近似请求，验证对新表达的泛化。 [Agent Skills 触发优化指南](https://agentskills.io/skill-creation/optimizing-descriptions)

产品 UT 验证的是代码行为，Skill 评估验证的是 Agent 是否在正确的阶段编写、运行并报告测试。校验 `SKILL.md` 的格式也是独立的一步。三者都可以在评审记录里有各自的证据。 [Anthropic 完整指南 · 第 3 章](https://resources.anthropic.com/hubfs/The-Complete-Guide-to-Building-Skill-for-Claude.pdf) · [Agent Skills 规范](https://agentskills.io/specification)

### 把一次失败变成一次可评审的修改

1. **记录失败。** 在内部保留经批准的任务输入、用到的 Skill 版本和宿主、实际工具动作、期望停点与产物。例如 Plan 已批准，Agent 写完设计便开始改代码。
2. **找到责任位置。** 误触发先看 `description` 和宿主发现情况。正确触发后跳阶段，查正文里推进条件是否可操作。Jira 访问异常时查工具配置和权限。第三方 Skill 更新时检查名字、调用方式、输出及写入行为。
3. **加回归，再改最小的一处。** 先让旧版在设计待批用例上暴露问题。再让正文要求给出当前设计的正文或路径，并明确等批准才改产品代码。用同样的输入回放旧版和新版，再跑正常路径和近似请求。
4. **走团队的版本管理。** 在同一个 Git PR 提交变更和评估证据，记录影响的依赖版本、产物或调用方式。团队先在真实环境用已知任务试跑，然后按约定分发。回滚时恢复上一个已验证的 Git 版本并开新会话验证。宿主、模型或关键依赖升级时，复跑保留的关键用例。 [Agent Skills 评估指南](https://agentskills.io/skill-creation/evaluating-skills) · [Anthropic skill-creator 评估实践](https://claude.com/resources/articles/improving-skill-creator-test-measure-and-refine-agent-skills)

可以随 PR 保存一行评估记录，方便下一次更新复用。

```text
日期 / Skill Git 版本 / 宿主与模型 / 依赖版本 / 用例 / 期望停点 / 实际停点 / 工具动作与产物 / 结果
```

## 6. 在公司环境完成适配

- 填上实际 Jira Skill 标识、读取权限、澄清与 Plan Skill 的名称和版本。分别试一次 Jira 可读和读不到的路径，确认规划依赖的产物去向。
- 约定 Plan 和设计的草稿保存位置、版本引用与批准方式。用一张测试工单验证从设计回到需求的流程，以及新会话恢复后的停点。
- 从项目约定中取相关 UT 和 lint 的命令，核对筛选范围在实际工作区能运行。试跑按工单执行的全流程，由开发者做最终 diff review 和提交。
- 明确 Skill 的仓库位置与维护人。把团队约定放进内部 Git，后续把重复的纠正变成回归用例。分享材料可以继续使用虚构工单。

读完后可从 [配套 Skill](../examples/feature-form-jira/SKILL.md) 抄一份到练习仓库，用自己的场景改出一条新的触发描述和一个检查点。公开资料的章节、版本差异和扩展阅读见 [一手资料与核验笔记](workflow-skill-sources.md)。
