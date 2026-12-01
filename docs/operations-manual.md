# 操作手册：从 grill 到平台实现落地

用在自己的 Mac 上，把一个需求从「想清楚」走到「PR 合并」。两种场景：

- **场景 A**：只改一个后端仓库。
- **场景 B**：前后端各一个仓库，后端出契约，前端按契约实现，再加一张联调票。

先在试点仓库（`afk-pilot-backend`、`afk-pilot-frontend`）上亲自跑一遍，走通再换成自己的仓库。试点仓库的真实验收记录在 `docs/specs/m1-acceptance/`、`docs/specs/m2-acceptance/`，下面的票文件就是照它们改的。

## 0. 谁做什么

```
你（在 agent 里，有人在场）                平台（无人值守）
─────────────────────────────            ──────────────────────────────────
1 /afk-grill-with-docs   把需求问透
2 /afk-to-spec           写 spec，发布 ───────► plat spec create  → S-n（draft）
3 /afk-to-tickets        拆票，发布 ─────────► plat tickets import → T-n，依赖图
4 你读票和告警，plat spec confirm ───────► 调度：每票 implement → 门禁 → review → 合并
                                          全部票 done → 整体 review/fix → 开 PR → 验收包
5 你看验收包，在 GitHub 上合并 PR ◄──────
```

人只在 1~4 和第 5 步出现，外加处理 blocked 的票（第 6 节）。**平台从不替你合并 PR，也不替你 confirm。**

## 1. 一次性准备

### 1.1 启动平台

```sh
cd ~/code/afk-platform
scripts/up.sh            # 第一次会检查并引导补齐缺项；--check 只检查
scripts/restart.sh api   # 只换 API，worker 继续跑手上的作业
scripts/restart.sh web   # 只换页面
scripts/restart.sh worker # 新 worker 立刻接活；旧 worker 收到 SIGUSR2，跑完手上的再退出
```

- 前提：3000、5173 端口空着（旧的 API/worker 要先停）。`restart.sh` 需要已经有一个 `up.sh` 在跑。
- `git pull` 之后直接 `scripts/restart.sh api|web|worker` 即可：依赖和锁文件不一致时脚本会先跑 `pnpm install --frozen-lockfile`。装失败则以非 0 退出、不写重启请求，正在跑的进程一个都不动。
- `restart.sh api` 换 API 之前先跑 `pnpm db:migrate`（用 `up.sh` 的 `DATABASE_URL`），拉下来的新迁移不用手跑。迁移失败则以非 0 退出并打印原因，旧 API 照常在跑；修好后再 `restart.sh api`。`restart.sh worker` 和 `web` 不跑迁移，所以 pull 到新迁移时先 `restart.sh api`，再 `restart.sh worker`。
- `restart.sh worker` 之后，用 `ps` 看旧 worker 是否已退出：`ps -ax -o pid,ppid,command | grep 'src/main.ts'`（worker 的命令行是 `node src/main.ts`，父进程应是这次 `up.sh` 或已退出）。还在跑、父进程是 1 的，是没收到排空信号的孤儿。`up.sh` 日志里出现 `old worker <pid> drained` 这一行，说明旧 worker 已经排空退出。
- 启动后：API `http://127.0.0.1:3000`，页面 `http://127.0.0.1:5173`。终端里 **Ctrl-C 等于关机**：停全部，并放弃正在跑的作业（worker 会先中止手头的 run，最多等 60 秒；再按一次立即全停）。要不丢活地重启，请用 `scripts/restart.sh`，不要 Ctrl-C。
- API 或页面崩溃时，`up.sh` 只把它自动拉起（有退避；60 秒内连续崩溃 5 次就不再拉起），worker 和它手上的作业继续跑。worker 自己崩溃仍然会停掉其余进程；被排空后退出不算崩溃。worker 启动时连不上 API 不算崩溃：它打印一行 `does not answer ... waiting for it`，等 API 起来再开始接活。
- 这个终端要一直开着。平台停了，spec 不会前进，但已有数据都在 Postgres 里，重启后接着做。
- 升级之后、接新需求之前先跑金丝雀（见 [1.5](#15-金丝雀)）。`up.sh` 只提示，不自动跑。

### 1.2 接入一个项目（每个项目一次）

人只做两步，不用选、也不用回答问题：

1. 在规划仓库里运行控制塔首页给出的命令（地址已经写在里面）：

   ```bash
   curl -fsSL http://<平台地址>/setup.sh | sh
   ```

   它先一次查全本机缺什么：当前目录是不是 git 仓库、有没有 git、Node 20+。缺的全部列出来，什么都不改。不缺就做三件事：
   - 把平台的 plat 装进 PATH 里已有的、你能写的、在 home 下的目录（优先 `~/.local/bin`，其次 `~/bin`）。实在没有时，才建 `~/.local/bin`，并往你的 shell 配置里加一行，告诉你加在哪个文件。
   - 运行 `plat connect <地址>`，让 plat 记住平台地址（存在 `$AFK_HOME/plat.json`，默认是 `~/.afk/plat.json`）。plat 找平台地址的顺序是：`--api-url`、`$AFK_API_URL`、记住的地址、默认的 `http://127.0.0.1:3000`。临时连别的平台时用前两个；不带地址运行 `plat connect` 会显示当前用的地址。
   - 运行 `plat sync`，把 `afk-setup`、`afk-grill-with-docs`、`afk-to-spec`、`afk-to-tickets`、`afk-plat` 写进 `.agents/skills/afk-*`，把 tracker 文档、规划约定和附件 skill 写进这个仓库的 `.afk/`。

   全程只连平台，不连 GitHub，不跑 npx。重复运行是安全的。

2. 在 Cursor 或 Claude Code 里打开这个仓库（多仓库项目把各仓库都加进工作区），输入 `/afk-setup`。

**两套命令各管什么。** `/afk-grill-with-docs` → `/afk-to-spec` → `/afk-to-tickets` 把 spec 和票发到平台。原生的 `/grill-with-docs`、`/to-spec`、`/to-tickets` 仍是 matt 的命令，发到代码托管（GitHub Issues 等），和没接入时一样。用哪一套由人敲的命令决定，没有要切换的状态。不在规划（没敲那三个 `/afk-*`）时要看、改、确认或解卡需求和票，用 `/afk-plat`。

**`~/.afk` 和仓库里的 `.afk/` 不是一回事。** `~/.afk`（`$AFK_HOME`，可改）是平台在这台机器上的目录：plat 地址、接入 worktree、过程文件。仓库里的 `.afk/` 是这个仓库的规划文件（tracker 文档、规划约定、附件 skill），只在规划机器的这份 checkout 里，不提交。

**skill 只在规划仓库里，只在这台机器上。**

- plat 自己带着平台的 skill 包（内部库解析后的规划 skill 和 `skills/own/` 的 `afk-setup`、`afk-plat`），人敲的五个写成 `.agents/skills/afk-*`，`.claude/skills/afk-*` 是指向它的链接；agent 自己用的放 `.afk/skills/`。
- 这些路径写进这个仓库的 `.git/info/exclude`（`/.afk/`、`/.agents/skills/afk-*`、`/.claude/skills/afk-*`），`git status` 里看不到，也不会被提交。
- 平台从不往全局装 skill，也不改你全局已有的 skill。以前平台往全局装过的副本，plat 会用一行提示怎么删，不替你删。
- 规划仓库已经跟踪了 `.afk/` 或 `afk-*` 路径的，plat 不覆盖，`plat doctor` 标红，由你决定怎么处理。

**以后平台升级了，规划机器自己跟上，不用人操作：**

- plat 每条命令开始前，会问平台 `GET /version` 的 `platFingerprint`（平台发出的 plat 文件的 sha256）。和自己不同时，下载平台的 plat 替换自己，再用新 plat 重跑同一条命令。
- 新 plat 先把本机带上来：在已经装着 `afk-setup` 的仓库里重写 `afk-*` skill，重新生成规划仓库里 plat 写的 `.afk/` 文件。然后在 stderr 用几行说明改了什么。
- 平台不收旧 plat 发布的东西：`plat spec create`、`plat tickets import`、`plat spec confirm` 带的指纹和平台的不一致时，API 回 409 `plat-outdated`，plat 收到后同样替换自己、重跑命令。从平台仓库 checkout 跑的 plat（`pnpm plat`）带 `dev`，不检查。
- 规划约定（`.afk/planning.md`）让规划 agent 在开始前跑一次 `plat sync`。`plat sync` 和 `plat update` 也都可以手动跑。

Matt 的其他 skill（tdd、diagnosing-bugs、原生的 `setup-matt-pocock-skills` 等）需要的话，自己用 `npx skills@latest add mattpocock/skills` 选着装。这一步要能访问 GitHub，平台不固定它们的版本。原生 skill 和平台的 `/afk-*` 不再抢同一个文件。

这个仓库还是旧布局（同名 skill、`docs/agents/` 里的平台 tracker、`CLAUDE.local.md`）时，规划告一段落后**由人**跑三步：`plat leave`，再 `plat sync`，再 `plat setup`。agent 不要自己跑：`plat sync` / `plat setup` 会在规划中途被调用，那时清旧文件会把正在用的 tracker 和 skill 移走。

`/afk-setup` 自己做完，只在接入的仓库不在工作区里时才会问。它不开 PR：接入改动推到每个仓库的 `afk/setup` 分支，随第一个需求的 PR 进默认分支，你在那时一起审（ADR 0006）。固定步骤都由 `plat setup` 做，agent 只写要读代码才能写的东西：

1. **准备**（`plat setup --with <其他仓库>`，在规划仓库里运行，规划仓库就是运行它的那个仓库）：
   - **一次查全**：Node 20+、git 2.38+、平台能否连上、每个路径是不是带 origin 的 git checkout，以及有仓库在 GitHub 时 `gh` 是否已登录。只在 GitLab 上的项目不需要 `gh`，也不需要 `glab`。缺的全部列出来，每样一行修复命令，什么都不改。
   - **登记**：走 `plat init` 的逻辑，登记项目和仓库，写好规划要读的文件（见下文「登记」），报出每个仓库的托管情况。
   - **清理旧版残留**：旧版 afk-setup 留下的 `<仓库>-afk-setup` worktree 和本地 `afk/setup` 分支，没有未提交改动、提交也都推了的才删，否则保留，各用一行说明。
   - **建 worktree**：origin 的默认分支和 `afk/setup` 上都缺门禁或 `AGENTS.md`、`afk/setup` 合不进默认分支、或者上次的 worktree 还在时，才在你的 checkout 之外给这个仓库建一个临时 worktree：`~/.afk/setup/<规划仓库名>/<仓库名>`，基于远端的 `afk/setup`（没有就基于默认分支）并合入默认分支，detached HEAD，不建本地分支。
2. **补齐**：agent 在每个 worktree 里按 1.3 写缺的 `.sandcastle/gates.yaml`、`AGENTS.md`。联调环境不在这里配，见 1.3 最后一行。
3. **收尾**（`plat setup --finish`）：
   - 每个仓库：提交（提交说明列出加了哪些文件、替换了哪些已有文件），`push origin HEAD:afk/setup`，让平台在真实沙箱里跑一遍门禁。
   - 门禁通过的删掉 worktree，全部通过后 `~/.afk/setup/<规划仓库名>` 也删掉，你的机器上不留东西。没通过的保留 worktree，报告写明位置和卡在哪条命令；agent 修好后再跑 `--finish`，只处理没通过的仓库。沙箱缺工具链时，要由运行平台的人往镜像里加。
   - 最后跑 `plat doctor`：本机缺什么、怎么修，写进控制塔接入入口的「本机」列。

**登记写了哪些文件**（都在 `.afk/`，ADR 0014）：

- tracker 文档 `.afk/issue-tracker.md`。
- 规划约定 `.afk/planning.md`（只有 `/afk-*` 读）。
- `.afk/domain.md`；仓库自己已有 `docs/agents/domain.md` 时读仓库的，不覆盖。
- 附件 skill 在 `.afk/skills/`（grilling、domain-modeling、prototype 等）。

这些路径都在 `.git/info/exclude` 里，`AGENTS.md` 不改。`docs/agents/`、`CLAUDE.local.md`、`.cursor/rules/` 和未加前缀的 skill 目录是仓库或人自己的文件，平台不写。登记还会让 worker 检查每个仓库上的 GitHub App（见 1.3）。

接入完就**在自己的 checkout 里规划**：第 2 节的 `/afk-grill-with-docs` / `/afk-to-spec` / `/afk-to-tickets` / confirm 都在你自己的规划仓库 checkout 里做，哪个分支都行，不用等设置合入。规划要读的文件只在这台机器上：换一台机器规划，在那台机器上也做一遍这两步。项目已经接入时，`plat setup` 只写本机的规划文件，不推送、不跑门禁检查，报告只有一行「本机已就绪」。

**以后多了仓库不用再跑**：把它加进工作区，规划时票用到它，`plat tickets import` 会说它不属于项目。这时规划的 agent 自己用 afk-setup（`plat setup --with <新仓库>`）接入它，在本机重写 tracker 文档，再接着导入。你只会看到一行「已接入 X，门禁检查：…」，不用合并什么。平台升级或 `plat` 提示 follow `.agents/skills/afk-setup/SKILL.md` 时，agent 同样会自己跑。逐条登记和改设置的命令见附录 D（`plat init`、`plat repo check` 也可以自己在终端跑）。

### 1.3 每个仓库要满足的条件

| 条件                                                                                                                                     | 怎么满足、怎么检查                                                                                                                                                                                                                                                                                                                                                         |
| ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 托管：GitHub App 已装到这个仓库并有 Contents 写、Pull requests 写、Issues 写、Checks 读、Commit statuses 读；GitLab 上令牌用户是项目成员 | 开 PR / MR、转 ready、删分支、在平台开出的 PR 上写人审意见汇总评论都靠它。`plat init` 每次都让持有凭据的 worker 检查一遍，之后每天再查；没装、权限不够或不是成员时给出修复说明。令牌用户能直推默认分支、Developers 能合并，M3 只提示。剩 30 天到期时页面和 macOS 通知提醒一次。                                                                                            |
| 默认分支是远端 HEAD 所指的分支（常见是 `main`），代码推到了远端                                                                          | 平台只 clone 远端。规划时改的文件是例外：**不用提交也不用推**，`plat spec confirm` 列出本地改动由人选哪些交给平台（见第 1 步、第 4 步）。                                                                                                                                                                                                                                  |
| `.sandcastle/gates.yaml`                                                                                                                 | 门禁：`setup` 加若干条命令（typecheck、test、lint……），其中一条写 JUnit 并在 `junit` 里给出路径。`plat repo check <仓库名> --branch <分支>` 让平台在沙箱里对推上去的分支跑一遍，打印哪条失败和输出结尾。格式见 `skills/own/afk-setup/gates.md`。                                                                                                                               |
| `AGENTS.md` / 编码规范                                                                                                                   | 无人值守的 agent 会读它，前后端仓库都要有。要写明怎么跑测试、怎么跑单个测试文件，以及仓库已有的规范文档。不要补一节告诉原生会话遇到只有人能定的事该怎么做：覆盖层已经有同样的规则。已经合进默认分支的那一节不动。                                                                                                                                                                                                                                        |
| （场景 B 的前端）契约副本                                                                                                                | 前端有 `contract/openapi.yaml`，并由它生成 client（试点是 `src/api/schema.d.ts`）；票里写 `contract:` 时，平台会把后端契约送到前端票，agent 要把副本更新成一致。                                                                                                                                                                                                           |
| （有联调票时）联调环境                                                                                                                   | 不在接入时配：需求要联调时，`/afk-to-tickets` 按 tracker 文档的「Integration tickets」把缺的东西拆成票，放在同一个需求里（被依赖的仓库加 `.sandcastle/integration/compose.yaml`、`seed-<仓库名>` 种子服务；e2e 所在仓库加**它已经在跑的**联调命令，把 JUnit 写到 `reports/e2e-junit.xml`）。不是每个仓库都要 `npm run e2e`。`plat tickets import` 发现缺了又没有票补时会警告。 |

沙箱镜像不是仓库的条件：所有仓库的票都在平台的同一个镜像里跑（平台仓库的 `.sandcastle/Dockerfile`：Node 22、npm、pnpm、PostgreSQL、Playwright Chromium，Cursor CLI 版本锁在 `ARG CURSOR_CLI_VERSION`）。仓库需要镜像里没有的工具链时，`plat repo check` 会失败在那条命令上，要由运行平台的人往镜像里加。

构建和换版本（在跑 worker 的那台 Mac 上，Docker Desktop 开着）：

```sh
scripts/check-sandbox-image.sh          # 无人值守：构建、核对工具链、跑本仓库门禁、试点前端门禁和联调 e2e
# 或
scripts/verify-sandbox-image.sh         # 逐步确认的同一套检查
```

默认打标签 `sandcastle:afk-platform`（worker 不设 `AFK_SANDBOX_IMAGE` 时用这个）。换 Cursor CLI 或 Playwright 时改 Dockerfile 里对应的 `ARG`，再跑一次上面的脚本；`PLAYWRIGHT_VERSION` 要和试点前端 `package.json` 的 `@playwright/test` 一致。沙箱里没有 Docker：试点前端的 shop e2e 由检查脚本在宿主机起联调后端，再把容器加入那张网络（`BACKEND_URL=http://backend:8080`）。

本仓库门禁的 `portability` 命令在旧镜像上只做静态检查（兼容重跑打印 `macos-compat: skipped`）。重建镜像（`scripts/check-sandbox-image.sh`）之后才会用 BSD awk 做兼容重跑。重建后先在这台 Mac 上手动跑一次 `scripts/check-portability.sh`：有失败就单独开一个小需求修，不要等到下一个不相干的需求的 gate-fix。

### 1.4 tracker 文档是什么

原生的 `/to-spec`、`/to-tickets` 默认往 GitHub Issues 写。规划仓库里的 `.afk/issue-tracker.md` 只给 `/afk-*` 读，让它们改成写平台。它只在每台规划机器上的那份 checkout 里，不提交，执行票时用不到；`plat init`（由 `/afk-setup` 调用）生成它（单独生成用 `plat tracker-doc --project <P> --repo <名字> > .afk/issue-tracker.md`，只打印、不写文件）。

- 文档第一行是版本标记（平台版本、skills SHA、项目和仓库）；平台版本只写在仓库根 `package.json` 的 `version`，改了平台、想让规划过的人知道时手动加一，文档是否过期则看整份比对。这份只留平台部分：spec 和票用 `plat`。原生 skill 仍读仓库自己的 tracker，平台不改那份。多个仓库且登记了契约路径时，平台这份会自带跨仓库的规则，不用再手工补。
- 之后每次 `plat spec create` 和 `plat tickets import` 都会检查两件事，只告警，不改变命令的结果和退出码：规划仓库里的 `.afk/issue-tracker.md` 和现在重新生成的结果是否整份一致（模板更新、项目配置改了、有人手改过都会发现），以及规划仓库里的 `afk-setup` 和各个 `afk-*` 规划 skill 是否是平台的版本（只看规划仓库里的 `.agents/skills/afk-*`、`.claude/skills/afk-*`、`.afk/skills/`，用户级的不算）。告警里会写出更新命令 `plat sync`。

### 1.5 金丝雀

升级平台或刚 `up.sh` 起来之后，接新需求前跑一次：

```sh
scripts/canary.sh --project <id>
```

在平台仓库的 checkout 里跑（规划仓库也是它时最省事）。项目编号 `--project` 必填；API 地址用 `--api-url`，省略则和其它 `plat` 命令一样走 `$AFK_API_URL` 或 `plat connect` 记住的地址。

脚本只用 `plat --json`：建一个 improvement 需求，导入 `docs/canary/` 里那张固定的票（每次只把一个带日期时间的字符串写进票正文，agent 去改 `docs/canary/stamp.txt`），`confirm`，然后轮询。默认在票全部 `done` 后取消，收尾还没开 PR。需要把收尾也验一遍时加 `--through-final`，等到 `awaiting-review` 再取消。

停下后逐项打印三项检查，任一项 `fail` 都以非零退出：

| 检查          | 含义                                                                   |
| ------------- | ---------------------------------------------------------------------- |
| `token usage` | 这次 Run 上记下了 token 用量（`tokenUsage` / 需求上的 `usageByStage`） |
| `decisions`   | implement 的结构化输出里有 `decisions` 数组（可以为空，但字段必须在）  |
| `test names`  | 门禁结果里有用例名（`gateResults.testCases`）                          |

票 `blocked` 或需求 `paused` 时打印原因码，取消需求，以非零退出。取消后按需求的清理作业状态等待（默认最多 10 分钟，`CANARY_CLEANUP_SECONDS`），完成后再用 `git ls-remote` 确认没有这个需求自己的需求分支和票分支，也没有开着的 PR；别的需求的 `spec/*`、`agent/*` 分支不算残留。超过上限仍有残留就打印 `leftover:` 并以非零退出。

### 1.6 退出

不想在这台机器上继续规划这个仓库时，在规划仓库里跑：

```sh
plat leave
```

它先列出要删的本机文件（skill、tracker 文档、种子、本机规则、exclude 行、没有自己改动的接入 worktree），终端里问一次。`--yes` 不问。删掉的文件移到 `~/.afk/removed/<规划仓库>/<时间>/`（`$AFK_HOME` 不是默认值时在那下面）。没有终端又没有 `--yes` 时只列清单，什么都不改。

不碰 plat 自己、平台地址、平台上的项目登记、仓库里已提交的 `AGENTS.md` 和 `.sandcastle/gates.yaml`。origin 上的 `afk/setup` 只报告删除命令，不替你删。平台连不上也能清本机，没结束的需求一项写「查不到」。

再接入：`plat sync`，然后 `/afk-setup`（或 `plat setup`）。从旧布局换成新布局也是这三步，且**由人跑**：先 `plat leave` 清旧的，再 `plat sync` 写 `afk-*`，再 `plat setup` 按 origin 找回项目、写 `.afk/`。

## 2. 场景 A：只有后端

### 第 1 步 grill（想清楚）

在你自己的后端仓库（规划仓库）checkout 里打开 agent（见 1.2），运行：

```
/afk-grill-with-docs
```

它会反复追问，并在过程中改规划仓库里的文件（通常是 `GLOSSARY.md`、ADR、设计文档和 spec 设计稿，不限路径）。**这些改动不用提交、也不用推送**，就留在工作区里：第 4 步 `plat spec confirm` 会列出规划仓库里所有本地改动，由你选哪些交给平台；平台在任何票开工前把选中的提交到这个需求的集成分支上，跟代码在同一个 PR 里进 `main`（ADR 0005、ADR 0013）。同一需求里其他仓库的票在 `/context/domain/` 读到术语表和 ADR。to-spec / to-tickets 的过程文件写到仓库外（`~/.afk/planning/<spec>/`），不进 git。

### 第 2 步 to-spec（发布 spec）

```
/afk-to-spec
```

- 不会再采访你，只汇总刚才的对话；**它会让你确认「测试 seams」**，认真看：无人值守的 agent 不能再问你，seams 在这里定死。
- 发布时它调用 `plat spec create`，打印 `S-n`。spec 缺了 to-spec 模板的某一节、或节名被改，以及 `## Testing Decisions` 里既无 `seam`/`seams` 也无「缝」时，会在 stderr 告警（不拒绝，正文照存，只统一换行符和末尾换行）。标题没有英文单词时必须带 `--slug <english-slug>`（中文标题生成不了 slug）。
- **参考仓库**：规划时读过、spec 里说要「一致」「照着做」的工作区仓库，用 `--ref` 带上（可多次；本地目录、克隆地址或项目里的仓库名）。不用先 `plat repo add`。`plat spec create` / `edit` / `show` 会列出参考仓库（没有就写「参考仓库：无」）。正文反引号里写了已登记仓库名或工作区兄弟目录名、却没带上时，只提醒并给出 `plat spec edit S-n --ref …`，不改退出码。本地 HEAD 不是 origin 默认分支头（有未推送的提交）时也会提醒一句：agent 看到的是 origin 上的版本。
- spec 此时是 draft，什么都还没开始跑。

### 第 3 步 to-tickets（拆票并导入）

```
/afk-to-tickets S-n
```

- 它给出编号的票清单，让你检查**粒度**和**依赖边**；确认前不会发布。
- 然后让 to-tickets 把票写成一个目录，一张票一个 `.md` 文件（格式见附录 A），并执行 `plat tickets import S-n <目录>`。导入要么全成功要么全不写，**一次列出全部问题**。**每个 draft spec 只能导入一次**，导入后要加票用 `--append`（第 6 节）。

### 第 4 步 读票、confirm

```sh
plat spec show S-n          # spec 正文、票、依赖边、导入告警
```

对着看四件事：

1. 每张票的验收标准是否能用 HTTP 或公开接口的测试验证（验收包只在门禁 JUnit 里有对应测试且通过时才标 `verified`）。
2. **模块重叠告警**：两张没有依赖关系的票改同一批文件。有意的话在票里写明，否则加 `blocked_by`。
3. 触碰保护路径（契约、`.github/**`）的票有没有写 `protected_paths_ok`。
4. 依赖图没有环、没有多余的串行。

确认没问题，在**规划仓库**里 confirm（to-tickets 问「开工吗？」你答「是」时，它就在规划仓库里跑这一条）：

```sh
plat spec confirm S-n       # 从这一刻起开始实现
```

- 它用 `git ls-remote` 读每个参考仓库默认分支的 SHA，作为 `refPins` 发给平台，整个需求都钉在这个版本。登记的地址读不了时（比如 https 凭据在钥匙串里，远程 shell 打不开），会去规划仓库旁边找同一个仓库的 checkout，用它自己的 origin（常是 ssh）读远端；两条都读不了才报错，并写出是哪个仓库。之后要换版本或补漏：`plat spec edit S-n --ref <x>` 增加、`--remove-ref <名字>` 去掉、`--refresh [名字]` 重新钉（省略名字则全部刷新）。已确认的需求增加或刷新时 CLI 会带上 SHA。
- 它列出规划仓库里相对远端默认分支的全部本地改动（没提交的、新建未忽略的、提交了没推送的、删除的；仓库里的 `.afk/` 不在清单里）。有改动时要用 `--send <路径>` 交给平台、`--keep-local <路径>` 留在本机（可给目录、可重复），或 `--send-all` / `--keep-local-all` 处理其余没提到的。有改动又没选时拒绝，列出没覆盖到的文件，什么都不发、不收走。例如：

  ```sh
  plat spec confirm S-n --send GLOSSARY.md --send docs/adr --send docs/design.md --keep-local src/foo.ts
  ```

  补丁只含选中的文件。平台收下后，plat 把选中文件里没提交的改动从 checkout 里收走：新建的删掉，改过的还原成 HEAD 的样子，不用 stash；已经提交的和没选中的不动。补丁备份在仓库外的 `~/.afk/planning/S-n/`。这样 PR 合并后 `git pull` 不会和它冲突。confirm 被拒时什么都不收走。需求合入或取消后，下一条 plat 命令会顺手删掉这个备份目录。选中的文件名像密钥（`.env`、`.env.*`、`*.pem`、`*.key`、`id_rsa*`、`*.p12`）时会被拒绝，提示加进 `.gitignore` 或改用 `--keep-local`。

- 平台先做**规划提交**：把补丁三方合并到规划仓库的设置提交（没有 `afk/setup` 要叠时就是默认分支的最新提交）上，作为集成分支的开头；做好之前一张票都不开工。规划仓库里没有这个需求的票时，收尾会给它单独开一个只有文档的 PR。
- 在页面上确认、或在规划仓库以外的地方 confirm，请求不带补丁：导入时记下有本地改动则返回 409 并列出文件，说明去规划仓库里运行 `plat spec confirm`。人确实不要这些改动时，CLI 用 `plat spec confirm --leave-planning-changes`，页面用确认按钮旁的「不带这些改动，照样确认」；规划提交是默认分支当时的最新提交，验收包和 PR 描述注明未带上的文件。在项目的另一个仓库里 confirm 会被拒绝。规划仓库认不出时会说明没有带任何本地改动。
- 补丁超过 1 MB 会被拒绝。

### 第 5 步 等待和验收

- 页面 `http://127.0.0.1:5173` 先看工作台（等你处理 / 正在运行 / 等你验收入口 / 最近完成），验收入口是侧栏「待审」（`/review`，快捷键 `g r`）；终端里 `plat spec show S-n`。票卡住时本机也会发一条 macOS 通知（点开打不开页面，去待处理或通知里的链接）。
- **票级审查 needs-human**：票级 Spec 轴给出 `needs-human` 时，平台记一条事件并发一条飞书通知（按项目群；没有飞书则本机通知）。写明哪张票、哪条 Decision（id 和原文摘要）、Run 编号。你可以趁需求还在跑时 `plat tickets import --append` 追加票、`plat spec edit --ref` 补参考仓库、`plat ticket retry` 写重试说明，也可以不理，留到合并时再定。同一个需求 5 分钟内的几条合成一条，按票列出。这条通知不改需求和票的状态，不进待处理，不需要回复；不理它也不影响流程。需求级（final-review）的 `needs-human` 不另发，开 PR 时验收包里会列。
- 全部票 done 后平台做整体 review 和修复，然后开 PR（`spec/<id>/<slug>` → `main`），并生成验收包（`plat spec show S-n` 里能看）。
- **你**在控制塔待审列表和审查页看导读与 diff，满意后到 GitHub / GitLab 上合并 PR（或等自动合并）。合并后平台自动清理分支，spec 变 `merged`。有意见就在审查页提交修改要求，不要只在托管上写评论。
- 验收包或 PR 描述「合并前要你定的」里如果有宿主机检查（`host-check`，文字是「在宿主机上跑：…」）：在这台 Mac 上跑那条命令，通过后再**手动**合并该 PR。有宿主机检查时平台不会自动合并。
- **早报**：北京时间每天 9 点之后，平台给每个还有待合并或返工中需求的项目发一条（飞书群，没有则本机通知），文末链到控制塔 `/review`。包含 awaiting-review、partially-merged、reworking，以及曾经进入过 awaiting-review、此刻在 finalizing 的需求（追加后的第二次收尾、修改要求的 Rework）；第一次收尾还没验收过的不算。「开出」是这个需求的 PR 真实开出多久（先看进入 awaiting-review 的时间，没有就用最早那条 PR 的创建时间；1 小时内按分钟、48 小时内按小时、之后按天）。行尾「已等 N 天，合并或取消」表示已经超过 7 天，该合并或关掉需求；「PR 已全部关闭，可以取消需求」表示这个需求的 PR 都已经关掉、没有还开着或已合并的，可以用 `plat spec cancel S-n`。

## 3. 场景 B：前后端各一个

和场景 A 的区别只有四点。

1. **规划在哪里**：skills 仍在后端仓库里跑（契约在这里，tracker 文档也在这里）。后端 agent 看不到前端代码，所以：grill 时把前端的目录结构、技术栈、API client 的生成方式讲给它，或者把前端仓库也加进同一个 agent 工作区（Cursor 多根工作区 / Claude Code 的 `--add-dir`）让它能读——这是我的建议，仓库文档没有明说，你试一下哪种可用。`to-spec` 里要把**共享的名字、字段、接口形状**写死，否则前后端会各起各的名。
2. **票的写法**（附录 B，照 `docs/specs/m2-acceptance/tickets/`）：

   ```
   contract(后端) ──blocks──► be-impl(后端) ──────────┐
        │                                              ▼
        └──contract（跨仓库）──► fe-impl(前端) ─────► e2e(前端, environment:[后端])
   ```

   - 契约票 `type: contract`，只改契约文件，必须写 `protected_paths_ok`。
   - 前端票用 `contract: <契约票 key>` 引用契约（**跨仓库的契约边**）：平台把契约合并时的版本（契约 SHA）送给前端 agent。
   - 前端若还想只读参考后端代码，加 `refs: [backend]`。
   - 联调票 `type: integration`，写在使用方（前端）仓库，`environment: [backend]`，`blocked_by` 两边的实现票。

3. **联调**：联调票合并后，平台会在全新的联调环境里跑 `npm run e2e`；失败时 agent 诊断出错的仓库，平台**自动**建修复票，修好后重跑，最多 2 轮，之后 blocked（`integration-loop-exceeded`，或 `integration-unknown-side`）。
4. **合并顺序**：PR 会同时开，但**用别人契约的仓库（前端）的 PR 先开成 draft**。你先合并后端 PR，平台看到后自动把前端 PR 转 ready，你再合并前端。`plat spec show` 按合并顺序列出各 PR、draft/ready 和在等什么。状态从 `partially-merged` 到 `merged`。

   > 转 ready 失败（GitHub 权限不够）时会进 `plat blocked`，你在 GitHub 上手动转 ready，下一轮检查自会记下。

## 4. 亲自走一遍：演练清单

按下面的顺序做。**每一步都要看到预期结果才往下走。**

| #   | 做什么                                                           | 预期                                                                                                                                                                  |
| --- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `scripts/up.sh --check`，然后 `scripts/up.sh`                    | 全部 `[ok]`；API 和页面起来；页面能打开                                                                                                                               |
| 2   | 1.2 在 Cursor 里 `/afk-setup`（场景 B 工作区里放前后端两个仓库） | 清单里各仓库的名字、地址、契约路径都对；每个仓库「the GitHub App can work here」；`plat repo check` 都通过                                                            |
| 3   | 确认 `/afk-setup` 推了各仓库的 `afk/setup`、没有开 PR            | 各仓库 GitHub 上有 `afk/setup` 分支，里面有 `.sandcastle/gates.yaml`、`AGENTS.md`，规划仓库的 tracker 文档不在里面（它只在本机，`git status` 是干净的）；默认分支没变 |
| 4   | **场景 A**，选一个小需求（一个字段、一个接口）                   | 见下                                                                                                                                                                  |
| 5   | **场景 B**，选一个前后端各改一点的小需求                         | 见下                                                                                                                                                                  |

**场景 A 的通过标准**

- `/afk-to-spec` 发布后 `plat spec show S-n` 能看到 spec；导入后看到全部票和依赖边。
- confirm 后，页面上第一批没有依赖的票开始跑，不需要你干预。
- 每张票最终 `done`；开出 PR；验收包里验收标准大多数是 `verified`。
- 你合并 PR 后 spec 变 `merged`。

**场景 B 的额外标准**

- 前端票拿到了契约（`/context/contract/...`），契约副本检查通过。
- 联调票的 e2e 通过（或失败后自动建修复票并修好）。
- 前端 PR 先是 draft，后端合并后变 ready，前端合并后 spec 变 `merged`。

**演练的两个提醒**

- 演练会在目标仓库上开**真实 PR**。想看到「开 PR 之前」就停：在票全部 done、还没收尾前 `plat spec cancel S-n`。已有 PR 被合并的 spec 取消不了。
- 演练中遇到真实的 blocked，就按第 6 节处理一次；一次都没遇到，也先读一遍 `plat blocked` 的输出，知道它长什么样。

**演练全部通过后再正式使用。** 正式使用前再确认一次第 7 节的清单。

## 5. 看进度

| 想知道                                   | 命令                                                                                        |
| ---------------------------------------- | ------------------------------------------------------------------------------------------- |
| 一个 spec 的全貌（票、状态、PR、验收包） | `plat spec show S-n`                                                                        |
| 一张票的内容                             | `plat ticket view T-n`（旧版本：`--version 1`）                                             |
| **有什么在等我**                         | `plat blocked`（blocked 的票和原因简报、paused 的 spec、被关掉或读不出的 PR、清理没做完的） |
| 某次 run 的日志                          | `plat run logs R-n`                                                                         |
| 图形化                                   | 页面 `http://127.0.0.1:5173`：工作台、需求（流程条和五个嵌套页）、待处理、独立 Run          |

日志目录：API 的 run 日志在 `~/.afk/logs/<实例 id>/`；worker 的沙箱原始日志在 `~/.afk/sandbox-logs/`（含未脱敏的流，别拿去分享）。

门禁的依赖缓存在 `~/.afk/cache/deps/<仓库>/`（pnpm store、npm、Go、Gradle、pip 的下载），每个仓库一份，只挂进门禁沙箱，agent 沙箱看不到。占地方了可以整个删掉，下一次门禁会重新下载。

## 6. 处理卡住的情况

先 `plat blocked`，看原因，再选动作：

| 情况                                                                 | 做法                                                                                                                                                                                                                                                                                         |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 票 blocked，想让它再试一次                                           | `plat ticket retry T-n`（`--mode continue` 接着做 / `--mode restart` 重来；可选 `--note "…"` 只对下一次 Run 有效）。页面待处理和票页也能写这句说明再重试。                                                                                                                                   |
| 门禁发现改了保护路径，且你同意                                       | `plat ticket approve T-n --protected`，再 retry                                                                                                                                                                                                                                              |
| 票需要改某个保护路径但文件里没批准                                   | `plat ticket approve T-n --path <路径>`，再 retry                                                                                                                                                                                                                                            |
| 票的描述有问题                                                       | `plat ticket view T-n --md > t.md`，改完 `plat ticket edit T-n --file t.md`（只对 pending / blocked 的票，可改标题、正文、模块、已批准的保护路径，验收标准从正文重新解析；改仓库、类型、依赖要取消后追加）                                                                                   |
| 漏了票或要拆票                                                       | `plat tickets import S-n <目录> --append`（立即生效，可用 `T-n` 引用已有票）；拆票时再 `plat ticket cancel T-n` 旧票                                                                                                                                                                         |
| 不要这张票了                                                         | `plat ticket cancel T-n`（`--cascade` 一并取消下游）                                                                                                                                                                                                                                         |
| spec 暂停（超出 agent 时长）                                         | `plat spec resume S-n`（可给更多时间）                                                                                                                                                                                                                                                       |
| 规划文档合不进默认分支（别人刚改了同一段），或规划提交连续三次没做成 | 在规划仓库里拉最新的默认分支，运行 `plat spec retry-planning S-n`：它用备份把规划文档三方合并放回 checkout，冲突标在文件里；解决后再运行一次同一条命令，重新发送并再次收走；不要这些文档了：`plat spec waive-planning S-n`（照常开工，验收包和 PR 描述注明「规划文档未提交」；备份一并删掉） |
| 整体 review 步骤 blocked                                             | `plat spec retry-final S-n`（也可带 `--note`，出现在这批收尾 Run 上）；联调失败又确认可以放行：`plat spec waive-final S-n`（验收包会注明）                                                                                                                                                   |
| PR 被关掉没合并                                                      | 在 GitHub 上重开；或重做 spec；或 `plat spec cancel S-n`                                                                                                                                                                                                                                     |
| 取消了但分支/PR 没清干净                                             | `plat spec cleanup S-n`                                                                                                                                                                                                                                                                      |
| 整个 spec 不要了                                                     | `plat spec cancel S-n`（没做完的票和作业停掉，随后关 PR、删分支）                                                                                                                                                                                                                            |

### 验收时发现还要补

需求已经开出 PR、还停在 awaiting-review（还没有任何 PR 合并）时，用 `plat tickets import --append <S-n> <目录>`（实际写法是 `plat tickets import <S-n> <目录> --append`）。需求进入返工中：PR 转为 draft，自动合并不再考虑它。新票在原来的集成分支上照常跑；做完后平台从需求级审查重新收尾、更新原 PR 的描述和验收包，再把 PR 转回 ready，需求回到 awaiting-review。已有 PR 合并之后（partially-merged）不能再追加，要另开需求。

## 7. 正式使用前的清单

- [ ] 场景 A、场景 B 各完整走通一次，PR 都合并过。
- [ ] 目标仓库都满足 1.3 的条件（尤其是 `gates.yaml`、`AGENTS.md`、GitHub App 权限）。
- [ ] 这台规划机器上的规划仓库 checkout 里有 `.afk/issue-tracker.md`（本机文件，不在 `main` 上；平台或项目配置变了，`plat` 会提示，再跑一次 `/afk-setup`）。
- [ ] 你知道怎么看 `plat blocked` 并处理（第 6 节练过一次）。
- [ ] 清楚平台当前的边界：**没有认证**，只监听 127.0.0.1；只有一个 worker，同时只跑一个需求；PR 评论返工、页面上追加票/改依赖、多个需求并行都还没有。pending / blocked 的票可以在页面上改正文、带说明重试。
- [ ] **升级平台前先确认没有在跑的作业**（`plat blocked` 和页面上都没有 running 的票）：迁移随重启执行，没跑完的作业重跑时，前后阶段可能读到两种拼法的票正文。
- [ ] 停机方式：Ctrl-C 等于关机，会放弃正在跑的作业（租约到期后重新派发，记这个阶段的一次失败）。要不丢活地重启用 `scripts/restart.sh`。同一阶段累计三次失败（worker 报的和租约过期的合在一起算）票会停下等人，`plat ticket retry` 再给三次。

## 8. 常见问题

| 现象                                                           | 原因和处理                                                                                                                                                                                                                                                                                                    |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `up.sh` 说端口已被占用                                         | 旧的栈还在跑；先停掉旧的，不要同时跑两套（会出现两个 worker 抢同一批槽位）                                                                                                                                                                                                                                    |
| `up.sh` 说缺 `AFK_MODEL` / key                                 | 在终端里运行它会引导补齐；设置保存在 `~/.afk/env`                                                                                                                                                                                                                                                             |
| `plat spec create` 报 slug 错                                  | 中文标题要加 `--slug english-slug`                                                                                                                                                                                                                                                                            |
| 导入报 YAML 解析错                                             | 含 `: ` 或以特殊字符开头的 `title`、`acceptance` 整行加引号；全部加引号最稳                                                                                                                                                                                                                                   |
| 导入被拒：没有契约路径                                         | `plat repo edit <名字> --project <P> --contract-path openapi/openapi.yaml`                                                                                                                                                                                                                                    |
| 导入报 spec 不是 draft                                         | 一个 spec 只能导入一次；追加用 `--append`                                                                                                                                                                                                                                                                     |
| agent 卡在提问                                                 | 说明 spec 里的 seams 没写清；在 spec 里补，或改票的 `body`                                                                                                                                                                                                                                                    |
| 升级后 `pnpm db:migrate` 失败，写着某张票 `cannot be migrated` | 迁移把所有票的正文改写成 issue 模板（Parent / What to build / Acceptance criteria），并核对验收标准能原样解析回来；不能的票会让整个迁移回滚，错误里写明是哪张票和哪个版本。按提示改那张票的旧正文或验收标准（不要有 `## Acceptance criteria`、`## Parent`、`## Blocked by` 小节，代码围栏要成对），再迁移一次 |
| 前后端起了不同的名字 / 并行改了同一文件                        | to-spec 里把共享名字写死；to-tickets 给会改同一文件的票加依赖边                                                                                                                                                                                                                                               |
| 转 ready 失败                                                  | GitHub App 缺 `contents: write`；手动转 ready                                                                                                                                                                                                                                                                 |
| `check-sandbox-image.sh` 退出 1 但输出里已有 `go`/`node` 版本  | 工具链检查通过 ≠ 本仓库 platform gate 全绿（`GATE_RESULT=fail` 常见）。只验证镜像工具链用 `SKIP_PLATFORM_GATE=1 scripts/check-sandbox-image.sh`                                                                                                                                                               |

## 9. 升级 skills SHA

平台从 mattpocock/skills 取的东西都原样放在本仓库的 `skills/` 里，是唯一来源，运行时不再需要 Matt 仓库的 checkout：

| 位置                        | 内容                                                                                          | 谁用                                                                 |
| --------------------------- | --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `skills/upstream/`          | 固定 SHA 的原文（规划 skill、沙箱 skill、附件 skill、种子模板），`VENDORED.md` 记 SHA 和 sha256 | 内部库解析                                                           |
| `skills/local/`             | 改过的文件（今天是 to-spec、to-tickets 里 `/afk-setup`）                                      | 覆盖同路径的 upstream                                                |
| `skills/own/`               | 平台自己的 skill（afk-setup）                                                                 | 规划机器：plat 自带，和解析后的规划 skill 一起写进规划仓库           |
| `$AFK_HOME/skills/<内容哈希>/` | worker 启动时从内部库写出的 implement、tdd、code-review、codebase-design                    | 只读挂进沙箱；滚动重启期间旧 worker 仍挂这份，不受 `git pull` 改动 |

固定的 SHA 只写在 `packages/shared/src/skills-sha.ts`（常量 `SKILLS_SHA`）。**不要手改 `skills/upstream/`**（编辑器的格式化也算）：适配写进 `skills/local/` 并登记原因。平台自己的规划规则写进平台的文件——通用的写进 tracker 文档模板（`packages/cli/templates/`）或 `plat init` 写的规划约定（`.afk/planning.md`，`packages/cli/src/agent-docs.ts`），只对本仓库成立的写进 `CLAUDE.md`。规划机器上人敲的是 `/afk-*`，不是不带前缀的同名命令。

人手动跑一次同步脚本（不进 CI、不定时）：

```sh
node scripts/skills-sync.ts [--to <sha>] [--checkout <mattpocock/skills 目录>] [--check]
```

不给 `--checkout` 就克隆 https://github.com/mattpocock/skills 到临时目录；不给 `--to` 就用上游 `main` 最新。`--check` 只报告哪些适配会冲突、模型可调用 skill 的登记对不对、平台依赖的上游原句还在不在，不写文件。

脚本会先验 `skills/upstream/` 没被手改、`skills/local/` 没有没解决的冲突标记，再列出两个 SHA 之间碰到取用文件的提交，然后重写 `skills/upstream/`、`VENDORED.md` 和 `SKILLS_SHA`，并用 `git merge-file --diff3` 把适配合进 `skills/local/`。覆盖层和 tracker 文档模板首行的 SHA **故意不改**，逼人核对。

升级在**一个提交**里做完下面几步：

1. 跑 `node scripts/skills-sync.ts`（可先 `--check`；`--to` 钉住某次提交，`--checkout` 用已有的 matt 仓库）。
2. 看 `git diff skills/`：matt 改了什么；按需要改覆盖层引用的步骤、tracker 文档模板，以及 `skills/local/` 里三方合并留下的冲突。若适配已被上游吸收，按脚本提示从 `ADAPTED` 去掉那一条。
3. 改覆盖层和 tracker 文档模板首行声明的 SHA，让它和新常量一致。
4. `pnpm check`：`VENDORED.md` 的 SHA 和常量不一致、适配登记对不上、提示词引用的 skill 没在生成的挂载目录里时，守卫测试会失败。

合并后 `git pull`，再 `scripts/restart.sh worker` 即可，不必先手跑 `pnpm install`：依赖变了脚本会先装，新 worker 按内部库重新生成 `$AFK_HOME/skills/<内容哈希>/` 再挂载（旧 worker 排空手上的作业再退出，仍挂着它启动时生成的那份）。装失败时旧进程照常在跑。规划机器不用操作：平台发出的 plat 变了，规划机器上的 plat 下一条命令就替换自己、重装 skill、重写规划文件（见 1.2 节「以后平台升级了」）。沙箱四个 skill 有 `local/` 适配时，Run 的 `skills_sha` 是 `<SKILLS_SHA>+<内容哈希前 8 位>`，没有则仍是 `<SKILLS_SHA>`。

## 附录 A：场景 A 的票目录

票是一个目录，一张票一个 `.md` 文件，文件名（去掉 `.md`）就是票的 key。front matter 放标题和平台字段，后面是 to-tickets 的 issue 模板原文；验收标准只从 `## Acceptance criteria` 读，不另写。`## Parent` 写要导入的 spec。下面用 spec `S-1`。

**`contract.md`**

```markdown
---
title: "契约：订单备注字段"
repo: backend # 1.2 登记的仓库名（plat init 的清单里有）
type: contract
modules: ["openapi/**"]
protected_paths_ok: ["openapi/openapi.yaml"]
---

## Parent

S-1

## What to build

只改契约，不改代码。

## Acceptance criteria

- [ ] openapi.yaml 的 Order 里有可选字符串字段 note，最长 200 个字符
```

**`note-field.md`**

```markdown
---
title: "订单增加备注字段"
repo: backend
type: implementation
modules: ["src/orders/**", "test/**"]
blocked_by: [contract]
contract: contract # 可选：拿到契约票合并时的版本
---

## Parent

S-1

## What to build

按契约实现，不要修改契约文件。

## Acceptance criteria

- [ ] POST /orders 接受可选的 note，超长返回 400
- [ ] 每条验收标准都有对应的 HTTP 测试，已有测试不减少、不跳过
```

不改契约的需求可以不要 `contract` 票，直接写 `implementation` 票。

## 附录 B：场景 B 的票目录

前后端两个仓库，spec 是 `S-2`。`refs` 和 `environment` 也写在 front matter 里。

**`contract.md`**

```markdown
---
title: "契约：取消订单必须带原因"
repo: backend
type: contract
modules: ["openapi/**"]
protected_paths_ok: ["openapi/openapi.yaml"]
---

## Parent

S-2

## What to build

只改契约，不改代码。

## Acceptance criteria

- [ ] POST /orders/{id}/status 的请求体增加可选字段 reason（1 到 200 个字符）；status 为 cancelled 时必须带，否则返回 400
```

**`be-cancel-reason.md`**

```markdown
---
title: "后端：取消订单记录原因"
repo: backend
type: implementation
modules: ["src/orders/**", "test/**"]
blocked_by: [contract]
---

## Parent

S-2

## What to build

按契约实现，不要修改契约文件。

## Acceptance criteria

- [ ] 带 { status: "cancelled", reason } 时成功，状态记录带上 reason
- [ ] 取消但没有 reason 时返回 400
```

**`fe-status-actions.md`**

```markdown
---
title: "前端：订单详情页的取消原因"
repo: frontend
type: implementation
modules: ["src/**", "contract/**"]
contract: contract # 跨仓库的契约边
refs: [backend] # 可选：只读参考后端代码，出现在 /refs/backend/
---

## Parent

S-2

## What to build

调后端只用生成的 client，mock 只用 openapi-msw。e2e 由联调票写。

## Acceptance criteria

- [ ] 契约副本 contract/openapi.yaml 更新为这张票的契约，client 重新生成
- [ ] 点「取消」弹出输入框填原因，原因为空时不能提交
```

**`e2e.md`**

```markdown
---
title: "联调：取消原因"
repo: frontend
type: integration
modules: ["e2e/**"]
environment: [backend] # 不能包含票自己的仓库
blocked_by: [be-cancel-reason, fe-status-actions]
---

## Parent

S-2

## What to build

在联调环境里写 e2e，对着真后端跑通再提交。

## Acceptance criteria

- [ ] e2e：取消订单时填写原因，状态记录显示这个原因
```

**不想要自动联调**时去掉 `e2e.md`，前后端实现票各自完成即可，联调由你在合并前手动验证。

## 附录 C：追加票时指向已有的票

spec confirm 之后用 `plat tickets import S-n <目录> --append` 追加票（见第 6 节）。追加的票文件里：

- 新票的 `blocked_by` 和 `contract` 可以写已有的票 `T-<n>`：新票等它们，或把它们当作契约上游；
- `blocks: [T-<n>]` 让新票去阻塞一张已有的票（只有 `pending` 或 `blocked` 的票可以被阻塞）。这是让新票排在已有票前面的**唯一**写法；
- 但 `blocks` 只能写普通的阻塞边，**contract 边不能指向已有的票**：新的契约票没法写成已有票的契约上游。「契约变更」（contract-change-needed）后追加新的契约票时，让新契约票 `blocks` 那张已阻塞的票，它就会等新契约票合并；已有票读到的契约仍是它原来的契约上游，要换成新契约需要取消它再追加一张新票（`contract: <新契约票的 key>`）。

例子：已有一张被卡住的票 `T-8`，追加一张新的契约票，让 `T-8` 等它。新票的文件：

```markdown
---
title: "契约：补上取消原因的长度限制"
repo: backend
type: contract
modules: ["openapi/**"]
protected_paths_ok: ["openapi/openapi.yaml"]
blocks: [T-8] # 只能在 --append 的文件里写
---
```

如果以后要让新契约票成为已有票的契约上游，需要给 front matter 加字段，到时另开票讨论。

## 附录 D：逐条登记和改设置

`plat init` 做的事也可以一条条做，改已登记的设置只能这样做：

```sh
plat project create shop --protected-path ".github/**"     # 打印 project id，下面叫 <P>
plat repo add --project <P> --name backend  --url https://github.com/<owner>/<后端仓库>.git
plat repo edit backend --project <P> --contract-path openapi/openapi.yaml    # 契约属于后端
plat repo add --project <P> --name frontend --url https://github.com/<owner>/<前端仓库>.git
plat tracker-doc --project <P> --repo backend > .afk/issue-tracker.md   # 在规划仓库里
plat spec create --project <P> --type feature --title "…" --slug … --file spec.md --ref ../other-system
plat spec edit S-n --ref ../other-system          # 补一个参考仓库
plat spec edit S-n --refresh                      # 重新钉所有参考仓库的 SHA
```

- **代码托管类型**：`--host-kind github|gitlab`（`plat repo add` 和 `plat repo edit` 都可以）。不写时按地址推断一次（地址里有 `gitlab` 就是 GitLab，否则 GitHub）并存下来；自建 GitLab 的地址不含 `gitlab` 时要显式写 `--host-kind gitlab`。`plat tracker-doc` 按它选 GitHub 或 GitLab 的种子模板。
- 契约路径只设在**出契约的仓库**上。没设就导入含契约票的文件，会被拒绝。
- `--protected-path` 是 agent 默认不能改的路径（再加上契约文件）。要改就在票里写 `protected_paths_ok`。
