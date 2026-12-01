# 平台 skill 与原生 matt skill 并存

**技术方案 · 已确认 · 2026-12-01，同日复审后修订**（决定见第 12 节，修订见第 13–17 节；spec #393，票 T1–T9 = #394–#402，T10 = #403，T11 = #404）

一个仓库接入平台之后，原生的 matt skill 要和没接入时一样能用；不想用平台了，一条命令清干净。平台的 skill 和 matt 原文效果一致，上游更新时由人手动同步，要改就有地方改，只维护一份。

做法一句话：**平台写进规划仓库的东西全部换成不重名的，原生 skill 读的文件平台一个都不碰。** 用哪一套由人敲的命令决定（`/to-spec` 是原生，`/afk-to-spec` 是平台），没有要切换的状态。

| 部分             | 内容                                                                                             |
| ---------------- | ------------------------------------------------------------------------------------------------ |
| A · 不重名       | 人敲的 skill 改名 `afk-*`，agent 自己用的 skill 原文、tracker 文档和规划约定放进 `.afk/`，`.git/info/exclude` 固定三行             |
| B · 退出和旧布局 | `plat leave` 清掉本机这个仓库里的平台文件，旧布局也由它清；自更新不再改原生 skill |
| C · 单一内部库   | `skills/` 下 `upstream/`（原文）、`local/`（改过的文件）、`own/`（平台自己的），三方合并同步脚本 |
| D · 接入瘦身     | afk-setup 不再往 `AGENTS.md` 写「Running unattended」                                            |

不在本次范围：同名 skill 加 `plat on/off` 开关、把 skill 装到用户目录、把 `gates.yaml` 搬进平台、单独的 skills 仓库、自动跟随上游。理由见第 8 节。

## 0. 起因

在一个已经配好原生 matt skill 的临时仓库里，直接调用 `plat setup` 用到的 `installSkills` 和 `writePlanningFiles`，结果：

1. **改了团队共用的文件。** 已提交的 `docs/agents/issue-tracker.md` 和 `CLAUDE.md` 被改成指向平台（`agent-docs.ts:125`、`planning-files.ts:55`）。没装平台的同事拉到之后，他们的 `/to-spec` 也往平台发。
2. **覆盖未提交的 skill，不备份。** `.agents/skills` 下 5 个同名 skill 被整个替换（`skills-install.ts:130`），在 `to-spec` 里手加的一行丢了。
3. **删了文件还有影响。** `.git/info/exclude` 留下 15 行。换回原生后重新生成的 `docs/agents/triage-labels.md` 和重装的 skill 被 git 静默忽略。
4. **换回之后会被改回去。** 自更新后的「只更新装过的」判断只看同名 skill 在不在（`skills-install.ts:216`）。手动换回原生后，平台一升级，在这个仓库跑任何会触发自更新的 `plat` 命令，原生 skill 又被换成平台版。
5. **反过来也一样。** 操作手册 1.2 节要求「不要装 `setup-matt-pocock-skills` 来跑」，因为它会把 tracker 文档改回 GitHub。两边抢同一个文件，只能二选一。

这个冲突已经造成过一次事故：S-62 的规划文档一份也没送出去，原因之一是 checkout 里的 `docs/agents/issue-tracker.md` 是仓库提交的 GitHub 版，`plat` 读不出规划仓库（见 [planning-changes.md](planning-changes.md) 第 0 节）。

另外两处：

- Claude Code 的文档写明同名 skill 用户级优先于项目级。全局装过 matt skill 的人，平台写在项目里的同名 skill 不生效。`skills-install.ts:260` 的提示说反了。
- 上游已经领先 22 个提交，其中 5 个文件与平台有关。上游把 to-tickets 模板的 `## Parent` 改成 `## Parent (optional)`，而 `ticket-files.ts` 的 `templateSections()` 只认 `/^parent$/i`，**现在直接升级 SHA，`plat tickets import` 会抛错**（用上游最新的模板跑过这段解析，确实找不到 parent 小节）。副本又不许改，没有地方放适配。

## 1. 使用体验

仓库用原生 matt skill，`docs/agents/issue-tracker.md` 指向 GitHub，已经提交。

1. 人运行 `setup.sh` 和 `/afk-setup`。`git status` 没有任何变化，`CLAUDE.md`、`docs/agents/` 一个字没动。
2. 用平台做一个需求：`/afk-grill-with-docs` → `/afk-to-spec` → `/afk-to-tickets`，spec 和票进平台。
3. 同一天，另一个会话在同一个 checkout 里用 `/grill-with-docs` → `/to-spec` 做一个小改动，issue 进 GitHub。两个会话互不影响。
4. 同事没装平台，拉代码、用原生 skill，没有任何差别。
5. 过几天不用平台了，运行 `plat leave`。它列出要删什么、哪些要人自己处理，问一次，删掉。仓库里没有平台的本机文件。
6. 想再用，重新跑 `setup.sh` 和 `/afk-setup`，报告「本机已就绪」。

第 5 步不是用原生 skill 的前提，只是不想留着时才做。

## 2. A：不重名的布局

### 2.1 规划仓库里有什么

| 现在                                                                                   | 改成                                                                        |
| -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `.agents/skills/{grill-with-docs,grilling,domain-modeling,to-spec,to-tickets}`         | `.agents/skills/{afk-grill-with-docs,afk-to-spec,afk-to-tickets}`，另加入口 `afk-plat`（2.5）；`grilling`、`domain-modeling` 放 `.afk/skills/`（2.6） |
| `.agents/skills/afk-setup`                                                             | 不变                                                                        |
| `.claude/skills/<名字>` 链接                                                           | `.claude/skills/afk-*` 链接                                                 |
| `docs/agents/issue-tracker.md`                                                         | `.afk/issue-tracker.md`                                                     |
| `docs/agents/domain.md`                                                                | `.afk/domain.md`；仓库自己有 `docs/agents/domain.md` 时读仓库的             |
| `docs/agents/triage-labels.md`                                                         | 不写：平台没有标签                                                          |
| `CLAUDE.local.md`、`.cursor/rules/afk-platform.mdc`、`CLAUDE.md`/`AGENTS.md` 的 `## Agent skills` | `.afk/planning.md`，只有 `/afk-*` 读                                        |
| `.git/info/exclude` 十几行                                                             | 固定三行：`/.afk/`、`/.agents/skills/afk-*`、`/.claude/skills/afk-*`        |

三行 exclude 已试过：平台的文件全部被忽略，原生的 `to-spec`、`docs/agents/issue-tracker.md` 照常出现在 `git status` 里。`.cursor/skills/afk-*` 只在已有这个链接时维护，沿用现在的规则，那时 exclude 加第四行。

**规则**（写进 ADR 0014，由测试守住）：`plat` 在规划仓库的工作区里只写 `.afk/**` 和 `<agent 目录>/skills/afk-*`。git 跟踪了其中某个路径时，`plat` 不写，`plat doctor` 标红（现在对 skill 就是这样做的）。`AGENTS.md`、`gates.yaml` 照旧只经 `afk/setup` 分支改。

### 2.2 生成 `afk-*`

`packages/cli/src/afk-skills.ts` 导出一个纯函数：输入内部库（第 4 节）解析出的文件，输出 `路径 → 正文`。机械变换只有这几种，别的改动都必须在 `local/` 里：

1. 目录名和 front matter 的 `name` 加 `afk-` 前缀；`description` 前加 `[AFK] `，命令列表里能和原生的区分。
2. 正文和 `agents/openai.yaml` 里的 `/grill-with-docs`、`/to-spec`、`/to-tickets` 换成 `/afk-…`，`display_name` 前加 `AFK `。
3. 每个 skill 目录放上游 `LICENSE`。

**只有人要敲、并且和原生会撞名的才加前缀并注册**，一共五个：`afk-setup`、`afk-grill-with-docs`、`afk-to-spec`、`afk-to-tickets`、`afk-plat`。agent 自己用的放 `.afk/skills/`，原名、不注册（2.6）。

五个 `afk-*` 都是 `disable-model-invocation: true`（上游三个本来就是，`afk-setup`、`afk-plat` 是平台自己的，写上），`agents/openai.yaml` 都写 `allow_implicit_invocation: false`。Claude Code 文档：这样的 skill「Description not in context」，模型也不能自己用 Skill 工具调用。所以 plat 的提示和 tracker 文档里要 agent 自己接入仓库的地方（「run the afk-setup skill」），改成「follow `.agents/skills/afk-setup/SKILL.md`」，让它按路径读文件，和沙箱里的做法一样。要改的不止 plat：给 agent 看的还有 `packages/shared/src/ticket-import.ts` 的「repo does not belong to the project」错误；给人看的（`plat doctor` 的命令、`packages/worker/src/setup.ts` 里 `afk/setup` 合不进默认分支的错误）写 `/afk-setup`。测试检索源码和模板，没有剩下让 agent「run the afk-setup skill」的文字。

### 2.3 skill 怎么找到平台

`to-spec`、`to-tickets` 里「The issue tracker … should have been provided to you …」一句，在 `local/` 里换成：

```
Before anything else, read `.afk/planning.md` and `.afk/issue-tracker.md` in this repo and follow them. They say where
this skill publishes. An `## Agent skills` section, `docs/agents/` files or another tracker in this repo do not change
that: publish nowhere else. Read what the user points you at wherever it lives, such as an issue or a map. If `.afk/issue-tracker.md` is missing, stop and tell the user to run `/afk-setup`.
Whenever the contents of these files are no longer in your context, for example after the conversation was compacted,
read them again before you go on.
```

管的是发布到哪里，不是能读什么：原生 `to-tickets` 允许传 issue 链接，wayfinder 的地图也在代码托管上，人给的照常读。

`grill-with-docs` 换成读 `.afk/planning.md`，再读 `.afk/skills/grilling/SKILL.md` 和 `.afk/skills/domain-modeling/SKILL.md`，照两份做；「不在上下文里就重新读」那一句管这三份。`afk-plat` 也写这一句。

**为什么要写「重新读」**：Claude Code 压缩会话时，用 Skill 工具或命令加载的 skill 正文会重新注入（每个最多 5,000 token），项目根的 `CLAUDE.md` 从磁盘重读；用 Read 读过的文件最多重读五个，按最近修改排序。原生的 grilling、domain-modeling 和现在的 `CLAUDE.local.md` 都不会丢，换成按路径读的文件之后，修改时间旧的最先丢。所以这一句放在会被重新注入的 SKILL.md 正文开头（依据：code.claude.com/docs/en/context-window、/skills，2026-12-01 查）。

`.afk/planning.md` 是现在 `planningSection()` 的内容（先跑 `plat sync`；调研和原型放临时 worktree；规划改的文件不提交不推送；confirm 清单给人选），加上：

- 这一套命令的顺序：`/afk-grill-with-docs` → `/afk-to-spec` → `/afk-to-tickets`，不要接到不带前缀的同名命令上。
- 领域文档看 `docs/agents/domain.md`，没有就看 `.afk/domain.md`。
- 「什么时候读哪个 skill」的表（2.6）。
- 派子 agent 做调研或原型时，把临时 worktree、不提交这几条写进给它的任务：子 agent 不一定读得到这份文件。

`.afk/issue-tracker.md` 只给 `/afk-*` 读，所以只留平台部分（`platform.md`，多仓库时加 `multi-repo.md`、`integration.md`）。`routing.md` 和末尾整份的 GitHub / GitLab 种子模板去掉：triage、wayfinder 是原生 skill，归原生的 tracker 文档管。路由表里归平台的另外两行（`implement: fetch the ticket`、`code-review: find the spec`）不能跟着丢，由 `afk-plat` 接住（2.5）。去掉的时机是 T6：T5、T11 还在写旧路径的文档，那一份要保持整份原样，所以 T5 有两种渲染（新路径只有平台部分，旧路径整份；旧的那份只有「按路径读 afk-setup」那几句在 T11 跟着改，因为 `afk-setup` 这时已不能被模型自己调用）。T5 起旧路径的文件，`plat sync`、自更新只在旧 tracker 文档带 plat 版本行时更新（和现在一样），不因为认得 `.afk/` 就去改原生的那份；`plat setup`、`plat init` 照旧写两边，到 T6 为止。

### 2.4 plat 读 tracker 文档的地方

`TRACKER_DOC_PATH`（`init.ts:19`）改成 `.afk/issue-tracker.md`，`planning-checks.ts:20` 自己的一份删掉，用同一个常量。`index.ts` 里五处「读文档认项目」（`427`、`750`、`852`、`1134`、`1424`）和 `doctor.ts:89` 收成一个函数：

```ts
// .afk/issue-tracker.md, else the place an older plat put it; only a document with plat's version line counts.
readTrackerTarget(readFile): Promise<{ project: number; repo: string; path: string } | null>
```

旧路径只作兼容读，没有版本行的（原生的 GitHub 文档）不算。`plat spec create` 认规划仓库时，tracker 文档读不到就按 origin 匹配（`planningRepoFromTrackerOrOrigin` 已有），不变。

- `agent-docs.ts` 只留下 `planningSection` 和 `domain.md`；`planAgentDocs`、`withSection` 等删掉。
- `planning-docs.ts` 的 `isMachineOnlyPlanningPath` 改成 `.afk` 和 `.afk/**`。`docs/agents/**`、`CLAUDE.local.md` 从此是仓库或人自己的文件，有改动就照常列给人选。例外：第一行是 plat 版本行的 `docs/agents/issue-tracker.md`（旧布局留下的）在换布局之前照旧不列，免得把平台的 tracker 文档随规划提交送进仓库。
- `plat doctor`：`skills` 查 `afk-*`，`tracker-doc` 查新路径，去掉 `local-rules`，新增 `old-layout`：有残留时只 `warn`、列出文件，从不 `fail`；有能自动清的，给出 3.2 的三步命令；只剩清不了的（已跟踪的、判断不出的），写要人做什么、不给命令；没有残留是 `ok`。`DoctorItemSchema` 的 id 是任意字符串，状态已有 `warn`，接入页只读 `skills`、`plat`、`tracker-doc`，都不用改。
- `plat tracker-doc` 不变，仍只打印。
- 用户目录里有平台旧版 skill 时的提示（`skills-install.ts:260`）改对，不是去掉：Claude Code 里用户级的会盖过项目里的，旧的用户级 `afk-setup` 会盖过新的，旧的用户级 `to-spec` 会盖过仓库里原生的。提示写明会盖过、给出 `npx skills@latest remove -g` 命令；查的名字是 `afk-setup` 加五个旧名字，不跟着改成只查 `afk-*`。`plat-update.test.ts` 里 `leaves the user's own skills alone, and names the platform's copies an older install put there` 名字不改。

### 2.5 不在规划时用到平台：`afk-plat`

规划约定和 tracker 文档现在每个会话都加载（`CLAUDE.local.md`、Cursor 规则）。换成只有 `/afk-*` 读之后，新会话里直接说「确认 S-12」「T-8 卡住了怎么办」，agent 既不知道 `plat`，也不知道 confirm 的规则；用原生 `/implement`、`/code-review` 处理平台的票时也找不到票。两处补上：

- `skills/own/afk-plat/SKILL.md`：读 `.afk/planning.md` 和 `.afk/issue-tracker.md`，再做人说的事（看、改、确认、解卡需求和票）。`/afk-plat 取 T-8` 之后，同一会话里接着用原生 `/implement`、`/code-review`，票和 spec 以刚取到的为准。不放进三个规划 skill，也不自动触发，原生会话的上下文不受影响。
- `plat spec confirm` 因为有本地改动而拒绝时，输出里自带规则：把清单给人看，问哪些是这次规划改的，不要自己猜。不靠会话里加载过什么。`planningChangesNeedChoice`（`format.ts`）加这一行。

### 2.6 agent 自己用的 skill：`.afk/skills/`

原生的 prototype、research 这些不是哪个 skill 写死去调的，靠的是 description 一直在会话里，agent 遇到合适的情况自己调用。平台只带五个规划 skill 的话，没另外装原生 matt 的机器上，`/afk-grill-with-docs` 聊到「界面长什么样」也不会去做原型，和原生不一样。

- **带哪些**：`grilling`、`domain-modeling`、`prototype`、`research`、`codebase-design`、`diagnosing-bugs`、`wizard`，放 `.afk/skills/<原名>/`。那里不是 skill 目录，不会被注册，原生会话不受影响。目录结构和上游一样，没有适配的文件逐字节相同，不做 2.2 的变换。
- **怎么触发**：`.afk/planning.md` 里一张生成的表，每行是这个 skill 的 description 原文和文件路径，写明「情况符合 description 时，读这个文件照做」。和原生的差别是它在敲 `/afk-*` 时才进会话。
- **附件里的 `Skill tool with "x"`**：`.afk/skills/x/` 在就按路径读它。机器上另装了原生的同名 skill 时，`/afk-*` 会话用 `.afk/skills/` 这份（版本由平台固定）；人直接敲 `/prototype` 用的是原生那份。
- **和规划约定冲突的地方以 `planning.md` 为准**：原型、调研放临时 worktree（现有约定）；prototype 说「在 issue 上留指针」，平台没有评论，改成写进 spec 或票正文；wizard 写出的脚本按规划改的文件处理，不提交。
- **plat**：`sync`、自更新、`setup` 写它，`leave` 连同 `.afk/` 删掉；`plat doctor` 的 `skills` 连它一起查；exclude 仍是那三行。

不带的：

| 上游 skill | 为什么不带 |
| --- | --- |
| tdd、code-review、implement | 执行阶段用，沙箱里有（4.2） |
| implement-spec | 平台的流水线就是它 |
| pr | 平台自己写 PR 描述 |
| wayfinder、triage | 要标签、评论和子 issue，平台没有；留在代码托管，结论进 `/afk-to-spec` |
| writing-for-agents | 规划主线用不到 |
| handoff、retro、grill-me、ask-matt、to-questionnaire、wait-what、teach、improve-codebase-architecture | 只由人敲，不发布到 tracker，用原生的就行 |

另开一个会话做原型（matt 推荐的 `/handoff` 做法）时，新会话没敲 `/afk-*` 就没有平台约定，原型按原生方式写在 checkout 里，confirm 时列出来由人选。和原生一样，接受；想放进临时 worktree 就先敲 `/afk-plat`。

## 3. B：退出和旧布局

### 3.1 自更新不再改原生 skill

「这个仓库装过」只看 `afk-setup` 在不在，写入只针对 `afk-*`。现在有三个入口，都要改：

| 入口 | 现在 | 改成 |
| --- | --- | --- |
| 自更新后的 skill（`installSkills` 的 `onlyWhereInstalled`） | 五个同名 skill 有一个在就写 | 只看 `afk-setup` |
| 自更新后的规划文件（`syncMachine`，`index.ts:427`） | 不看装没装过，tracker 文档有 plat 版本行就写 | 没有 `afk-setup` 就不写。已提交的平台版 tracker 文档 `leave` 不动，不加这条它会让规划文件被写回来 |
| `plat update`（`index.ts:1073`，以及它换完自己后再跑的 `sync`） | 在哪个仓库跑都写 | 没有 `afk-setup` 只更新 plat 自己 |

只有人明确要装的 `plat sync`（`setup.sh` 用的就是它）、`plat setup` 和 `plat init` 在没有 `afk-setup` 的仓库里写（后两个只写规划文件）。`plat leave` 照常自更新，但跳过自更新顺带的 sync（和现在的 `sync` 一样）：否则还没问人就先写了文件。

**覆盖前备份（T2 就上）。** 在 T6 之前，以及 T6 之后万一回退，plat 仍会写五个旧名字。要覆盖的同名 skill 内容不在 3.2 的历史版本表里时，先移到 `<AFK_HOME>/removed/`，报告一行位置。按要写的每个路径各自判断：`.agents/skills/<名字>`，以及是真目录而不是链接的 `.claude/skills/<名字>`、`.cursor/skills/<名字>`。现在的 `copyIn` 只看第一份：`.agents` 那份是平台的、`.claude/skills/to-spec` 是手改过的真目录时，手改被直接换成链接，也不报 replaced（已在临时仓库里试过）。

**有新布局的仓库，不把旧名字写回去（T2 就上）。** 写之前仓库里已有 `.agents/skills/afk-to-spec` 时，五个旧名字只更新内容在历史版本表里的，不新增、不覆盖别的。T2 自己还不写 `afk-*`，这条是为回退准备的（第 11 节）：已经换到新布局的仓库装着 `afk-setup`，只看它的话，回退后的自更新会把五个旧名字写回去、换掉原生的。T11 沿用这条，T6 停写旧名字后它不再起作用。

### 3.2 旧布局换成新布局

`removeOldLayout(repo, { dryRun })` 只由 `plat leave` 调用，**由人跑**。`plat sync`、`plat setup` 和自更新只写新文件、不清旧文件，提示一行「这个仓库还是旧布局；规划告一段落后，请人运行 plat leave，再 plat sync、plat setup」，并写明 agent 不要自己跑。

为什么不放进 `plat sync` 或 `plat setup`：两个都会在规划中途被 agent 自己跑。旧的 `CLAUDE.local.md` 要求每次开始 grill-with-docs、to-spec、to-tickets 前跑 `plat sync`（`agent-docs.ts:56`），中途加仓库时 afk-setup 要求跑 `plat setup --json --with`。那时旧 skill 的正文已经在上下文里，tracker 文档却被移走，spec 可能发到 GitHub，`/grill-with-docs` 接着要调的 `grilling` 也没了。

换布局就是三步：`plat leave`（清旧的）、`plat sync`（写 `afk-*`）、`plat setup`（按 origin 找回项目，写 `.afk/`）。不单独做 `plat migrate`：有旧布局的机器只有一台（2026-12-01）。T6 起 `plat leave` 清掉旧布局时，输出「命令改名了：…」、说明已经开着的会话不要继续用旧命令，并给出再接入的命令。再接入的命令带上原来的项目号：这个仓库登记在几个项目里时 `plat setup` 认不出是哪个，改用 `plat init --project <n> --yes`（2026-12-01 查过，现在登记的 9 个仓库都只在一个项目里）。

所有要删的东西先移到 `<AFK_HOME>/removed/<规划仓库>/<时间>/`，再报告一行位置。认不出规划仓库名时用目录名。

**历史版本表**：`packages/cli/src/old-layout.ts` 里写死每个旧 skill 目录（含 `LICENSE`，不含 `npx skills add` 会另加的文件）和两份种子文件在 plat 历史上发过的内容哈希。现在查到五个 skill 共 13 个版本、种子各 2 个，从 git 历史一次生成。测试守住「当前会写的旧名 skill 和种子都在表里」，T6 之后不再写旧布局，表就此冻结。

| 旧文件                                                    | 判定是平台写的                                             | 处理                                                                                                  |
| --------------------------------------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `.agents/skills/<五个旧名>`                               | 没被跟踪，整个目录的内容在历史版本表里（原生的没有 `LICENSE`，不会撞上） | 移走；内容不在表里就留下                                                                                                  |
| `.claude/skills/<旧名>`、`.cursor/skills/<旧名>`          | 是指向上一行那个目录的链接；是真目录时按上一行的办法判     | 链接删；真目录在表里就移走，不在就留下                                                                |
| `docs/agents/issue-tracker.md`                            | 第一行是 plat 的版本行                                     | 没跟踪：移走。跟踪了：不动，打印还原命令（见下）                                                      |
| `docs/agents/domain.md`、`triage-labels.md`               | 没跟踪，内容在历史版本表里                                 | 移走；内容不同就留下                                                                                  |
| `CLAUDE.local.md`                                         | 有 `## Planning on this machine`，或 `## Agent skills` 一节里写着 AFK platform | 只去掉这两节；剩下空文件才删                                                                          |
| `.cursor/rules/afk-platform.mdc`                          | 没跟踪                                                     | 移走                                                                                                  |
| `CLAUDE.md` / `AGENTS.md` 的 `## Agent skills`            | 跟踪了，一节里写着 AFK platform                            | 不动，打印还原命令                                                                                    |
| `.git/info/exclude`                                       | 上面这些路径的整行，以及任何 agent 目录的 `/.<目录>/skills/<afk-setup 或五个旧名>`（`excludeProjectSkills` 会写，如 `/.windsurf/skills/to-spec`） | 删行                                                                                                  |

跟踪了的文件分三种，命令照打，不替人执行：HEAD 里没有平台内容（只是工作区被改）→ `git checkout -- <文件>`；HEAD 里有、历史里有一版没有 → `git checkout <那个提交> -- <文件>`；从来就是平台写的 → `git rm <文件>`。`## Agent skills` 只打印那一节和建议改法，因为同一个文件里还有别的内容。

不看 exclude 里有没有那一行：仓库自己的 `.gitignore` 已经忽略 `.agents/` 时，plat 从来不往 exclude 里写（`excludeProjectSkills` 只列没被忽略的文件），按它判定会漏掉全部五个。

判定不上的一律留下，报告写明留下了什么、为什么。以前被覆盖、没有备份的原生 skill 找不回来，报告里给出 `npx skills@latest add mattpocock/skills`。

### 3.3 `plat leave`

在规划仓库里运行。先列清单，终端里问一次，或者 `--yes`；`--json` 给出同样的清单。没有终端又没有 `--yes` 时只列清单，不改。

- **删**：`.afk/`、`.agents/skills/afk-*` 和各 agent 目录里对应的链接、三行 exclude、旧布局（3.2）。删完空了的 `.agents/skills`、`.claude/skills`、`.agents`、`.claude` 一起删。
- **删**：`<AFK_HOME>/setup/<规划仓库>` 下没有自己改动的 worktree（判定用 `hasOwnWork`）。已合并或取消的需求目录不归它管：每条 `plat` 命令执行前已经在清（`dropFinishedSpecs`），而且那是整个平台的，不只这个仓库。
- **只报告**：
  - 项目里还没结束的需求：`leave` 只影响这台机器上的规划，不停需求。平台连不上时这一项写「查不到」并当作可能有没结束的需求，其余照做，退出码不变：平台停了正是要退出的时候。
  - origin 上的 `afk/setup` 分支和删除命令。项目里有没结束的需求时写明先不要删，它们的集成分支要用（ADR 0006）。
  - 默认分支上的 `.sandcastle/gates.yaml` 和 `AGENTS.md` 的「Running unattended」：它们随某个需求的 PR 合进去了，要去掉就走普通提交。
- **再接入的命令**：报告最后写明认出的项目号，和 `plat sync`、`plat setup`（或 `plat init --project <n> --yes`）。
- **不碰**：`plat` 本身、`<AFK_HOME>/plat.json`（别的项目在用）、平台上的项目登记、`AGENTS.md`、`gates.yaml`。

重复运行什么都不做，退出码 0。

## 4. C：单一内部库

### 4.1 目录

```
skills/
  upstream/            matt 原文，固定在 SKILLS_SHA；只由同步脚本写
    VENDORED.md        SHA 和每个文件的 sha256（现在的守卫沿用）
    LICENSE
    grill-with-docs/ grilling/ domain-modeling/ to-spec/ to-tickets/
    implement/ tdd/ code-review/ codebase-design/
    prototype/ research/ diagnosing-bugs/ wizard/
    setup-matt-pocock-skills/domain.md
                       （T6 之前还有 triage-labels.md、issue-tracker-github.md、issue-tracker-gitlab.md，旧布局要用）
  local/               只放改过的文件，路径和 upstream 一样，直接改
    grill-with-docs/SKILL.md
    to-spec/SKILL.md
    to-tickets/SKILL.md
  own/
    afk-setup/         平台自己的 skill
    afk-plat/          （T11 加，见 2.5）
```

现在的三处副本（`skills/`、`packages/pipeline/skills/`、`packages/shared/skills-snapshot/`）并到这里，后两处删掉。分两步：T3 搬目录，删 `packages/shared/skills-snapshot/`，`packages/pipeline/skills/` 暂时留着给沙箱挂，测试守住它和内部库解析结果逐字节相同；T10 改成 worker 生成后删掉。T3 之后不能直接挂 `upstream/`：里面还有规划 skill，会一起进沙箱。

读取只有一个规则：`local/` 里有就用 `local/` 的，没有就用 `upstream/` 的。放在 `packages/shared/src/skills-lib.ts`，代替 `skills-snapshot.ts`：

```ts
// 改过的文件和为什么改。和 skills/local/ 下的文件一一对应，测试守住。
export const ADAPTED: Record<string, string> = {
  "to-spec/SKILL.md": "发布到 .afk/issue-tracker.md 说的地方",
  …
};
// 上游每个模型可自己调用的 skill 都要有去处：附件、沙箱，或不带和原因。同步脚本对照（4.3）。
export const ATTACHED_SKILLS: readonly string[];
export const NOT_TAKEN: Record<string, string>;
export function skillFile(path: string): string; // local 优先
export function skillFiles(skill: string): Record<string, string>;
```

`ticket-files.ts`（票模板的小节名）和 `spec-template.ts`（spec 模板的小节名）改成读 `skillFile`，自然读到适配后的版本。`cli-bundle.ts` 打包 plat 时内联的是解析之后的结果。

### 4.2 沙箱里的 skill

`SANDBOX_SKILLS_DIR` 现在是仓库里的目录。改成 worker 启动时把 `implement`、`tdd`、`code-review`、`codebase-design` 解析后写到 `<AFK_HOME>/skills/<内容 sha256 前 16 位>/`（先写临时目录再改名；已有的核对内容和哈希一致才直接用，不一致就重写），挂载这个目录。附带的好处：滚动重启期间 `git pull` 不会改到旧 worker 正挂着的文件。

Run 记的 `skills_sha` 要能区分适配：沙箱里这四个 skill 有 `local/` 改动时记 `<SKILLS_SHA>+<内容 sha256 前 8 位>`，没有就还是 `<SKILLS_SHA>`。列是自由文本，不用迁移。`ShaChip` 只显示前 7 位，`+` 会被截掉，所以它要认带 `+` 的值，显示成 `4ae2317+1a2b3c4d`。`plat ticket view` 的 runs 行用 `format.ts` 的 `shortSha` 只取前 8 位，同样要改。

首次落地时沙箱四个 skill 没有任何 `local/` 改动。规矩不变：**执行阶段的平台规则优先写覆盖层**（`overlay.md`），只有覆盖层表达不了的才进 `local/`，因为覆盖层不参与三方合并，升级时更省事。

### 4.3 同步上游

`node scripts/skills-sync.ts [--to <sha>] [--checkout <目录>] [--check]`，代替 `refresh-skills-snapshot.ts`（T3 搬目录时删掉，T4 之前不同步上游）。不给 `--checkout` 就自己克隆到临时目录；不给 `--to` 就用上游 `main` 最新。**只由人手动跑**，不进 CI、不定时。

1. 先验 `upstream/` 没被手改（sha256），被改过就停，因为它要当合并基准。`local/` 里有没解决的冲突标记也停：第 3 步已经把 `upstream/` 换成新的，这时重跑，新旧原文相同，带标记的文件会算「干净」，退出码 0（已试过）。
2. 列出两个 SHA 之间碰到我们取用的文件的提交。`--check` 到这里再报告「哪些 local 文件会冲突」就结束，不写文件。
3. 用新 SHA 重写 `upstream/`、`VENDORED.md`、`SKILLS_SHA`。
4. `local/` 的每个文件：`git merge-file --diff3 local 旧upstream 新upstream`。
   - 干净：写回。
   - 有冲突：带标记写回，列出来，退出码 1。
   - 合并结果等于新原文：删掉这个 local 文件，提示把 `ADAPTED` 里那一条也删掉。
   - 上游删了或改名了：不动，列出来，退出码 1。
5. 新原文里引用了我们没有取的 skill（`Skill tool with "x"`、`/x`）时警告。再把新 SHA 的 `skills/engineering`、`skills/productivity` 下模型可自己调用的 skill（没有 `disable-model-invocation: true`）和登记对照：有没登记去处的、登记了但上游已删或已改成只由人敲的，列出来，退出码 1。
6. 核对平台依赖的上游原句（4.5），失效的连同平台规则列出来，退出码 1。`--check` 也做这一步和上一步的核对。
7. 打印后续要人看的：`git diff skills/`、覆盖层和 tracker 文档模板首行的 SHA（它们故意不自动改，逼人核对）、`pnpm check`。

已试过：`to-tickets` 从 `4ae2317` 到上游最新，带着现在的改名做三方合并，没有冲突，改名保留。冲突不等于适配完成：`## Parent (optional)` 会干净地合进来，然后由 `templateSections()` 的测试拦住，人再到 `local/to-tickets/SKILL.md` 里改回 `## Parent` 和「只写 `S-<n>`」。

### 4.4 守卫测试

- `upstream/` 每个文件的 sha256 和 `VENDORED.md` 一致；SHA 和 `SKILLS_SHA` 一致。
- `local/` 下的文件和 `ADAPTED` 一一对应；每个都在 `upstream/` 有同路径文件；没有和原文逐字相同的（多余的适配）；没有冲突标记。
- **效果一致**：对没有适配的文件，`afk-*` 产物等于「原文 + 2.2 的三种机械变换」；`.afk/skills/` 和沙箱产物等于原文。
- `.afk/planning.md` 的表和 `.afk/skills/` 下的目录一一对应，每行的 description 和文件里的逐字相同。
- `afk-*`（含平台自己的 `afk-setup`、`afk-plat`）和 `.afk/skills/` 产物里没有 `/setup-matt-pocock-skills`，没有不带前缀的 `/to-spec`、`/to-tickets`、`/grill-with-docs`。
- 扫目录的旧守卫跟着搬：`afk-setup-text.test.ts` 的 `gh label` 那条只看 `skills/` 的直接子目录，搬完会一个文件都没看就通过。改成读解析后的内部库，并断言看到的 skill 数不为零。

### 4.5 平台依赖的上游原句

合并没冲突，不等于意思没变：`## Parent (optional)` 能干净合并，靠票解析的测试拦住；implement 改成「先提交再审查」也不冲突，没有测试拦。凡是平台有一条规则针对上游某句话的，登记下来，上游改了那句就让测试失败。

`packages/shared/src/upstream-quotes.ts`：

```ts
// 平台的这条规则针对上游的这句话。上游改了这句，就要回头核对这条规则。
export const UPSTREAM_QUOTES: {
  file: string; // 内部库里的路径，如 "prototype/SKILL.md"
  quote: string; // 上游原句
  rule: { path: string; text: string }; // 平台的规则在哪个文件、原文是哪句
}[];
```

- **登记哪些**：覆盖层「skill 里的提问点」每一条；各阶段提示词里跳过或代做 skill 某一步的（如 implement 跳过 code-review、review 说第几步已做完）；票和 spec 解析认的模板小节；tracker 文档模板里「what a skill means by …」的说法；`planning.md` 里以平台为准的每一条（2.6）。
- **测试**：`quote` 在解析后的文件里（agent 实际读到的，有适配就看适配后的），`rule.text` 在平台文件里，都逐字，只忽略空白和换行。覆盖层「提问点」一节和 `planning.md`「以平台为准」一节的每一条都至少登记一次（覆盖层最后那条兜底除外），新写一条不登记就失败。失败信息写明是哪条平台规则、在哪个文件。
- **同步**：`skills-sync` 合并后核对一遍，把失效的句子连同对应的平台规则列出来，退出码 1；`--check` 也报。核对完平台规则，再改登记的句子。
- **拦不住的**：上游新增一段和平台冲突的话。那部分靠看 `git diff skills/`，并从 Mac 验收里挑相关的几项重跑。

## 5. D：接入瘦身

- `afk-setup` 不再写「Running unattended」，`setup.ts` 的 `UNATTENDED`、`runningUnattended` 和 `missingIn` 里那一项去掉。覆盖层「没有人回答你」一节已经把同样的规则（含 `cannot-proceed` 的范围）给了每个阶段的 agent，还更细。`AGENTS.md` 里那一节反而会被原生会话读到。
- 操作手册 1.3 表里 `AGENTS.md` 一行去掉「无人值守运行」的要求。已经合进默认分支的不动。
- `AGENTS.md` 其余内容（怎么跑测试、单个测试文件、规范文档）对原生会话同样有用，照旧由 `afk/setup` 补。

## 6. 文档和决定

- **ADR 0014（新）**：平台在规划仓库里只写不重名的文件，不碰原生 skill 的配置。取代 ADR 0007 里四处：「tracker 文档放在原来的路径」「`## Agent skills` 写进本机规则文件」「已跟踪的照旧更新」「`afk/setup` 里留 `AGENTS.md` 的『无人值守运行』一节」（第 5 节）；0007「只放规划机器、不提交」不变。放弃的方案见第 8 节。
- **ADR 0002 修订**：Considered Options 的「fork skill」改为：平台仓库里允许登记过的适配（`skills/local/`），执行阶段仍以覆盖层为主。
- **GLOSSARY**：`Tracker doc` 改路径，去掉「其余留在代码托管上」和「已经提交的照旧留着」；`Skills SHA` 改为指 `skills/upstream/` 的提交，去掉快照路径；新增 **Adaptation（适配）**：平台对某个上游 skill 文件的改动，放在 `skills/local/`，每条写明原因，同步上游时三方合并。_Avoid_：fork、patch。`Planning docs` 里「本机专用的规划文件」改成 `.afk/`，去掉 `docs/agents/` 和本机规则文件。
- **ADR 0013**：加一句说明，「本机专用的规划文件」按 0014 指 `.afk/`，其余不变。
- **操作手册** 1.2、1.4、第 2 节命令名、第 9 节；README 的接入段；根 `CLAUDE.md`「本机用哪份 skill」一段。手册写清 `~/.afk`（平台在这台机器上的目录）和仓库里的 `.afk/`（这个仓库的规划文件）不是一回事。手册里「不要装 `setup-matt-pocock-skills` 来跑」整句删掉，这正是本方案要去掉的限制。

## 7. 拆票

| 票  | 内容                                                                                                      | 依赖       |
| --- | --------------------------------------------------------------------------------------------------------- | ---------- |
| T1  | ADR 0014、ADR 0002 修订、ADR 0007 / 0013 加说明、GLOSSARY                                                  | 无         |
| T2  | `plat leave`（按旧布局）、`removeOldLayout` 和历史版本表、3.1 的三个入口只看 `afk-setup`、覆盖前备份、有新布局时不写回旧名字 | 无         |
| T3  | `skills/` 改成 `upstream`/`local`/`own`，`skills-lib.ts`，上游原句登记表；沙箱仍挂原来的目录；产物与现在逐字节相同 | T1         |
| T4  | `scripts/skills-sync.ts`                                                                                  | T3         |
| T5  | `.afk/` 的 tracker 文档、规划约定、领域文档说明和 exclude 三行，认项目的函数优先读 `.afk/`，confirm 的输出，`leave` 认 `.afk/`；旧布局照旧写 | T2、T3     |
| T6  | 停写旧布局，doctor、检查、确认清单，自更新不再碰原生 skill                                              | T11        |
| T7  | 接入瘦身，操作手册、README、`CLAUDE.md`                                                                   | T6         |
| T8  | 用 T4 同步到上游最新，逐条处理第 9 节列的变化                                                             | T4、T6、T10 |
| T9  | Mac 验收（人做）                                                                                          | T6、T7、T8、T10 |
| T10 | 沙箱 skill 由 worker 生成，删 `packages/pipeline/skills`，`skills_sha` 带适配哈希；产物与现在逐字节相同    | T3         |
| T11 | `afk-*` 的生成和安装，三个 `local/` 适配，`afk-plat`，`.afk/skills/` 和触发表，`leave` 认 `afk-*`；已有旧命令的仓库照旧更新，两套都能用 | T5         |

T2 单独就能上：它上线后，想换回原生的人马上有 `plat leave`，换回后也不会被改回去。T3 先做成「只搬不改」，后面每张票的 diff 才看得清。T5、T11、T6 先加后删：T5 只加 `.afk/` 文件和认项目，T11 加上 `afk-*`，这时新旧两套都可用，T6 再去掉旧的，中间任何一个提交上都能正常规划。方案这份文件由单独的 PR 先提交，每张票都引用它。T8 排在 T6 之后：T6 之前还在写旧名字的 skill，先升 SHA 会让历史版本表多出一版。T8 也排在 T10 之后：T10 之前同步脚本只改内部库，沙箱那份副本会对不上。T4、T5、T11 和 T10 可以并行。

保护路径：T8 要改 `packages/shared/src/skills-sha.ts`，票里写 `protected_paths_ok`。`scripts/skills-sync.ts` 不进根 `package.json` 的 `scripts`，`biome.json` 也不用改（它不检查 `skills/`，多余的两行忽略项无害）。

**会去掉或改名的测试**（已由人同意，2026-12-01），写进对应的票；走平台导入时写进 `removed_tests_ok`：

| 文件                                             | 测试                                                                                                                   | 原因                             |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| `packages/api/src/planning/plat-init.test.ts`    | `keeps updating the files the repo tracks: …`                                                                          | 行为反过来：跟踪的文件不再碰     |
| 同上                                             | `puts the planning conventions in the rule files: …`                                                                   | 规则文件不再写                   |
| `packages/api/src/planning/plat-update.test.ts`  | `leaves a skills-lock.json the repo tracks in git, and says which skills of others it replaced`                        | 不再替换别人的 skill             |
| `packages/api/src/planning/planning-docs-api.test.ts` | `lists uncommitted, … and omits ignored and machine-only planning files including a committed tracker doc` | 改名：`docs/agents/**` 不再算平台的本机文件 |
| `packages/cli/src/tracker-doc.test.ts`           | `opens with the routing table, …`、`puts the GitHub seed template in, …`、`takes the host from what the repo is registered as, …`、`puts the GitLab seed template in, …` | 文档只剩平台部分                 |
| `packages/cli/src/tracker-doc.test.ts`           | 按模板文件名参数化的 `routing.md was written for the pinned skills SHA`（复审补）                                        | T6 删掉 `routing.md`             |
| `packages/shared/src/skills-snapshot.test.ts`    | 按目录名参数化的几条（`packages/pipeline/skills` 的在 T10，其余在 T3）；T6 去掉三份种子后，按文件名参数化的 `… is read from where it is kept` 里对应的三条（复审补）                                                                                                   | 目录并掉，守卫搬到新位置         |
| `packages/cli/src/afk-setup-text.test.ts`        | `tells planning skills to run /afk-setup when there is no tracker, …`                                                  | 断言对象换成生成的 `afk-*`       |

`tracker-doc.test.ts` 的几条都在 T6 去掉，T5、T11 不动。其余测试改断言、不改名。完整名单在写票时用 `pnpm test` 的 JUnit 名单核一遍。

## 8. 放弃的方案

- **同名，加 `plat on/off`。** 要备份和还原原生文件，中途改过就冲突；同一个 checkout 里两个会话不能一个用平台一个用原生；忘了切就发错地方；Claude Code 里用户级同名 skill 会盖过平台的。
- **装到用户目录。** 仓库里一个文件都没有，但 `/afk-*` 会出现在所有项目里，推翻 #319 的「只装在规划仓库」，还要重新验证各工具的用户级目录。
- **只改 skill 名字，tracker 文档不动。** 需求记到哪里由 tracker 文档决定，原生 `/to-spec` 照样会读到平台版。
- **单独的 skills 仓库（fork）。** 改一处要动两个仓库、对两次 SHA，守卫测试也跨不过去。平台外的人要单独安装这套 skill 时再考虑。
- **补丁文件（quilt 式）。** 上游一挪行补丁就打不上，改起来也不直观；`local/` 放整份文件，直接编辑，三方合并由 git 做。
- **把 `gates.yaml` 搬进平台，仓库里什么都不留。** 门禁要跟代码同一个提交走，搬走会让改测试命令和改代码分成两处。它对原生 skill 没有影响。
- **在 `plat sync` 或 `plat setup` 里清旧布局。** 两个都会在规划中途被 agent 自己跑（3.2）。
- **单独的 `plat migrate`。** 有旧布局的机器只有一台，`plat leave`、`plat sync`、`plat setup` 三步就够；多一个命令要多一套清单、询问、`--json` 和测试。
- **规划约定留在每个会话都加载的文件里。** 那就要继续写 `CLAUDE.local.md` 和 Cursor 规则，原生会话也会读到。换成 `afk-plat` 加 confirm 输出自带规则（2.5）。
- **所有 skill 都加 `afk-` 前缀。** prototype 这类靠 description 触发，再注册一份，同一段 description 出现两次，原生会话里也可能触发平台那份；关掉自动触发又只能靠人敲。它们也不需要两个版本。
- **附件去掉 front matter 平铺进 `afk-grill-with-docs/`。** 要改原文，几个 `afk-*` 也没法共用一份。
- **规划侧靠用户自己装原生 matt。** 没装的机器上不会触发，版本也不由平台定。
- **硬分叉，不再跟上游。** 不跑同步脚本时，用户升级原生、matt 发新版都不影响 `/afk-*`，和硬分叉一样；要拿上游改进时，硬分叉得自己手工比对。
- **沙箱里也带 diagnosing-bugs。** 现有决定是修复阶段不用它（`design.md`「gate-fix、review-fix、final-fix」一条，几个提示词里也写明），本方案不动。
- **自动跟随上游。** 上游改动会碰到票解析和覆盖层（这次就是），必须有人看。

## 9. 同步到上游最新时的处理（T8）

| 上游变化                                                           | 影响                                                                             | 处理                                                          |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| to-tickets：`## Parent (optional)`，内容变成「标题加引用」         | `templateSections()` 抛错；导入要求 `## Parent` 下只有 `S-<n>`                   | 适配：保留 `## Parent`、只写 `S-<n>`                          |
| implement：先提交，再 code-review，修复再提交                      | `implement.md` 已写跳过 code-review 那一步；提交的要求不变                       | 不适配，核对 `implement.md` 和覆盖层的措辞；4.5 登记的「Once done, call the Skill tool with "code-review" …」会失效并报出来                    |
| domain-modeling：决定变了就写新 ADR、删旧 ADR，去掉 Status，不合格的 ADR 也删 | 规划时会删 ADR 文件，confirm 的清单会列出删除；本仓库的惯例是保留旧篇并注明被取代 | 适配 `ADR-FORMAT.md`：保留旧 ADR 和 Status，写明被哪一篇取代；「Also delete any ADR that fails the bar」一句也去掉 |
| domain-modeling：定义里的术语加粗                                  | 只影响术语表写法                                                                 | 跟上游                                                        |
| `issue-tracker-github.md`                                          | T6 之后平台不再取这个文件                                                        | 无                                                            |

## 10. 验收

**不碰原生**

- 仓库已提交 GitHub 版 tracker 文档、`CLAUDE.md` 的 `## Agent skills`，`.agents/skills` 有未跟踪的原生 skill（含手改的一行）。跑 `plat setup`、`plat sync`、`plat update`、自更新各一遍：`git status` 与之前逐行相同，上述文件逐字节不变。
- 接入后运行原生的 `setup-matt-pocock-skills` 写 `docs/agents/`：文件出现在 `git status` 里，可以提交；之后 `plat sync`、`plat spec create`、`plat spec confirm` 仍认得项目和规划仓库。
- `plat` 在工作区写的路径全部匹配 `.afk/**` 或 `*/skills/afk-*`（测试对整个工作区做前后对比）。

**效果一致**

- 第 4.4 节的守卫。
- 平台项目里用 `/afk-*` 规划，spec 和票的格式、警告与现在相同；`plat tickets import` 的行为不变。

**退出**

- 新布局、旧布局、新旧混合三种仓库跑 `plat leave --yes`：工作区和 `.git/info/exclude` 回到接入前，`.afk`、`afk-*` 都不在。跟踪了的文件不动，报告有还原命令，照命令执行后内容等于接入前。
- 移走的文件都在 `<AFK_HOME>/removed/` 里。判定不上的留着并写明原因。
- `leave` 之后换一个新版 plat，在这个仓库跑 `plat sync`、`plat setup`、`plat init` 以外的任意命令（含 `plat update`）：不写任何 skill 和规划文件。仓库里提交过平台版 tracker 文档时也一样。
- 仓库的 `.gitignore` 忽略 `.agents/`、`.claude/`：旧布局的 skill 照样认得、清得掉。
- 平台连不上：`leave` 照常清本机，没结束的需求一项写「查不到」。
- 旧 plat 换成新 plat 后的第一条命令就是 `plat leave`，没有终端又没有 `--yes`：工作区和 exclude 不变。
- 覆盖备份：同名 skill 内容不是 plat 发过的，覆盖前先备份；是 plat 发过的旧版本，直接更新、不备份。`.agents` 那份是平台的、`.claude/skills/<名字>` 是手改过的真目录：也先备份。
- 别的 agent 目录里有同名 skill（如 `.windsurf/skills/to-spec`）：`leave` 之后 exclude 里没有它的行，文件逐字节不变。
- 回退：已是新布局、装着手改过的原生 skill 的仓库，用 T2 的 plat 跑自更新、`plat sync`、`plat update`：原生的五个名字逐字节不变。
- 有没结束的需求时，`leave` 照常清本机，报告列出这些需求，并说不要删 `afk/setup`。
- 没有终端又没有 `--yes`：只列清单，什么都不改。

**旧布局**

- 规划到一半 plat 自更新：旧 `/to-spec` 和旧路径的 tracker 文档还能用，`plat spec create`、`import`、`confirm` 认得项目；提示一行，说明请人运行 `plat leave`，再 `plat sync`、`plat setup`。
- 旧布局的仓库里，agent 照旧约定跑 `plat sync`，以及规划中途跑 `plat setup --json --with`：旧 skill、旧 tracker 文档、本机规则文件逐字节不变，旧的 `/to-spec`、`/to-tickets` 仍发到平台。
- `plat leave`、`plat sync`、`plat setup` 之后只剩新布局，认得原来的项目；留下的文件写明原因。`plat doctor` 的 `old-layout`：有残留是 warn，能清的给出三步命令，只剩不动的没有命令，都没有是 ok。

**不在规划时**

- 新会话里 `/afk-plat 确认 S-n`：能走完确认；有本地改动时 confirm 的输出写着把清单给人看、不要自己猜。
- `/afk-plat 取 T-n` 打印出票，之后同一会话用原生 `/implement` 不去代码托管找票。

**单一库**

- 改 `skills/local/to-spec/SKILL.md` 一行，重启 API：规划机器下一条命令后 `afk-to-spec` 带着这一行。
- **票的流水线和需求收尾两条路**：在 `skills/local/` 里给 `code-review` 加一行适配，重启 worker 后，票的 review 和收尾的 final-review 挂的都是带这一行的版本，两边的 Run 记的 `skills_sha` 都带 `+`；`implement`、`final-fix`、`final-tidy`、rework 用到的 `implement`、`tdd` 同理。去掉适配后两边都回到不带 `+`。
- 滚动重启：旧 worker 排空期间挂载的目录内容不变。
- `skills-sync`：干净合并、冲突、适配被上游吸收、上游删文件、`upstream/` 被手改、`--check` 不写文件，各一条测试，用本地临时 git 仓库当上游。

**Mac 验收（T9，人做）**

1. 一个已有原生 matt 配置的仓库接入平台。同一个 checkout 里，Claude Code 和 Cursor 各跑 3 次 `/afk-to-spec` 和 3 次 `/to-spec`：前者全部进平台、没有调用 `gh issue create`，后者全部进 GitHub。
2. Cursor 里确认五个 `afk-*` 不会被模型自己调用，而输入 `/afk-…` 能调用。
3. 一个旧布局的仓库：规划到一半 plat 升级，agent 照旧约定跑 `plat sync`，这次规划用旧命令做完；再由人 `plat leave`、`plat sync`、`plat setup` 换过来，新会话跑完一个小需求，中间用一次 `/afk-plat`。
4. `plat leave`，再 `setup.sh` + `/afk-setup`，报告「本机已就绪」。
5. 效果和原生一样：三个想法，分别需要原型、需要查外部文档、需要定模块接口。每个想法原生 `/grill-with-docs` 和 `/afk-grill-with-docs` 各跑 3 次，后者在没装原生 matt 的机器上再跑 3 次，记下每次读了或调用了哪些 skill。平台两组里该触发的次数都不少于原生那组减一；差得更多就先改 `planning.md` 的表再验。
6. `/afk-to-tickets` 传一个 GitHub issue 链接，`/afk-to-spec` 接一张 wayfinder 地图：都读得到，票和 spec 只进平台。
7. 一次 `/afk-grill-with-docs` 中途 `/compact` 再继续：仍按一轮一轮提问，术语和 ADR 照样写，调研放临时 worktree，不提交不推送；接着 `/afk-to-spec` 进平台。

## 11. 风险和回退

- **两份指令打架。** 仓库的 `CLAUDE.md` 说 issue 在 GitHub，`/afk-to-spec` 说在平台。靠 2.3 那段写明谁管谁，模型仍可能看错，所以 Mac 验收第 1 条是硬门槛。不过时，`plat spec create` 没被调用人也看得见：没有 `S-n`。
- **习惯敲了 `/to-spec`。** 旧布局换过来后，它就是原生的，会发到 GitHub。`plat leave` 由人跑，输出「命令改名了：…」，人当场看得到。
- **规则不再每个会话都加载。** 新会话里不敲 `/afk-plat` 直接说「确认 S-12」，agent 可能不知道 `plat`。最要紧的 confirm 规则由命令输出自带，别的靠人敲 `/afk-plat`。
- **旧布局一直没人换。** 旧文件不再更新，但能用；`plat sync` 每次提示，`plat doctor` 提醒。
- **会话压缩后规划约定丢了。** 按路径读的文件压缩后不保证还在（2.3）。SKILL.md 正文会重新注入，开头写着重新读；模型可能没照做，用 Mac 验收第 7 条实测。
- **Cursor 的行为没核实。** `disable-model-invocation` 在 Cursor 里是否生效没有一手文档可查（cursor.com 的文档地址现在跳到 Grok Build 的页面）。不生效的后果是 `afk-*` 的描述会进原生会话的上下文，不影响原生 skill 本身。
- **`/afk-*` 会话可能调用原生的同名 skill。** 机器上也装了原生 prototype 时，它的描述在会话里，模型可能没按约定读 `.afk/skills/`。只能写明优先用平台的，拦不住。这些 skill 不管发布，spec 和票仍进平台，影响只是用了另一个版本的做法。
- **触发不保证每次都一样。** 由模型判断，原生自己也有波动，表又要敲 `/afk-*` 才进会话，所以用 Mac 验收第 5 条实测。
- **回退最多退到 T2。** 旧 plat 会写五个旧名字：T2 之前的 plat 只要看到任何一个同名 skill 就不备份地覆盖，连已经 `leave` 的仓库里手改过的原生 skill 也会被换掉（已试过两种仓库，手改的内容都丢了）。T2 之后的 plat 只认 `afk-setup`，覆盖前备份，所以回退只退 T3 及以后的票。退到 T2 时，已是新布局的仓库里原生的五个名字不动（3.1 的规则）；旧 plat 不认 `.afk/`，会说没接入。要写回旧布局，由人先删掉 `.afk/`、`afk-*` 和它们的链接、exclude 的行，再 `setup.sh` + `/afk-setup`。平台数据没有变化，不用迁移。

## 12. 定下的事（2026-12-01）

1. 内部库放在本仓库的 `skills/`，不做单独的 fork 仓库。
2. 上游「决定变了就删旧 ADR」不跟，适配成保留旧 ADR 并注明被取代。
3. 第 7 节表里的测试可以去掉或改名，含复审补的四条。
4. 不在规划时的入口叫 `afk-plat`，只由人敲，不自动触发。

还没核实、留给 Mac 验收的只有一件：Cursor 里 `disable-model-invocation` 是否生效（第 10 节 Mac 验收第 2 条）。

## 13. 复审修订（2026-12-01）

1. 旧布局的清理从 `plat sync`、`plat setup` 挪到只由人跑的 `plat migrate`（3.2）。
2. `leave` 之后的三个写回入口都只看 `afk-setup`；`leave` 跳过自更新顺带的 sync；平台连不上也能退出（3.1、3.3）。
3. 判断旧文件是不是平台写的，从「exclude 有那一行」改成历史版本表（3.2）。
4. T2 起覆盖前备份，回退最多退到 T2（3.1、第 11 节）。
5. 去掉路由表和代码托管种子的时机从 T5 改到 T6（2.3），T8 改为依赖 T6。
6. 新增 `afk-plat`，confirm 的输出自带规则（2.5）。
7. `old-layout` 只对清得掉的报 fail（2.4）。
8. ADR 0014 取代 ADR 0007 的四处；ADR 0013、GLOSSARY 的 Planning docs 一起改；补上漏列的测试名（第 6、7 节）。

## 14. 二次修订：和原生一样的效果（2026-12-01）

1. 只有人敲的五个 skill 加前缀；agent 自己用的七个原文放 `.afk/skills/`，不注册，靠 `planning.md` 的表触发（2.6）。2.2 的机械变换从四种减到三种。
2. 适配的那段话只管发布到哪里，人给的 issue、地图照常读（2.3）。
3. 同步脚本对照「上游模型可调用的 skill 都有去处」，以后不漏（4.3）。
4. Mac 验收加「效果和原生一样」（第 10 节）。
5. 沙箱不加 diagnosing-bugs，保持现有决定（第 8 节）。

## 15. 三次修订：上游原句守卫（2026-12-01）

1. 登记平台依赖的上游原句，上游改了就让测试失败、同步脚本报出来（4.3、4.5）。
2. 写明三份各自独立：用户装的原生、平台固定的上游原文、机器上生成的 afk skill。原生升级不影响 `/afk-*`，只有人手动同步上游时才要核对适配（第 8、11 节）。

## 16. 四次修订：拆 T3（2026-12-01）

T3 拆成 T3（搬目录和上游原句登记表）和 T10（沙箱 skill 由 worker 生成、`skills_sha`）。中间 `packages/pipeline/skills` 留着给沙箱挂（4.1）。T8 加依赖 T10。

## 17. 五次修订：评审（2026-12-01）

对照源码评审后改的：

1. 按路径读的文件压缩后会丢：适配和 `afk-plat` 开头写「不在上下文里就重新读」，Mac 验收加第 7 条（2.3、10、11）。
2. 回退到 T2 会把旧名字写回新布局的仓库：T2 加规则，有 `afk-to-spec` 时旧名字只更新 plat 发过的（3.1、11）。
3. 覆盖前备份按每个路径判断；exclude 清理带上别的 agent 目录（3.1、3.2）。
4. 用户级旧副本的提示改对，不去掉（2.4）；`plat init` 也是会写的命令（3.1）；给 agent 和给人的接入提示都列全（2.2）。
5. `plat ticket view` 也要显示 `+`（4.2）；同步脚本遇到没解决的冲突标记就停（4.3、4.4）。
6. 去掉 `plat migrate`，换布局用 `plat leave`、`plat sync`、`plat setup` 三步；`old-layout` 只 `warn`（2.4、3.2、8）。第 13 节第 1、7 条里的 `plat migrate` 和 fail 以这里为准。
7. T5 拆成 T5（`.afk/` 文件和认项目）和 T11（`afk-*`、附件和 `afk-plat`）（7）。方案由单独的 PR 先提交。
