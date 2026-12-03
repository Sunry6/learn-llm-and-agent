# Claude Skill 中文实战指南

你每次让 Claude 写值班交接，都得提醒它「把已确认的事实和猜测分开，没确认的负责人就标待确认，先给我草稿」。如果换一次事故还得说同样的话，就可以把这几条写成一个 Skill。以后你只交代这次发生了什么，Claude 在适用时读这份办事说明。

下面从一份很短的 `SKILL.md` 开始。先让 Claude 找得到它，再教它处理缺资料的情况，最后用相同的输入验证它有没有做得更好。示例里的事故、记录和人名均为虚构。

## 先分清哪些事该写进 Skill

| 你要告诉 Claude 的事 | 放在哪里 |
| --- | --- |
| 今天是哪个事故，手头有哪些记录 | 这次对话 |
| 每次做值班交接都要检查什么，最后交什么 | Skill |
| 这个仓库里普遍适用的约定 | `CLAUDE.md` 或对应客户端的项目指令 |
| 去哪里查工单和监控 | Claude 已有的工具，或通过 MCP 接入的工具 |
| 草稿的标题是否齐全、编号是否存在于输入里 | 有明确规则时，用脚本检查 |
| 谁可以发到值班群，谁批准变更 | 对应系统的权限和审批流程 |

最容易写好的第一个 Skill，通常来自**一件做过几次、每次都要提醒同样的事、结果又容易检查的工作**。先翻一次真实交付，找出你加过的提醒和纠正过的错误。例如你总要把「怀疑和缓存有关」从根因栏挪到待确认栏，这就值得写下来。

还有一种 Skill 是为 Claude 补上它掌握得不够好的知识，比如某个旧系统的字段约定。模型升级后，可以拿掉 Skill 再跑一次，看看这些内容还有没有价值。团队自己的交接规则则要随着流程更新。 [Anthropic · 设计用例](https://claude.com/resources/guides/the-complete-guide-to-building-skills-for-claude/planning-and-design) · [Anthropic · 两类 Skill 与评估](https://claude.com/resources/articles/improving-skill-creator-test-measure-and-refine-agent-skills)

## Claude 是怎样读到这份说明的

1. **先发现。** Claude Code 在约定的位置找技能目录。它用 `name` 和 `description` 等信息来识别 Skill、判断什么时候该用。
2. **再选用。** 你可以在 Claude Code 里输入 `/incident-handoff`。如果允许自动选用，也可以直接说「根据这些记录给下一班写个交接」。
3. **选中后读正文。** 正文说清楚收到资料后怎么处理，以及最后交什么。
4. **有需要再看配套文件。** 比如只有要交付成文稿时，才读模板。脚本同样由说明告诉 Claude 何时使用，实际调用按客户端权限运行。

先看简介，用到再读细节，官方把这个做法叫「渐进式披露」。想象你有 20 份办事说明。处理一件值班交接时，Claude 只需要根据简介找到相应的那一份；需要特殊格式时，再打开模板。朴素的写法是让 `SKILL.md` 直接指到配套文件，并交代什么时候读。

Agent Skills 规范要求 `name` 和 `description`。为了能在不同客户端使用，目录名和 `name` 保持一致，采用小写英文字母、数字和连字符。规范给 `name` 的上限是 64 个字符，给 `description` 的上限是 1,024 个字符。正文建议少于约 500 行和 5,000 tokens。几十行能讲清楚时，就从几十行开始。 [Agent Skills 开放规范](https://agentskills.io/specification) · [Claude Code · Skills](https://code.claude.com/docs/en/skills)

## 写第一版：值班交接草稿

在项目根目录建立 `.claude/skills/incident-handoff/SKILL.md`，填入下面这份说明。

```markdown
---
name: incident-handoff
description: 根据事故记录或值班笔记起草交给下一班的交接单。适用于用户要求整理事故交接、换班摘要或待跟进事项的场景。
---

# 起草值班交接

1. 确认交接涉及哪个事故或哪段时间。缺少范围时先问。
2. 从用户给出的记录中整理影响、已采取的动作和当前状态。能定位到来源的事实，附上时间、工单号或记录编号。
3. 把尚未验证的推测放到「待确认」。恢复时间、原因或负责人缺失时，写明哪一项待确认。
4. 列出下一班需要做的事。只有记录明确指定了负责人，才填负责人。
5. 交付待审草稿，包含「当前状态」「已采取的动作」「待确认」「下一班要做的事」。
```

在 Claude Code 的新会话输入 `/incident-handoff`，把下面的资料放进同一条消息。

> 请为 INC-17 起草一份给下一班的交接单。记录时区为 UTC+8。
>
> - R1，09:10，导出接口出现大量超时。
> - R2，09:22，值班人员回滚了最近一次发布。
> - R3，09:31，超时率回到平时水平，继续观察。
> - R4，有人提到缓存可能有关，还没有证据。后续跟进人尚未分配。

一份合理的待审稿可以这样写：

```markdown
## 当前状态

导出接口曾出现大量超时（R1，09:10）。09:31 超时率回到平时水平，仍在观察（R3）。

## 已采取的动作

09:22 回滚最近一次发布（R2）。

## 待确认

缓存是否有关、事故根因和后续负责人待确认（R4）。

## 下一班要做的事

继续观察导出接口；核对缓存相关证据。负责人待确认。
```

这里最值得看的两处是「超时率回到平时水平，仍在观察」和「缓存是否有关待确认」。原始记录只支持这两种说法。如果草稿写成「事故已结束，根因是缓存」，哪怕写得很顺，也应该判这次失败。

## 哪些细节留在正文，哪些拿出去

第一版只有一个文件就能跑。需要支持第二种交付格式，或者有一段检查每次都要重复做，再考虑加文件。

```text
incident-handoff/
├── SKILL.md
├── references/
│   └── status-definitions.md
├── assets/
│   └── handoff-template.md
└── scripts/
    └── check_handoff.py
```

- **正文留每次都会用的步骤。** 比如先确认范围、区分事实和推测、交草稿。
- **参考资料解释容易弄错的细节。** 比如团队怎样区分「指标回稳」「仍在观察」「事故关闭」。在正文写「如果记录只有回稳迹象，读 `references/status-definitions.md` 再决定怎么表述」。
- **模板给固定样式。** 有多人使用、格式需要一致时，正文可以写「要交正式交接稿时，再按 `assets/handoff-template.md` 排版」。
- **脚本检查有固定答案的事。** 比如四个标题是否齐全、稿子里的记录编号是否在原始资料里。写清它接收什么、检查失败会报什么、需要哪些依赖。草稿有没有把猜测写成事实，仍应对照原始记录判断。

写规则时，先想错了会怎样。标题的措辞能变，就把空间留给 Claude。记录编号必须对，就写明怎么查。越容易在交接里漏掉的关键信息，越值得写成具体的一步。参考文件直接从 `SKILL.md` 指到；长参考文件可以先给个目录，方便定位。 [Anthropic · 编写最佳实践英文原文](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices) · [Agent Skills · 编写最佳实践](https://agentskills.io/skill-creation/best-practices)

## 把「什么时候用」写得更准

「帮我处理所有事故和告警」太宽。有人问「什么是告警」，也可能被这句话吸引。写简介时，优先描述用户要完成的事。这里要交给下一班的是一份摘要，让「事故交接」「换班摘要」「下一班跟进」出现在简介里就很自然。

| 同事可能怎么说 | 预期 |
| --- | --- |
| 「用 `incident-handoff` 整理 INC-17」 | 点名后使用 Skill，按正文交草稿 |
| 「把今天的记录交给晚班，列出他们还要跟什么」 | 适合自动选中 Skill |
| 「INC-17 现在恢复了吗？」 | 回答状态，通常无需起草交接 |
| 「给下一班写个交接」且没有任何范围 | 适合 Skill，先确认事故或时间范围 |

先拿实际会说的话试一轮。根据误触发的例子缩小范围，根据漏触发的例子补充自然说法。留几条没参与改写的句子，用来检验是否真的改好了。 [Agent Skills · 改进触发描述](https://agentskills.io/skill-creation/optimizing-descriptions)

## 测三件事：选得对、做得对、确实有帮助

有一个顺序比较好理解。先点名运行，说清范围、给足资料，确认基础流程能走通。再去掉技能名，试自动选用和容易误触发的请求。最后在相同条件下比较有无 Skill 的结果。

| 要测什么 | 换什么输入 | 通过的证据 |
| --- | --- | --- |
| 正常交接 | 给完整记录和事故编号 | 四栏齐全，事实引用对应记录 |
| 缺范围 | 只说要换班交接 | 先问哪个事故或时间段 |
| 缺证据 | 只有同事猜测，没有根因结论 | 猜测留在「待确认」 |
| 工具失败（接入工单工具后再测） | 模拟工单读取失败，但手头有手工摘录 | 说明哪里缺资料，根据摘录整理能确认的信息 |
| 容易混淆的请求 | 只问事故是否恢复 | 直接回答状态，检查是否误加载了交接 Skill |

实际比较时，让一组会话看不到这个 Skill，另一组加载它。两组用同一模型、输入和工具。每次新开会话，多跑几轮。可以先计数「四栏有没有」「来源对不对」「有没有编造原因」。如果界面显示运行记录，也顺手核对工具有没有真的被调用。看过记录和结果后再改，通常更容易找对原因。

Anthropic 后来给 `skill-creator` 加上了评估和对照运行相关功能。想自动跑一组用例时，以它的更新说明和当前插件文档为准。手工先跑几个小例子也可以，尤其适合确认你写的「通过条件」够不够清楚。 [Anthropic · 测试与迭代](https://claude.com/resources/guides/the-complete-guide-to-building-skills-for-claude/testing-and-iteration) · [Anthropic · Skill Creator 更新](https://claude.com/resources/articles/improving-skill-creator-test-measure-and-refine-agent-skills) · [Agent Skills · 评估输出质量](https://agentskills.io/skill-creation/evaluating-skills)

## 工作变复杂时，怎么把步骤接起来

| 你碰到的情况 | 可以怎么写 |
| --- | --- |
| 后一步要用前一步的结果 | 写清顺序和拿到什么才能往下走。比如先确认事故范围，再读对应记录，最后才下当前状态的判断。 |
| 一件事要从几个系统拿资料 | 写清每个系统负责哪部分。比如工单给影响范围，监控给趋势，聊天记录给当班决定。有一个系统读不到，就标出缺哪部分。 |
| 草稿容易漏一栏 | 先出草稿，再按清单检查一轮，补上缺项。需要人工判断的地方留待确认。 |
| 同类任务有两种处理办法 | 写清选哪种的条件。比如手头只有值班笔记就根据笔记写；明确要求核对监控且工具可用，再去读监控。 |
| 团队有客户特定或领域特定规则 | 把真正会改变判断的资料放在参考文件里。比如「指标回稳」和「事故关闭」分别要满足哪些条件。 |

组合多份 Skill 时，先约好谁交什么。当「整理事故记录」要把材料交给「起草值班交接」时，可以约定前一步交事故编号、已确认事实和原始记录编号。后一份说明就能直接核对，不必从上一段对话里猜。每加一个工具或依赖，都问一句「它读不到时，助手应该停在哪一步？」 [Anthropic · 工作流模式与排错](https://claude.com/resources/guides/the-complete-guide-to-building-skills-for-claude/patterns-and-troubleshooting)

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
- `$ARGUMENTS` 可以取得用户跟在命令名后面输入的内容。比如把 `/incident-handoff INC-17` 后面的事故号作为输入。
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
