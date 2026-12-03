# Agent Skills 内部分享讲稿

**12 分钟 · GitHub Copilot CLI 或桌面版 · 面向工程团队**

用「根据两条 PR 起草发布说明」贯穿全场。听完后，同事应该能解释 Copilot 怎么选用 Skill、看懂一个 `SKILL.md`，并知道怎么验证自己写的 Skill。

## 会前准备

把下文的示例存为演示仓库中的 `.github/skills/draft-release-notes/SKILL.md`，选团队常用的 GPT 模型。准备两个新会话，各试跑一条演示输入，保存结果备用。CLI 里可以用 `/skills get draft-release-notes` 核对发现路径，桌面版可从侧栏 **Customize → Skills** 查看。演示使用虚构的 PR 内容，直接贴进会话即可。 [GitHub Copilot CLI 中文文档](https://docs.github.com/zh/copilot/how-tos/copilot-cli/customize-copilot/add-skills) · [GitHub Copilot 桌面版文档](https://docs.github.com/en/copilot/how-tos/github-copilot-app/customize-github-copilot-app)

## 0:00–1:00｜为什么需要 Skill

> 大家有没有这种经历？每次让 Copilot 写发布说明，都得重新交代：「只看这个版本的改动，每条注明 PR，有不兼容的变化要单列，缺证据就标出来。」
>
> 版本号每次都变，做事的方法经常一样。**Skill 就是给 AI 助手准备的一份可重复使用的办事说明。** 下次你说「帮我写这个版本的发布说明」，Copilot 就可以找到这份说明，照着做。
>
> 我们用这个例子看 Copilot 怎么找到 Skill，Skill 里该写什么，怎么判断它做对了，以及哪些日常工作适合沉淀成 Skill。

## 1:00–3:00｜Copilot 怎么选用 Skill

**屏幕提示**　发现 → 选用 → 执行

> 一个最小的 Skill 是一个文件夹，里面有个 `SKILL.md`。文件开头有 `name` 和 `description`。前者是名称，后者说明它有什么用、什么时候该选。下面的正文告诉助手选中以后怎么做。
>
> 假设我装了三个 Skill，分别用来写发布说明、排查 CI、审查接口变更。当我说「整理一下下一版有哪些变化需要告诉用户」，Copilot 可以先看简介，选中发布说明 Skill，再读正文。如果我直接点名，也可以明确指定用哪一个。
>
> 正文还可以指向模板、参考资料和脚本。比如发现不兼容变更时，再去读迁移说明模板。**先看简介，用到再读细节**，这就是官方说的「渐进式披露」。
>
> Skill 出现在列表里，说明 Copilot 发现了它。接下来还要分别看两个结果。请求来了，它选得对吗？选中了，它做得对吗？

[Agent Skills 官方 Quickstart](https://agentskills.io/skill-creation/quickstart) · [开放规范](https://agentskills.io/specification)

## 3:00–5:00｜从重复交代的步骤写出 Skill

**屏幕展示**　最小版 `draft-release-notes/SKILL.md`

```markdown
---
name: draft-release-notes
description: 为指定版本起草面向用户的发布说明。适用于用户要求写发布说明或整理待审 changelog。
---

1. 确认版本范围。缺少范围时先问。
2. 提取用户能感知的变化，每条注明 PR 编号或提交 SHA。
3. 单列不兼容变更。缺少迁移资料时，标记「待确认」。
4. 交付待审 Markdown 草稿。
```

> 写 Skill 可以从一次真实任务开始。记下哪些地方你得亲自纠正，尤其是会改变结果的地方。比如「认真检查」很难验收，「每条变化注明 PR 编号」一眼就能查。再想一次走不通的情况。像这里，缺版本范围就先问，缺迁移资料就标待确认。
>
> 这次发哪个版本，在对话里给。每次发布说明都怎么写，放进 Skill。需要从 GitHub 读取 PR，就用已有工具，团队也可以通过 MCP 接入。需要按固定规则检查编号，就用脚本。真正发布时，审批由发布系统负责。
>
> 把这些动作串起来，就成了工作流 Skill。写的时候，一条条讲清什么请求会用它、开始需要什么、碰到意外怎么办、最后交什么。

如果同事问 `AGENTS.md` 放什么，就拿仓库通用约定举例。通用约定放 `AGENTS.md`，某一种任务才用的具体做法放 Skill。

[Anthropic · 设计用例](https://claude.com/resources/guides/the-complete-guide-to-building-skills-for-claude/planning-and-design) · [工作流模式](https://claude.com/resources/guides/the-complete-guide-to-building-skills-for-claude/patterns-and-troubleshooting) · [GitHub · 比较 Copilot 自定义功能](https://docs.github.com/zh/copilot/concepts/customizations/comparing-customizations)

## 5:00–7:00｜演示两个都提到版本的请求

**输入一（应触发）**

> 帮我整理 `v1.8.0` 有哪些变化要告诉用户，给我一份待审稿。
>
> - PR #42 新增 CSV 导出。
> - PR #43 移除旧的 `legacy_export` 配置。现有记录未注明迁移方法。

指给同事看草稿里的两处。CSV 导出带着 `#42`。旧配置移除单列，注明 `#43`，并写「迁移方式待确认」。如果界面显示 Skill 的加载记录，一起展示。

**输入二（应直接解释）**

> `v1.8.0` 这就是个版本号吧？帮我解释一下 `1.8.0` 一般代表什么。

在新会话里发第二条，先让大家猜结果。预期是直接解释版本号，发布说明 Skill 无需加载。两条请求都有版本号，判断该用哪个 Skill 要看用户想完成什么。

如果现场加载失败，展示预先保存的结果。也可以直接用这两条预期输出说明评分依据。

- 输入一的预期草稿包含「新增 CSV 导出（#42）」和「不兼容变更：移除 `legacy_export`（#43），迁移方式待确认」。
- 输入二的预期回答是「如果项目采用语义化版本，`1.8.0` 通常表示主版本 1、次版本 8、修订版本 0」。

## 7:00–10:00｜怎么验证效果和定位问题

> 刚才演示了一次。想知道它稳不稳，还得让不同说法和不同情况都跑一遍。OpenAI 的方法很像写测试。先定义什么算通过，再跑，再看记录和交付结果。
>
> 我会测三类输入。第一，点名用它，看步骤能不能正常执行。第二，像平时那样说，看它能不能自己选对。第三，给一个很像但不该用的请求，看它会不会误触发。再加一个资料缺失的例子，看它遇到不确定的事会怎么办。
>
> 列表里找不到，就查目录和文件名。点名能跑，平时却老是选错，就查 `description`。Skill 明明选对了，还编了迁移步骤，就看正文怎么写、实际读了哪些资料、草稿里有什么。
>
> 真要衡量效果，用同一批输入、同一个 GPT 模型，在新会话里把有 Skill 和无 Skill 的版本分别跑几次。看每条变化有没有出处，有没有漏掉不兼容变更，缺少迁移资料时有没有如实标明。以后改 Skill，就回放这些例子。**草稿读起来顺不顺，和每条内容能不能查证，可以分别判断。**

[OpenAI · 如何系统地评估 Agent Skills](https://developers.openai.com/blog/eval-skills) · [Agent Skills · 如何改进触发描述](https://agentskills.io/skill-creation/optimizing-descriptions)

## 10:00–12:00｜哪些日常工作适合做成 Skill

> 想一件你经常交给 Copilot 的事。排查 CI 失败、整理事故复盘、评审接口变更都可以。然后问自己三个问题。
>
> **第一，换一份输入，做法还能复用吗？** 今天改的是这个接口，下次改的是另一个接口，两次都得查调用方和兼容性。
>
> **第二，有没有团队自己才知道的做法？** 比如评审接口变更时，我们要检查旧客户端还能不能用。你发现自己反复补充的那句话，就是值得写进 Skill 的内容。
>
> **第三，做对了能看出来吗？** 比如评审结果列出了受影响的调用方、兼容性结论和还需要人工确认的项。把这些写清楚，就有了第一批评估用例。

**最后一道口头题**

> 这个 Skill 在列表里，点名能用。但同事一问「这个版本号什么意思」，它就开始写发布说明。你会先查哪里？你会用哪两句话复测？

等同事答完，再回到示例文件。先检查 `description`，把用途收窄到「起草发布说明或待审 changelog」。再分别试「给 `v1.8.0` 写一份发布说明」和「`1.8.0` 是什么意思」，对照两次的加载记录与结果。

**结束语**　简介写清什么时候用，正文写清怎么做，评估告诉我们它有没有帮上忙。

[Agent Skills · 从真实工作提炼 Skill](https://agentskills.io/skill-creation/best-practices)

## 现场时间调整

- **10 分钟版**　用预先保存的结果演示，保留两条输入与结尾的口头题。
- **15 分钟版**　再试一条「给下一版写发布说明」但不给版本范围，让听众先判断助手应该怎么处理，再看它是否先确认范围。
