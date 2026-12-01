# AFK 研发平台

让实现阶段无人值守的研发平台：人只在规划和最终合并时出现，中间由平台按依赖图调度 agent 在沙箱里逐张票实现。

## 规划

**Project（项目）**：
一个产品，包含一个或多个仓库。
_Avoid_: 产品线、应用

**Repo（仓库）**：
项目下的一个有名字的代码仓库，不分前端后端；名字在项目内唯一，导入文件里用它称呼仓库。每个仓库登记一个托管类型（Host kind：github 或 gitlab），由平台按仓库地址的主机认出，Tracker doc 按它选代码托管部分；一个项目的非参考仓库都在同一种托管上。一个 Spec 可以改项目里任意几个仓库；票只往自己的仓库提交，只读参考用需求级参考仓库，不必是项目里已有的仓库。
_Avoid_: 代码库、工程、主仓库、角色

**Reference repo（参考仓库）**：
需求级只读仓库：规划时按地址自动登记进项目，不能当票的 `repo`，不算进「多仓库」，权限只查读；可以在平台登记过的任何代码托管上。确认时钉住默认分支 SHA，整个需求都用这个版本。挂在 `/refs/<名字>/`。
_Avoid_: 只读仓库、外部仓库、依赖仓库

**Planning repo（规划仓库）**：
项目里人跑 grill、to-spec、to-tickets 的那个仓库：Tracker doc 装在这里，契约也由它出。通常一个项目一个；平台不按项目记，而是每个 Spec 记下它是在哪个规划仓库里建的。
_Avoid_: 主仓库、后端仓库（规划仓库不一定是后端）

**Repo readiness（接入条件）**：
一个仓库在平台能接手它的票之前要具备的东西：门禁、写给 agent 的规范、bot 在代码托管上的权限（GitHub App 装上并给够权限；GitLab 上 bot 是项目的 Developer，且推不了默认分支）；被联调依赖的仓库还要能起联调环境。沙箱镜像不在其中，它是平台的，所有仓库共用。缺了不影响登记，只是票跑不起来；bot 的权限不对时需求确认不了。由 afk-setup skill 补齐，推到仓库的 `afk/setup` 分支，不单独开 PR：经 Setup commit 随第一个 Spec 的 PR 进默认分支。
_Avoid_: 就绪检查、准入

**Planning docs（规划文档）**：
规划仓库里这次规划改的文件，在 confirm 时由人选定交给平台：通常是术语表、ADR、设计文档和 spec 设计稿，不限路径和类型。本机专用的规划文件（`.afk/`）不在其中。规划时的改动不由人提交，跟着这个 Spec 的代码一起进 PR。
_Avoid_: 领域文档、设计文档

**Scratch files（过程文件）**：
规划过程中顺手留在人的 checkout 和机器上、对后人没有用的东西：prototype、research 写进仓库的草稿（包括对已跟踪文件的临时改动），以及平台流程为了规划临时造出的工作区和本地分支。不随需求提交；从一开始就不放进人的 checkout，在它之外产生、用完就删，不留给人收拾。推到远端、被决策票链接着的 research 或 prototype 分支不算过程文件，它们是要保留的一手资料。
_Avoid_: 临时文件、草稿（草稿可能要留）

**Setup commit（设置提交）**：
平台切一个仓库的集成分支时，把它的 `afk/setup` 合到默认分支最新提交上得到的合并提交，是集成分支的第一个提交：门禁和 agent 读到的是接入后的仓库，接入改动跟着这个 Spec 的代码进 PR。默认分支已经包含 `afk/setup` 时没有设置提交。
_Avoid_: setup PR、接入 PR

**Planning commit（规划提交）**：
平台在规划仓库的集成分支上提交本 Spec 规划文档改动得到的那个提交，叠在 Setup commit 之上；没有规划文档改动时，是 Setup commit，两者都没有时，是规划仓库默认分支当时的最新提交。所有票开工前它就要存在，其他仓库的票按它读规划文档。身份是 SHA，不是分支名。
_Avoid_: 规划 SHA、文档提交、规划分支

**Spec（需求）**：
一个要交付的需求（feature / bug / improvement），是拆票的来源。bug 类型可以指向它所修的原 Spec，也可以没有原 Spec。可以整个取消（`plat spec cancel`）：没做完的票和作业一并停掉，已合并的票留着；随后由带代码托管凭据的 worker 关掉它还开着的 PR、删掉它的 `spec/*` 和 `agent/*` 分支（spec merged 之后也删分支）。有 PR 已被合并、又还有开着的 PR 时不能取消（部分合并、其余 PR 都已关闭的可以取消，已合并的部分留在 main 上）。所有票都被取消、没有一张 done 时自动取消。
_Avoid_: 父票、epic、story

**User Story（用户故事）**：
Spec 正文里带编号的一条「谁想要什么、为什么」。Ticket 可以用 `stories` 字段写明自己负责哪几条；一条 User Story 可以由几张票共同负责，也可以没有票专门负责。
_Avoid_: 需求点、story 编号（不要把 User Story 当 Spec 的叫法）

**Ticket（票）**：
平台里的一张实现票，属于一个 Spec，只改一个 Repo。只指平台里的这个实体；规划过程中 GitHub Issues 上的决策票不叫 Ticket。正文和 to-tickets 的 issue 模板原文一字不差，验收标准就是正文里 Acceptance criteria 一节的各条，不另写一份。
_Avoid_: 任务、issue、子票

**Content version（内容版本）**：
Ticket 内容（标题、正文（含验收标准）、模块、已批准的保护路径、已批准删除的测试）的版本号，每次改票加一；每个版本都留存，Run 记下它看到的是哪一版。仓库、类型、依赖边和 Retry note 都不属于内容，不能靠它们加版本。
_Avoid_: 修订号、票版本

**Retry note（重试说明）**：
人在重试 blocked 的票或收尾时写下的一段话，只对紧接着那一次 Run 有效。平台也会写：agent 阶段第一次超时或没有输出 `<result>` 时，平台自动重跑同一阶段一次，并留一条说明；agent 阶段作业失败并重排时，说明里写上次做到哪、分支上已有的提交、未提交改动是否在 `/context/salvage.diff`。不是 Ticket 内容，不加 Content version。
_Avoid_: 备注、评论、简报

**Integration ticket（联调票）**：
在使用方仓库（比如前端）里、对着真实运行的其他仓库验证端到端行为的 Ticket。它的 agent 在联调环境里写 e2e 测试、对着真服务跑通，合并之后由平台在新起的联调环境里再跑；跑不通就由平台诊断出错的仓库并建修复票，修好后再跑，最多两轮。
_Avoid_: e2e 票、集成测试票

**Fix ticket（修复票）**：
联调失败后由平台自动建在出错仓库里的 Ticket，挡在联调票前面；它修好合并后，联调票重新跑 e2e。人不写修复票，人要补的改动用追加。
_Avoid_: bug 票、返工票

**Diagnosis（诊断）**：
联调票的 e2e 失败后，agent 在一个新起的联调环境里只看不改，查出哪个仓库有问题（`failingRepo`，查不出来是 `unknown`），并给出证据和失败用例。平台据此建修复票。
_Avoid_: 定位

**Locate（定位）**：
一次只读的 agent 运行，把一份 bug 报告对到仓库、文件、原 Ticket 和原 Spec。不是 Diagnosis，也不建 Fix ticket。
_Avoid_: 诊断、triage、自动拆票

**Integration round（联调轮）**：
一次失败的 e2e 加随后建出的修复票算一轮，最多两轮；第三次 e2e 失败就进 blocked。人「重新跑 e2e」时轮数清零。每次 e2e（不论成败）叫一次联调运行（attempt）。

**Final e2e（开 PR 前的联调）**：
各仓库收尾完成后、开 PR 之前，如果有仓库跑过 final-fix，spec 里每张联调票再跑一次 e2e（失败的再诊断一次，只为给简报证据）。全过才开 PR；有失败收尾就 blocked，人可以再跑一次，或放行（验收包「联调」一节最前面写明开 PR 前的联调失败）。

**Integration environment（联调环境）**：
一次联调临时起的一组服务：联调票声明的各仓库，各自从本 Spec 的集成分支（没有就用 main）构建，放在同一个网络里；联调票所在仓库的沙箱加入这个网络：agent 写 e2e（implement 和各种 fix）时、agent 诊断失败的 e2e 时，以及平台跑 e2e 时。每次运行都新起一个，用完即拆。
_Avoid_: 测试环境、staging

**Edge（依赖边）**：
两张 Ticket 之间的依赖，类型是 blocks 或 contract。一张票有多条 contract 入边时，用依赖图里最下游的那张契约票的 Contract SHA。
_Avoid_: 依赖关系、blocked_by

**Append（追加）**：
往一个已确认的 Spec 里再导入一批 Ticket 和 Edge，立即生效、不再确认拆分。还没进入收尾时可以追加；已经开了 PR、人还没合并（awaiting-review）时也可以，追加后 Spec 进入 reworking。已经开了 PR 时也可以提交修改要求，那是 Rework，需求进入 finalizing，不是追加。每条新边至少连着一张新票；已经开工或做完的票不能再被新票挡住。改契约、拆票都靠追加，做完的票不重开，要改就追加适配票。
_Avoid_: 补票、重开

**Serial ID（序号）**：
库里的自增主键，Spec、Ticket、Run 等实体各有一个，只在库内部用。
_Avoid_: 编号（容易和显示编号混）

**Display ID（显示编号）**：
给人看和写进 commit trailer 的编号：前缀加序号，Spec 是 `S-12`，Ticket 是 `T-123`，Run 是 `R-456`，人审意见是 `C-12`。不存库，由 Serial ID 现算。
_Avoid_: 票号、工单号

**Contract（契约）**：
一个仓库对外提供的接口描述，写在这个仓库里；哪个仓库都可以有，也可以没有。用它的仓库通过 contract 边依赖它。
_Avoid_: 接口文档、API 定义

**Contract SHA（契约 SHA）**：
契约票合并后集成分支的 head；下游票只使用这个提交上的契约。

**Contract copy（契约副本）**：
使用方仓库里提交的一份别的仓库的契约，生成的 client 以它为准。它必须和这个仓库的票所用的 Contract SHA 上的契约一字不差；没有 contract 入边的票不许改它。
_Avoid_: 契约快照、本地契约

**Tracker doc（tracker 文档）**：
规划仓库里告诉 matt skills 去哪里、怎么发布内容的文档：Spec 和 Ticket 发布到平台。路径是 `.afk/issue-tracker.md`。由平台按项目和仓库生成（第一行写平台版本、skills SHA、项目和仓库），不手改。只放在每台规划机器上那份规划仓库的 checkout 里，不提交、不随接入改动进仓库；执行票时用不到它。
_Avoid_: tracker 配置、issue-tracker 模板

**Skills SHA（skills SHA）**：
平台固定使用的 [mattpocock/skills](https://github.com/mattpocock/skills) commit，即 `skills/upstream/` 钉住的那次提交。常量 `SKILLS_SHA`（`packages/shared/src/skills-sha.ts`）是它唯一的写法，别处只引用。worker 启动时把沙箱四个 skill 写到 `$AFK_HOME/skills/<内容哈希>/` 再挂载。Run 记下 `SKILLS_SHA`；这四个 skill 有 `local/` 适配时记 `<SKILLS_SHA>+<内容哈希前 8 位>`。

**Adaptation（适配）**：
平台对某个上游 skill 文件的改动，放在 `skills/local/`，每条写明原因，同步上游时三方合并。
_Avoid_: fork、patch

## 执行

**Run（运行）**：
一次 agent 运行或一次确定性步骤的尝试记录，每次尝试新增一条，不覆盖。
_Avoid_: 执行、任务

**Run prompt（运行提示词）**：
一次 agent Run 里 agent 实际收到的全文。门禁和合并没有。
_Avoid_: 提示、system prompt

**Structured output（结构化输出）**：
一次 agent Run 结束时记下的 JSON 结果。不合法时记下当时的原始内容，该次结果为 `invalid-output`。
_Avoid_: 输出、结果

**Decision（决定）**：
一次会改代码的 agent Run 里，agent 自己做的取舍，写在结构化输出里。票不因此停下：AFK 是不等人，不是不告诉人。每条有一个类型：`choice`（可撤回的小事）、`conflict`（票、需求、契约、现有代码对不上，选了一边）、`known-gap`（知道没做、或做了但有问题）、`deferred`（留给别的票）、`workaround`（绕过仓库或环境的问题）。契约没写到的、票和 User Story 写法不同的，都是 `conflict`，不是停下的理由；只有缺做下去必需的东西、要改没批准的保护路径、契约非改不可时才停下。
_Avoid_: uncertainty、不确定点（旧字段名）、Implementation Decisions（那是 Spec 正文里规划时写下的节）、待确认的决定（不是待处理队列里的新类别）

**Ruling（结论）**：
Spec 轴对一条 `conflict` 或 `known-gap` 的判定：允许这样做、必须改、或必须人来定。票级和需求级各判一次；有这类决定却缺结论，该次审查为 `invalid-output`。必须人来定的不挡流程、不叫人，和没被做掉的 `deferred` 一起，在开 PR 时列在验收包和 PR 描述的最前面，由人在合并时定。Rework 记下的 `conflict` / `known-gap` 不经裁定，直接作为待人定的事列进验收包（ADR 0012）。
_Avoid_: 裁决、批注

**Decision log（决策日志）**：
一张票之前各阶段的 Decision 和 Ruling，加上同一需求里已经 done 的票的 Decision；收尾时是整个需求的。每个 agent 阶段都读得到。要推翻其中一条，就新写一条 `conflict`，写明推翻的是哪条。
_Avoid_: decisions.json、上下文

**Overlay（覆盖层）**：
平台叠在 matt skill 之上的规则，让 skill 原样在无人值守的 Run 里跑：替 skill 回答它本来要问人的问题，并加上平台的约束。和它对应的 Skills SHA 绑定。
_Avoid_: 补丁、包装 prompt、fork

**Integration branch（集成分支）**：
一个 Spec 在一个 Repo 里的分支 `spec/<id>/<slug>`（`<id>` 是数据库的标识，六位十六进制；标识出现之前建的 spec 是 `spec/<slug>`），票合并到这里，最后以 PR 的形式合进 main。票的分支是 `agent/<id>/T-<n>`，总览修复的是 `agent/<id>/S-<n>-final`，修改要求的 Rework 是 `agent/<id>/S-<n>-rework-<k>`。
_Avoid_: 特性分支、feature branch

**Update-branch（更新集成分支）**：
main 前进后，把 main 合进一个 Spec 的集成分支，门禁通过才前移；合不进去或门禁不过、agent 一次修复后仍不行，Spec 就暂停，等人处理。只更新还在开发的 Spec；人正在验收的，只在它的 PR 与 main 冲突时才更新。
_Avoid_: rebase、同步分支

**Potential conflict（潜在冲突）**：
同一 Repo 里两个 Spec 的集成分支试合并会冲突：只是提示，不挡任何事；先合进 main 的一方不受影响，后合并的一方在 Update-branch 时处理。任一方合并或取消、或再试合并不冲突时就消失。
_Avoid_: 合并冲突（那是已经发生的）、冲突告警

**Lock key（互斥键）**：
作业上的一个可空标签；带相同键的作业领取时互斥，持有期等于租约期。集成分支锁就是以“仓库:集成分支”为键的互斥键。
_Avoid_: 分布式锁、advisory lock

**Slot（槽位）**：
Worker 上一次任务独占的一次性 clone，沙箱只挂它，不挂主 clone；任务结束即删（失败的保留到下次占用）。
_Avoid_: 工作区、沙箱目录

**Drain（排空）**：
正在跑的 worker 收到 SIGUSR2 后不再领新作业，手上的跑完、交完结果后以 0 退出。`scripts/restart.sh worker` 用它做滚动重启；被排空退出不算崩溃。不是 `plat drain`：那是 `docs/platform-evolution.md` 里尚未实现的「升级不停工」CLI（worker 报协议版本、只领兼容的作业）。
_Avoid_: plat drain（未做的协议升级命令）、排干

**Gate（门禁）**：
在不信任 agent 的前提下判断一次改动能否接受的确定性检查。
_Avoid_: CI、检查

**Baseline gate（基线门禁）**：
需求确认后（若有规划提交则在它做成之后）、第一张票开工前，在集成分支裁切点（当时的默认分支头）上按仓库跑的门禁。都通过才开工；任一仓库失败则需求暂停（`baseline-gate-failed`），人不改代码也可以「不管它继续」开工。结果单独记，不改变之后票的门禁判定。`plat tickets import --append` 不跑基线门禁。
_Avoid_: 开工门禁、主门禁

**Protected path（保护路径）**：
agent 不允许改动的路径，改了就需要人批准。

**Approved protected path（已批准的保护路径）**：
人在确认拆分时为某张 Ticket 提前批准可以改动的保护路径；Ticket 被阻塞后，也可以在重试前追加；只对这张 Ticket 有效，其余保护路径仍然不许改。
_Avoid_: 白名单、豁免路径

**Approved test removal（已批准删除的测试）**：
门禁按测试名比较：分叉点上有、改动后没有的测试（改名也算）让门禁失败。人批准某张 Ticket 可以去掉的那些测试名，只对这张 Ticket 有效。
_Avoid_: 测试白名单、基准调整

**Blocked reason（blocked 原因码）**：
票进入 blocked 时附带的原因代码，决定人可以采取的处理动作。`branch-moved` 表示运行期间票分支被别人推过了，失败来源是需求本身：票会进入人接手，需求收尾才是 blocked。

**Takeover（人接手）**：
人把一张票从平台手里拿过来自己改：票进入 `taken-over`，正在跑或排队的作业停掉、进行中的 Run 记为 cancelled，调度不再派它、也不占并发名额。不进待处理队列。交回（handback）后平台取远端 tip 接着跑（没有票分支从 implement，有未合并提交从门禁，联调票已在集成分支上且没有新提交从 e2e），不改写人的提交。Takeover 不加 Content version。平台发现票分支被推过时会自动进入人接手（运行中推送被拒，或空闲时 host-sync 看到远端 SHA 与平台上次推送的不同）。
_Avoid_: 暂停票、checkout

**Waiting queue（待处理队列）**：
需要人回来处理的事项的集合：blocked 的 Ticket、卡住的收尾、PR 问题、清理失败、规划 blocked、暂停的 Spec、定位失败的 bug 草稿。不是 Ticket 状态 pending。taken-over 的票不在其中。不是 Review queue。
_Avoid_: pending 队列、待处理项、待确认的决定、待审

**Notification（通知）**：
平台在需要人回来、或流程可以往下走时，发到人眼前的一条短消息。标题是事件类型，正文是显示编号、标题和一句原因，并带对应页面的链接。不是票卡住时页面上那份结构化说明，也不是验收包。
_Avoid_: 推送、提醒

**Finding（意见）**：
review 意见或门禁失败，以及它的处理结果。review 意见分「必须修」（交给 fix 阶段处理）、「建议」（写进验收包；需求级 Standards 轴的建议可能被 Tidy 处理）和「拿不准」（审查写下但没下结论的疑点；收尾 Spec 轴判 `resolved` 的折叠为「已解决的疑点」，其余写进验收包由人看）。处理结果 `fixed` 只表示 fix 阶段结束且报 done、门禁通过，`refactored` 只表示 Tidy 说它处理了、并且已经合并，两者都不表示已有人或复审验证过。`approved`（人已批准）只表示人看过 Recheck 的结论后放行，不表示问题被修了。`resolved`（审查确认已解决）只表示收尾 Spec 轴确认这条票级疑点在集成分支的代码里已经不成问题。审查只跑一次；门禁不过时被丢掉的那次不算。之后的改动只经过 Recheck。人审意见不是 review 意见，不进 Finding 的处理结果。
_Avoid_: 评论、issue

**Tidy（整理）**：
需求收尾时按需求级 Standards 轴的建议做的一次不改变行为的整理，在 final-fix 之后、开 PR 之前。不改已有测试和配置；任何一步失败都丢掉这次整理、照原样收尾，不叫人。
_Avoid_: 重构阶段、refactor、cleanup

**Recheck（复查）**：
审查之后的修复、Rework 或 Update-branch 删改了已有测试、或改了测试和构建配置时，合并前那次只看这次改动的 Spec 轴，只问有没有改变已有行为或放松检查。由确定性检查触发，没命中就不跑。不是 pass 就叫人批准这次改动，不派 fix。Update-branch 和 merge-fix 时，这次改动从自动合并结果算起，合进来的默认分支或集成分支自己的改动不算；解冲突时删改任何一边已有的测试行仍算。review-fix、final-fix、final-tidy、rework 仍从运行前的分支头算。
_Avoid_: 二次审查、re-review

**Review axis（审查轴）**：
审查的两个互相独立的角度：Standards（是否符合仓库写明的规范）和 Spec（是否做了票或需求要求的事）。每条 review 意见属于一轴，两轴分开记，不跨轴排名。
_Avoid_: 维度、审查类型

**Link（追溯链接）**：
commit 与 Ticket、Spec、PR 之间的对应关系。bug 类型的 Spec 是其中的 Spec，不是另一种实体。
_Avoid_: 缺陷、追溯表、关联

**Acceptance pack（验收包）**：
Spec 收尾时给人看的简报，人据此决定是否合并。出现在平台上，并写入各仓库 PR 的描述（该仓库那一节，外加合并顺序和联调）。
_Avoid_: 报告、总结

**Review comment（人审意见）**：
人在控制塔审查页写下的一条意见，属于一个 PR，钉在某个审查版本的一行、几行、一个文件或整个 PR 上。由 Rework 处理；不是 Finding。
_Avoid_: 评论（托管上的评论是另一回事）、review 意见（那是 Finding）

**Change request（修改要求）**：
人一次提交的一组人审意见，每个有意见的仓库因此跑一次 Rework。同一需求可以有多次，按顺序编号。
_Avoid_: 返工单、打回

**Rework（返工运行）**：
按一次修改要求改一个仓库集成分支的收尾步骤。不是 Ticket，也不是需求状态 reworking。
_Avoid_: 返工票、re-fix

**Review revision（审查版本）**：
平台为 PR 的一个 head 提交算出的一份 diff 和逐行归属，不随 PR 再变。已看标记、人审意见和导读都挂在某个审查版本上。

**Review guide（导读）**：
一个审查版本的阅读顺序：按需求、User Story、票的依赖序、收尾和修改要求分节，用平台已有记录说明改动并指向对应 hunk。由记录拼出，不跑 agent。
_Avoid_: walkthrough、总结

**Review queue（待审列表）**：
等人验收、正在返工、或看完等合并的需求。不是 Waiting queue。
_Avoid_: 收件箱、inbox、待处理

**Merge order（合并顺序）**：
一个 Spec 的各仓库 PR 应当按什么先后合进 main：由这个 Spec 里的 contract 边推出，提供契约的仓库先合，使用它的仓库的 PR 在那之前保持 draft；没有契约关系的仓库之间没有顺序。人违反顺序时（先合了还在等别的 PR 的那个）只记录，不阻止：Spec 上标「合并顺序被打破」，状态照常推进，不进 `plat blocked`。
_Avoid_: 发布顺序、上线顺序

**Auto-merge（自动合并）**：
项目合并策略为 `auto-improvement` 时，平台自己把一个 Spec 的 PR 合进默认分支：只对 improvement 类型、只有一个 PR、验收包没有 `needs-human`、没做掉的 `deferred` 和 `host-check`、CI 不是 pending 或 failure、不冲突、PR 上没人评论、平台上也没有已提交人审意见的 Spec，在进入 awaiting-review 30 分钟后做。人在这 30 分钟里在 PR 上写评论、或在平台提交人审意见，就不做，这个需求以后也不再自动合并。默认策略是 `manual`，全部由人合并（ADR 0011）。
_Avoid_: 机器人合并、auto merge（GitHub 的同名功能是另一回事）

## 度量

**Event（事件）**：
平台记下的一件已经发生的事：一次状态变化、人的一次操作，或一项系统状况，带时间、来源和原因码，只追加不修改。度量从事件算。
_Avoid_: 日志、记录、审计

**System condition（系统状况）**：
不是需求或票的状态变化、也不是人的操作，但已经发生、要让人知道的事：磁盘告警、agent 暂停、令牌到期。记成 Event。
_Avoid_: 旁路通知

**Failure source（失败来源）**：
一次失败或 blocked 该算在谁头上：平台、外部服务、agent、需求本身（包括项目自己的门禁、联调和契约配置）。由原因码决定，发生时就定下，不事后改判。网络类失败归外部服务，单独计数和退避。
_Avoid_: 失败类型、责任方

**Lead time（工期）**：
一个 Spec 从确认到最后一个 PR 合并的墙上时间，不含规划。切成互不重叠的四段：agent、门禁、排队、等人；同一时刻按这个先后只归一段，四段加起来等于工期。
_Avoid_: 周期、耗时、交付时间
