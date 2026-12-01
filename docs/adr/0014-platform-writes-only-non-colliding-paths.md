# 平台在规划仓库里只写不重名的文件，不碰原生 skill 的配置

接入之后，原生的 matt skill 要和没接入时一样能用。所以 `plat` 在规划仓库的工作区里只写不重名的路径：`.afk/**` 和 `<agent 目录>/skills/afk-*`。原生 skill 读的文件和配置，平台一个都不碰。git 已经跟踪了其中某个路径时，`plat` 不写，`plat doctor` 标红。`AGENTS.md`、`gates.yaml` 照旧只经 `afk/setup` 分支改。

本篇取代 [ADR 0007](0007-planning-instructions-stay-on-the-planning-machine.md) 里四处：「tracker 文档放在原来的路径」「`## Agent skills` 写进本机规则文件」「已跟踪的照旧更新」「`afk/setup` 里留 `AGENTS.md` 的『无人值守运行』一节」。0007「规划要读的文件只放规划机器、不提交」不变。

## Considered Options

- **同名，加 `plat on/off`**：要备份和还原原生文件，中途改过就冲突；同一个 checkout 里两个会话不能一个用平台一个用原生；忘了切就发错地方；Claude Code 里用户级同名 skill 会盖过平台的。
- **装到用户目录**：仓库里一个文件都没有，但 `/afk-*` 会出现在所有项目里，推翻 #319 的「只装在规划仓库」，还要重新验证各工具的用户级目录。
- **只改 skill 名字，tracker 文档不动**：需求记到哪里由 tracker 文档决定，原生 `/to-spec` 照样会读到平台版。
- **单独的 skills 仓库（fork）**：改一处要动两个仓库、对两次 SHA，守卫测试也跨不过去。平台外的人要单独安装这套 skill 时再考虑。
- **补丁文件（quilt 式）**：上游一挪行补丁就打不上，改起来也不直观；`local/` 放整份文件，直接编辑，三方合并由 git 做。
- **把 `gates.yaml` 搬进平台，仓库里什么都不留**：门禁要跟代码同一个提交走，搬走会让改测试命令和改代码分成两处。它对原生 skill 没有影响。
- **在 `plat sync` 或 `plat setup` 里清旧布局**：两个都会在规划中途被 agent 自己跑。
- **单独的 `plat migrate`**：有旧布局的机器只有一台，`plat leave`、`plat sync`、`plat setup` 三步就够；多一个命令要多一套清单、询问、`--json` 和测试。
- **规划约定留在每个会话都加载的文件里**：那就要继续写 `CLAUDE.local.md` 和 Cursor 规则，原生会话也会读到。换成 `afk-plat` 加 confirm 输出自带规则。
- **所有 skill 都加 `afk-` 前缀**：prototype 这类靠 description 触发，再注册一份，同一段 description 出现两次，原生会话里也可能触发平台那份；关掉自动触发又只能靠人敲。它们也不需要两个版本。
- **附件去掉 front matter 平铺进 `afk-grill-with-docs/`**：要改原文，几个 `afk-*` 也没法共用一份。
- **规划侧靠用户自己装原生 matt**：没装的机器上不会触发，版本也不由平台定。
- **硬分叉，不再跟上游**：不跑同步脚本时，用户升级原生、matt 发新版都不影响 `/afk-*`，和硬分叉一样；要拿上游改进时，硬分叉得自己手工比对。
- **沙箱里也带 diagnosing-bugs**：现有决定是修复阶段不用它（`design.md`「gate-fix、review-fix、final-fix」一条），本篇不动。
- **自动跟随上游**：上游改动会碰到票解析和覆盖层，必须有人看。

## Consequences

- 用哪一套由人敲的命令决定（`/to-spec` 是原生，`/afk-to-spec` 是平台），没有要切换的状态。
- tracker 文档、规划约定和领域说明改放 `.afk/`；人敲的 skill 改名 `afk-*`。`docs/agents/`、`CLAUDE.local.md`、`.cursor/rules/` 和未加前缀的 skill 目录从此是仓库或人自己的文件。
- `afk/setup` 不再写 `AGENTS.md` 的「无人值守运行」一节：覆盖层已经把同样的规则给了每个阶段的 agent；那一节留在 `AGENTS.md` 里会被原生会话读到。怎么跑测试等其余内容照旧由 `afk/setup` 补。
- 已经提交的平台版 tracker 文档和 `## Agent skills`，平台不再照旧更新；要清掉由人跑 `plat leave` 并按它打印的还原命令处理跟踪了的文件。
- 执行阶段仍以覆盖层为主；登记过的适配见 [ADR 0002](0002-afk-runs-execute-matt-skills-under-an-overlay.md)。
