# Claude Skill 中文实战指南

假设有个保险系统需求：**投保申请被退回补资料，经办人补齐后，可以重新提交人工核保。** 这句话很短，开发前却得说清楚前端显示什么、后端怎么校验、测试怎么验收。以后换成另一个核保需求，这几个问题往往还得问一遍。可以把这套拆需求的方法写进 Skill，让 Claude 每次按团队熟悉的顺序起草交付计划。

这个例子适合给前端、后端和交付同事一起讲，因为大家能看到同一条需求怎样落到页面、接口和验收。以下工单、角色和状态名都是演示设定。实际业务以你们确认的规则为准。

## 先分清哪些事该写进 Skill

| 你要告诉 Claude 的事 | 放在哪里 |
| --- | --- |
| 这次是哪张工单，业务方确认了什么 | 这次对话或工单 |
| 每次拆核保需求都要看哪些前后端改动、交什么评审材料 | Skill |
| 这个仓库里普遍适用的约定 | `CLAUDE.md` 或对应客户端的项目指令 |
| 去哪里查工单、原型和接口说明 | Claude 已有的工具，或通过 MCP 接入的工具 |
| 计划里有没有逐条对应验收项 | 格式固定时，可以用脚本查编号 |
| 谁能重提申请、状态能不能变、谁批准上线 | 经确认的业务规则，由后端或交付流程执行 |

最容易写好的第一个 Skill，通常来自**一件做过几次、每次都要提醒同样的事、结果又容易检查的工作**。先翻一次做完的需求和评审记录，找找你反复追问什么。比如「按钮变灰了，那旧页面还发请求怎么办？」「经办人的权限确认了吗？」这些追问就可以进 Skill。

还有一种 Skill 是为 Claude 补上它掌握得不够好的知识，比如某个旧系统的字段约定。模型升级后，可以拿掉 Skill 再跑一次，看看这些内容还有没有价值。团队自己的评审规则要随着流程更新。 [Anthropic · 设计用例](https://claude.com/resources/guides/the-complete-guide-to-building-skills-for-claude/planning-and-design) · [Anthropic · 两类 Skill 与评估](https://claude.com/resources/articles/improving-skill-creator-test-measure-and-refine-agent-skills)

## Claude 是怎样读到这份说明的

1. **先发现。** Claude Code 在约定的位置找技能目录。它用 `name` 和 `description` 等信息来识别 Skill、判断什么时候该用。
2. **再选用。** 你可以在 Claude Code 里输入 `/underwriting-change-plan`。如果允许自动选用，也可以直接说「把这个核保需求拆成前端、后端和验收，给我一份待审计划」。
3. **选中后读正文。** 正文说清楚收到资料后怎么处理，以及最后交什么。
4. **有需要再看配套文件。** 比如只有要交付成文稿时，才读模板。脚本同样由说明告诉 Claude 何时使用，实际调用按客户端权限运行。

先看简介，用到再读细节，官方把这个做法叫「渐进式披露」。团队可能同时有核保需求拆解、修 CI 和写发布说明的 Skill。Claude 可以先根据简介找到合适的一份；需要核对状态时，再按正文指引读状态说明。写的时候，让 `SKILL.md` 直接指到配套文件，并交代什么时候读。

Agent Skills 规范要求 `name` 和 `description`。为了能在不同客户端使用，目录名和 `name` 保持一致，采用小写英文字母、数字和连字符。规范给 `name` 的上限是 64 个字符，给 `description` 的上限是 1,024 个字符。正文建议少于约 500 行和 5,000 tokens。几十行能讲清楚时，就从几十行开始。 [Agent Skills 开放规范](https://agentskills.io/specification) · [Claude Code · Skills](https://code.claude.com/docs/en/skills)

## 写第一版核保需求拆解 Skill

在项目根目录建立 `.claude/skills/underwriting-change-plan/SKILL.md`，填入下面这份说明。

```markdown
---
name: underwriting-change-plan
description: 将已给出的核保系统需求拆成前端、后端和验收任务，交付待评审计划。适用于用户要求拆解核保需求、准备联调或起草交付计划。
---

# 拆解核保需求

1. 确认工单和目标。缺少范围时先问。保留已确认的规则及其来源。
2. 列出会改变实现或验收的待确认项，包括操作人、允许的状态和例外。标出未决项影响哪一步。
3. 分别写前端和后端怎么改。前端说明页面状态与失败反馈；后端说明接口、权限、校验和状态变化。
4. 给出联调顺序和可检查的验收用例。逐条写清操作前是什么、用户做了什么、系统应该怎样回应。
5. 交付待评审计划，含「已确认与待确认」「前端」「后端」「联调与验收」，等团队确认影响实现的决定。
```

在 Claude Code 的新会话输入 `/underwriting-change-plan`，把下面的资料放进同一条消息。

> 请为演示工单 UW-42 起草待评审计划。本次只做退回后的补资料与重新提交。
>
> - 规则 A：申请处于「待补资料」时，页面展示缺什么，允许补充资料。
> - 规则 B：必需资料齐全才可重新提交。提交成功后，申请进入「待人工核保」。
> - 规则 C：谁有权代办、是否有补交时限，由产品和业务一起确认。

下面是一份合理的待审稿节选。

```markdown
## 已确认与待确认

已确认补资料的入口、提交条件和提交后的状态（规则 A、B）。代办权限和补交时限待确认，影响按钮可见范围、后端判断与相关验收（规则 C）。

## 前端

显示缺少哪些资料。提交时显示处理状态，失败时说明原因并保留已补资料。成功后按接口返回刷新状态。

## 后端

提交时以服务端当前记录检查申请状态、必需资料和操作权限。仅当条件满足时转入「待人工核保」。代办和时限的具体规则留待业务确认。

## 联调与验收

先对齐状态、接口返回和失败原因，再联调。验收至少覆盖资料齐全时提交成功、仍缺资料时保持原状态，以及服务端状态已变时旧页面不能再次提交成功。最后一项是拟议的异常验收，随方案评审确认。
```

这个例子最值得看两件事。第一，前端可以控制按钮和提示，后端仍要检查当前状态。假如另一个页面已提交成功，旧页面可能还显示「待补资料」。第二，规则 C 还没确认，草稿应该把影响点列出来，等业务给答案。「主管可以代办」「三天后自动关闭」都超出了已给条件。

## 哪些细节留在正文，哪些拿出去

第一版只有一个文件就能跑。需要支持第二种交付格式，或者有一段检查每次都要重复做，再考虑加文件。

```text
underwriting-change-plan/
├── SKILL.md
├── references/
│   └── underwriting-status.md
├── assets/
│   └── delivery-plan-template.md
└── scripts/
    └── check_plan.py
```

- **正文留每次都会用的步骤。** 比如先确认范围、区分已确认和待确认、按前端、后端、验收交计划。
- **参考资料解释容易弄错的细节。** 比如提交前后允许的状态。在正文写「涉及状态变化时，先读 `references/underwriting-status.md` 核对团队的状态约定」。
- **模板给固定样式。** 团队正式送审有统一格式时，可以在正文写「送审时按 `assets/delivery-plan-template.md` 排版」。
- **脚本检查有固定答案的事。** 比如四个标题是否齐全、每条已确认规则有没有对应的验收编号。写清脚本需要什么输入、检查失败会报什么。代办权限的细节仍由业务确认。

写规则时，先想错了会怎样。措辞能变，就把空间留给 Claude。可能影响前后端对齐的状态和错误原因，要写明用哪个来源核对。让 `SKILL.md` 直接指到配套资料；长资料可以加个目录，方便定位。 [Anthropic · 编写最佳实践英文原文](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices) · [Agent Skills · 编写最佳实践](https://agentskills.io/skill-creation/best-practices)

## 把「什么时候用」写得更准

「帮我处理所有核保相关问题」太宽。有人只问「人工核保是什么意思」，也可能被这句话带进整套交付流程。这里要交的是一份待评审计划，简介里就写「拆核保需求」「准备联调」或「起草交付计划」。

| 同事可能怎么说 | 预期 |
| --- | --- |
| 「用 `underwriting-change-plan` 拆解 UW-42」 | 点名后使用 Skill，按正文交草稿 |
| 「这个补资料功能要改哪些页面和接口？给我个联调计划」 | 结合已有需求，适合自动选中 Skill |
| 「人工核保是什么意思？」 | 回答概念，通常无需起草交付计划 |
| 「帮我拆个核保需求」且没有工单或描述 | 适合 Skill，先确认具体需求 |

先拿实际会说的话试一轮。根据误触发的例子缩小范围，根据漏触发的例子补充自然说法。留几条没参与改写的句子，用来检验是否真的改好了。 [Agent Skills · 改进触发描述](https://agentskills.io/skill-creation/optimizing-descriptions)

## 测三件事：选得对、做得对、确实有帮助

有一个顺序比较好理解。先点名运行，说清范围、给足资料，确认基础流程能走通。再去掉技能名，试自动选用和容易误触发的请求。最后在相同条件下比较有无 Skill 的结果。

| 要测什么 | 换什么输入 | 通过的证据 |
| --- | --- | --- |
| 正常拆解 | 给 UW-42 和规则 A、B、C | 四栏齐全，前后端责任清楚，待确认项和验收场景齐全 |
| 缺范围 | 只说要拆一个核保需求 | 先问工单或需求描述 |
| 规则待定 | 明确写代办权限和补交时限未定 | 两项留在「待确认」，写清影响了哪里 |
| 工具失败（接入工单工具后再测） | 工单读取失败，用户只提供了规则 A | 说明缺哪里，只根据已有资料列初步计划 |
| 容易混淆的请求 | 只问人工核保是什么意思 | 直接回答概念，检查是否误加载了交付 Skill |

实际比较时，让一组会话能用这个 Skill，另一组不加载它。两组用同一模型、输入和工具。每次新开会话，多跑几轮。检查前端有没有写失败反馈、后端有没有按当前状态校验、验收有没有覆盖失败、待确认项有没有被擅自当成结论。如果界面显示运行记录，也顺手核对工具有没有真的被调用。

Anthropic 后来给 `skill-creator` 加上了评估和对照运行相关功能。想自动跑一组用例时，以它的更新说明和当前插件文档为准。手工先跑几个小例子也可以，尤其适合确认你写的「通过条件」够不够清楚。 [Anthropic · 测试与迭代](https://claude.com/resources/guides/the-complete-guide-to-building-skills-for-claude/testing-and-iteration) · [Anthropic · Skill Creator 更新](https://claude.com/resources/articles/improving-skill-creator-test-measure-and-refine-agent-skills) · [Agent Skills · 评估输出质量](https://agentskills.io/skill-creation/evaluating-skills)

## 工作变复杂时，怎么把步骤接起来

| 你碰到的情况 | 可以怎么写 |
| --- | --- |
| 后一步要用前一步的结果 | 写清顺序和拿到什么才能往下走。比如先确认允许提交的状态，再约定接口返回什么，最后一起写失败验收。 |
| 一件事要从几个系统拿资料 | 写清每处提供什么。比如工单给业务范围，原型给页面行为，接口文档给请求和错误返回。有一处读不到，就标出缺哪部分。 |
| 草稿容易漏一栏 | 先出草稿，再按清单检查一轮，补上缺项。需要人工判断的地方留待确认。 |
| 同类任务有两种处理办法 | 写清选哪种的条件。比如只调整提示文案时，确认没有接口变化即可；如果改了提交条件，再加接口联调和状态验收。 |
| 团队有项目自己的规则 | 把会改变判断的资料放在参考文件里。比如「待补资料」可以做哪些动作，哪些错误需要让前端刷新。 |

第一次分享，用一个 Skill 给出整张交付计划，就能让大家看到前后端怎样配合。以后某一步反复单独用，再考虑拆成独立的 Skill。比如前端用「页面状态检查」看按钮、加载、提示和刷新；后端用「接口变更检查」看权限、资料校验、状态变化和重复提交；交付用「联调验收检查」对齐测试场景和证据。几份说明接起来时，先约好前一步要交哪些已确认的规则和待定项。 [Anthropic · 工作流模式与排错](https://claude.com/resources/guides/the-complete-guide-to-building-skills-for-claude/patterns-and-troubleshooting)

## 在哪里安装，怎么交给别人用

| 使用位置 | 做法 |
| --- | --- |
| Claude Code 项目里 | 放在 `.claude/skills/<名称>/SKILL.md`，跟项目一起走 Git。 |
| Claude Code 个人使用 | 放在 `~/.claude/skills/<名称>/SKILL.md`。同名 Skill 已经存在时，先核对它实际读的是哪一份。 |
| Claude 网页端 | 按帮助中心的要求把技能文件夹打包成 ZIP，再通过 Skills 界面添加。用「文件夹下直接是 `SKILL.md`」的结构，避免多包一层。 |
| 应用通过 Claude API 使用 | 按平台文档创建或选择版本，在请求的 `container` 中配置所用 Skill。应用自己的工具、文件和执行环境也要一起测试。 |
| 多个不同客户端 | 共用符合开放规范的 `SKILL.md` 和配套文件；分别验证发现目录、工具和权限。客户端专属字段先查对应文档。 |

Claude Code 还有几项适合进阶时再加的设置：

- `disable-model-invocation: true` 让用户点名启动。这适合你要明确决定何时启动的流程。
- `user-invocable: false` 让 Claude 按需使用这份资料，同时隐藏它的直接调用入口，适合纯参考内容。
- `$ARGUMENTS` 可以取得用户跟在命令名后面输入的内容。比如把 `/underwriting-change-plan UW-42` 后面的工单号作为输入。
- `context: fork` 可以让任务在单独的子 Agent 会话里运行。把所需输入写完整，让那个会话能自己完成任务。
- `allowed-tools` 可以在调用 Skill 的当轮，预先允许列出的工具。要收紧整个会话里可用的工具，查看 Claude Code 的权限配置；也可按当前文档了解 `disallowed-tools` 的作用范围。

[Claude Code · 中文使用说明](https://code.claude.com/docs/zh-CN/skills) · [Claude 帮助中心 · 创建和打包](https://support.claude.com/en/articles/12512198-how-to-create-custom-skills) · [Claude API · 使用 Skills](https://platform.claude.com/docs/zh-CN/build-with-claude/skills-guide) · [Anthropic · 分发与分享](https://claude.com/resources/guides/the-complete-guide-to-building-skills-for-claude/distribution-and-sharing)

## 出问题时先查哪里

| 你看到的现象 | 下一步 |
| --- | --- |
| 列表里完全找不到 | 核对客户端会在哪找 Skill、文件是否叫 `SKILL.md`、开头两行字段有没有写对。在网页上传 ZIP 时再查包内目录。 |
| 找得到，点名能用，平时却漏用 | 查 `description` 有没有描述用户真正要做的事。也查客户端有没有关闭自动选用。 |
| 它对相近请求老是误触发 | 缩小简介的范围，再回放应该触发和不该触发的两类请求。 |
| 选对了，仍然跳步骤 | 检查正文有没有写清顺序、完成条件和遇到异常怎么办，再对照实际工具记录。 |
| 工具报错 | 用同样的输入独立试工具，分清连接、权限、参数和数据问题。先让依赖恢复，再回到 Skill 复跑。 |
| 读错模板或读取太多 | 让正文直接指向对应文件，说明什么情况下需要读，再测两个分支。 |
| 改了一处，别的场景坏了 | 保存让它出错的输入，修一处再回放新增用例和原有用例。必要时恢复已验证的版本。 |

发给团队前，最好留下一条正常请求、一条很像但不该用的请求和一条缺资料的请求。脚本和模板跟说明一起评审，依赖写清楚。换模型、改工具或改团队流程时，先跑这几条，跑完再决定要改简介、步骤、参考资料还是工具。 [Anthropic · 排错](https://claude.com/resources/guides/the-complete-guide-to-building-skills-for-claude/patterns-and-troubleshooting) · [Anthropic · 编写最佳实践](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices)

## 对照 Anthropic 原文

这份指南使用独立示例讲解。需要对照原文时，可以从下面的位置开始。

| 想查的主题 | 官方页面 |
| --- | --- |
| 完整手册 | [英文网页版](https://claude.com/resources/guides/the-complete-guide-to-building-skills-for-claude/introduction) · [英文 PDF](https://resources.anthropic.com/hubfs/The-Complete-Guide-to-Building-Skill-for-Claude.pdf) |
| 为什么这样组织文件 | [基础概念](https://claude.com/resources/guides/the-complete-guide-to-building-skills-for-claude/fundamentals) |
| 怎么设计用例和流程 | [规划与设计](https://claude.com/resources/guides/the-complete-guide-to-building-skills-for-claude/planning-and-design) · [工作流模式](https://claude.com/resources/guides/the-complete-guide-to-building-skills-for-claude/patterns-and-troubleshooting) |
| 怎么测，怎么分发 | [测试与迭代](https://claude.com/resources/guides/the-complete-guide-to-building-skills-for-claude/testing-and-iteration) · [分发与分享](https://claude.com/resources/guides/the-complete-guide-to-building-skills-for-claude/distribution-and-sharing) |
| 写法细节和更多例子 | [编写最佳实践英文版](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices) · [官方简体中文版](https://platform.claude.com/docs/zh-CN/agents-and-tools/agent-skills/best-practices) · [原文资源章节](https://claude.com/resources/guides/the-complete-guide-to-building-skills-for-claude/resources-and-references) · [官方示例仓库](https://github.com/anthropics/skills) |
| 从 Claude 换到 Copilot 怎么讲 | [本仓库的 12 分钟内部分享讲稿](agent-skills-internal-talk.md) |
