# 轻量 AFK：ADE + 远端 agent 工作站 技术方案

> 状态：方案草稿，等负责人决定（第 12 节）。日期：2026-12-07。
> 依据：本仓库现状；Orca 源码 `f691d30b`（v1.4.297）及其文档；opencode 源码 `e1ab2c8e`（v2.4.5）及其文档；本仓库 `skills-lock.json` 锁定的 mattpocock/skills；ACP 官网。外部产品的说法都注明了出处，没核实的写「待验证」，对应第 8 节的验证项。

## 0. 结论

不再自建「需求流水线平台」。改成下面这样：

- **规划和实现交给 matt 的 skills**。spec 和票存在 GitHub / GitLab 的 issue 里，平台不再自己存。
- **ADE 用开源的 Orca（MIT）**。agent 先用 opencode，通过 ACP 接入；模型由 opencode 走公司的模型网关。
- **远端 AFK 改成 agent 工作站**：远端机器上跑 Orca 的服务端（orcad）和 opencode。研发在笔记本的 Orca 里把票派到工作站，实时看现场、中途介入，合上笔记本 agent 也继续跑。这些 Orca 都已经做好了，所以不用自己搭 tmux + xterm。
- **发布平台分三层接**：先做 CLI，再包成 skill，最后做 Orca 插件。agent 只能发 test，生产仍走现有的变更流程。

这样自研部分从现在约 9 万行服务端和前端代码（不含测试），降到几千行的插件、skill、镜像和 CI 检查。

最大的风险是 Orca 的远端服务器功能还是 Beta。所以先用大约两周，按第 8 节逐条验证。验证通过再迁移；不通过就改走备选方案：用 tmux + Web 终端，自己写一个薄执行器。

## 1. 需求

| # | 需求 |
| --- | --- |
| R1 | ADE 支持 GitHub 和自建 GitLab（MR、issue、流水线） |
| R2 | 在 ADE 里用 mattpocock/skills 规划：grill → to-spec → to-tickets，产出 spec 和票 |
| R3 | 每张票或整个 spec，可以选在本地实现，也可以派到远端机器实现 |
| R4 | 远端执行时，在 ADE 里实时看到现场，并能中途介入 |
| R5 | ADE 和远端都用 ACP 接 agent；agent 先用 opencode，模型用公司自己的 |
| R6 | 能在 ADE 里对接发布平台发布代码 |
| R7 | 在开源项目上二次开发 |

另外有几条已经定下的约束，沿用不改：代码发外部模型要按仓库白名单；所有模型调用都经过模型网关；沙箱里不放生产凭证，agent 拿不到生产发布权限；GitLab 是 CE 版，没有强制审批规则；本仓库是公开仓库，不写业务细节。

## 2. 为什么说现在的 AFK 重

- **代码量**：非测试源码约 8.9 万行（api 3.3 万、web 1.9 万、shared 1.4 万、worker 0.8 万、cli 0.7 万、pipeline 0.5 万、host 0.2 万）；测试约 8.1 万行；104 个数据库迁移。
- **自己造了一整套**：tracker（需求、票、依赖边、内容版本）、作业队列和租约、票阶段状态机（`stage-flow.ts`）、需求收尾（`finalize-flow.ts`）、门禁比较、两轴审查、控制塔页面、GitLab 轮询适配器。
- **维护成本**：试点期间合并的需求里，大部分是平台在修自己。

同时，上游 matt skills 已经覆盖了平台的核心循环：

- `to-tickets` 直接在 GitHub 或 GitLab 上发票。GitLab 走 `glab`，支持自建实例。每张票带 `ready-for-agent` 标签和「Blocked by」依赖。
- `implement-spec` 一共 42 行，做的事和平台一样：读出票的依赖图，取当前可以开工的票，每张票用一个新的子 agent，在自己的 worktree 里用 `tdd` 实现，由合并子 agent 合进集成分支，最后跑 `code-review` 并开 draft PR。
- `code-review` 分 Standards 和 Spec 两轴。试点数据里 47 条必改问题有 41 条来自「对照 Spec 的审查」，这件事上游 skill 已经在做。

所以平台还有价值的，只剩几条确定性的护栏，以及「远端无人值守、过程看得见」这两件事。流水线本身已经不用平台来做了。

## 3. 选型

### 3.1 ADE

| 候选 | 许可与活跃度 | GitHub + 自建 GitLab | ACP / opencode | 远端执行 + 实时查看 | 扩展点 | 结论 |
| --- | --- | --- | --- | --- | --- | --- |
| **Orca**（stablyai/orca） | MIT，TypeScript + Electron；GitHub 16.4 万 star；v1.4.297（2026-12-08） | GitHub 原生支持。GitLab 的 MR、issue、流水线都通过 `glab`，源码里专门处理了自建实例和带端口的 `GITLAB_HOST`（`src/main/git/command-runner/hosted-cli/glab-exec-file.ts`） | 结构化会话本身就是 ACP 客户端，为 opencode 写了专门的 dialect（`src/main/acp/acp-dialects/opencode-dialect.ts`）；终端模式能跑任何 CLI agent | Remote Orca Server（Beta）：worktree、终端、agent 会话都存在服务器上，客户端断开后 agent 继续跑，重连时回放；多个客户端可以共用一个服务器；Linux 有约 60 MB 的纯服务端包 | 插件（面板、带 worker 的完全权限插件、agent 状态事件）；CLI（`orca worktree create --gitlab-issue … --agent … --prompt …`）；自动化；MDM 托管配置；自带 skills | **推荐** |
| GitKraken Kepler | 没找到开源许可；公测期间免费 | 官方 FAQ 说支持 GitLab Self-Managed（付费档位的说法不一致） | 基于 ACP，可接 opencode | 没看到远端执行 | 只有自定义 Action，没有对外接口 | 闭源，不能二开，不作底座 |
| Emdash（generalaction/emdash） | Apache-2.0；6.4k star；仓库已改名「Emdash Classic」，主推商业版 | GitLab 能作为票的来源；文档没写自建 GitLab | 支持 opencode；没写是否用 ACP | 支持 SSH 远端；没写断线后是否继续跑 | 没写 | 社区小、主线转向商业版，不选 |
| opencode 自带的 desktop / web | MIT | 不支持 | 只能接 opencode 自己 | 客户端/服务端架构，远端 attach 容易 | — | 用它当 agent，不当 ADE |
| 在原 linear-style 上自建 | 自有 | 要自己做 | 已验证过用 ACP 驱动 cursor-agent | 终端、会话持久化、回放都要从零做 | 全可控 | 要做的正是 Orca 已经做好的，不建议 |

选 Orca 的风险（第 11 节有对策）：远端服务器还是 Beta；客户端和服务器之间是 WebSocket 上的 runtime RPC（`src/main/runtime/rpc/server/runtime-rpc-websocket-dispatch.ts`），源码能读，但没有文档；发版非常快；默认开着产品遥测，手机配对默认经过 `relay.onorca.dev`，这两项都能关。

### 3.2 Agent 与模型：ACP 管 ADE 和 agent 之间，不管 agent 和模型之间

```text
Orca（ACP 客户端）──ACP / stdio──▶ opencode acp（ACP agent）──OpenAI 兼容 HTTP──▶ 模型网关 ──▶ 公司私有模型 / 白名单内的外部模型
```

- 接公司模型，靠的是 opencode 的 provider 配置（openai-compatible 加 `baseURL`），和 ACP 无关。ACP 的价值是换 agent 时 ADE 不用改。
- **opencode 读 skill 的位置**：项目里是 `.opencode/skills`、`.claude/skills`、`.agents/skills`，从当前目录一直往上找到根目录；全局是 `~/.config/opencode/skills`、`~/.claude/skills`、`~/.agents/skills`。通过 ACP 发 `/<skill-id>`，就会带上对应的 skill。所以用 `npx skills add mattpocock/skills` 装到 `.agents/skills` 的 matt skills，不用改就能用。
- **`opencode acp` 的限制**：它走 stdio 上的 JSON-RPC，自己起一个私有服务进程（源码 `packages/cli/src/commands/handlers/acp.ts` 用的是 standalone 模式），客户端关掉 stdin 它就退出。它支持 `session/load` 回放、权限请求、MCP 透传，以及包括 skill 在内的斜杠命令。这意味着 ACP 会话只能留在 agent 运行的那台机器上。要在别处看远端的会话，远端必须有一个常驻进程持有这个会话，Orca 的服务端做的正是这件事。
- **ACP 的远端传输**（Streamable HTTP / WebSocket）还是 RFD 草案，正式规范目前只定义了 stdio。这一期不依赖它。

opencode 接网关的配置示例（按 opencode 2.x 的 providers 文档写，键名在 V2 里核实）：

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "providers": {
    "gateway": {
      "name": "公司模型网关",
      "env": ["GATEWAY_API_KEY"],          // 每人一把虚拟密钥：预算和成本都归到人
      "package": "@opencode/ai/providers/openai-compatible",
      "settings": { "baseURL": "https://<模型网关>/v1" },
      "models": { "<私有模型>": { "name": "<私有模型>" } }
    }
  }
}
```

### 3.3 远端现场怎么看：三种做法

| 做法 | 怎么实现 | 好处 | 问题 |
| --- | --- | --- | --- |
| **A. Orca 远端服务器（推荐）** | 远端跑 orcad。agent 的 ACP 会话和终端（node-pty）都留在服务器上；笔记本上的 Orca 通过 runtime RPC 查看和操作 | 现成。两种视图：结构化时间线（消息、工具调用、diff）和终端。能发消息、能停、能接手。断线不影响，重连时回放。手机也能看 | Beta；绑定 Orca；协议没有文档 |
| B. tmux + Web 终端（备选） | 远端每张票开一个 tmux 会话跑 opencode 的 TUI；用 ttyd，或自己写 WebSocket 接 `tmux attach -r`，前端用 xterm.js 显示；状态另外从 opencode 的服务端 API 或 hooks 取 | 不绑定 ADE，浏览器就能看；任何 TUI agent 都能用；技术简单 | 只有画面，没有结构化事件。TUI 模式不走 ACP：ACP 走 stdio、没有界面，两者只能选一个。介入、判断是否完成、鉴权都要自己做 |
| C. 自建 ACP 中继 | 远端放一个常驻的 ACP 客户端持有会话，把 `session/update` 分发给多个查看者；查看者用 `session/load` 补历史 | 不绑定 agent，事件是结构化的 | ACP 天生只有一个客户端，分发、回放、鉴权都得自己做；客户端也要改成能连上远端已有的会话；远端传输还在草案阶段。工作量最大 |

最初想用 tmux + xterm，要解决的是「会话常驻、随时重连」。Orca 的终端本身就是这么实现的：PTY 由服务端的 node-pty 持有，客户端用 xterm.js 显示，重连时靠 `@xterm/headless` 序列化来回放（见 `package.json`），等于内置了一个 tmux。所以选 A 就不需要 tmux；只有 A 验证不通过时，才走 B。

## 4. 目标架构

```mermaid
flowchart LR
    subgraph laptop ["研发笔记本 · Orca 桌面"]
        plan["规划会话<br/>opencode + matt skills<br/>grill → to-spec → to-tickets"]
        localWt["本地 worktree<br/>/implement 票"]
        plugins["插件：派发、发布"]
    end

    subgraph forge ["GitHub / 自建 GitLab"]
        issues["issue：spec 和票<br/>ready-for-agent · Blocked by"]
        mr["MR / PR<br/>CI：项目门禁 + agent-guard"]
    end

    subgraph runner ["远端 AFK 工作站（每人一个容器）"]
        orcad["orcad<br/>worktree · 终端 · ACP 会话"]
        agent["opencode acp<br/>skills · 工具链"]
        orcad --> agent
    end

    gateway["模型网关<br/>虚拟密钥 · 预算 · 审计"]
    models["公司模型 / 白名单外部模型"]
    release["发布平台"]
    im["飞书"]

    plan -->|"glab / gh"| issues
    plugins -->|"在工作站建 worktree 并启动 agent"| orcad
    laptop <-->|"runtime RPC：看现场、发消息、接手"| orcad
    localWt -->|"推分支、开 MR"| mr
    agent -->|"推分支、开 MR"| mr
    agent --> gateway
    plan --> gateway
    gateway --> models
    plugins -->|"发 test、查版本"| release
    agent -->|"deploy-test skill"| release
    orcad -.->|"等输入 / 完成"| im
```

### 4.1 组件和职责

| 组件 | 职责 | 来源 | 自研量 |
| --- | --- | --- | --- |
| Orca 桌面 | 规划会话、本地实现、看远端现场、MR 和流水线视图 | 开源原版 | 只有配置 |
| 「派发」插件 | 在票上选本地或远端；选远端时调 orca CLI，在工作站建 worktree 并启动 opencode；同时给 issue 打标签、写评论 | 自研 Orca 插件 | 小 |
| 「发布」插件 + `rel` CLI + `deploy-test` skill | 发 test、核验运行版本；生产只跳转到现有变更流程 | 自研 | 中 |
| 工作站镜像 | orca-server-linux、opencode、glab / gh、各语言工具链、skills | 自研 Dockerfile（借鉴 `.sandcastle/Dockerfile`） | 小 |
| 配置包 | opencode 的网关 provider 和权限白名单；关闭 Orca 遥测；关闭 opencode 分享和自动更新 | 自研配置 | 小 |
| skills | matt 原版，加少量本地 skill（`deploy-test`，以及只对本团队成立的规则） | 上游 + 自研 | 小 |
| agent-guard CI 模板 | 检查删测试、改保护路径、放宽断言，命中就失败或提级；人写的 MR 和 agent 的 MR 都跑 | 从现有门禁逻辑抽出来 | 小到中 |
| 模型网关 | OpenAI 兼容入口、每人一把虚拟密钥、预算熔断、成本归属 | 开源的 LiteLLM 或 new-api | 只有配置 |
| 通知 | agent 停下或要人时发飞书 | opencode 插件或 Orca 钩子 | 小 |

### 4.2 端到端流程

1. **规划（本地）**：在 Orca 里开 opencode 会话，依次跑 `/grill-with-docs` → `/to-spec`（发出 spec issue）→ `/to-tickets`（发出票 issue，带 `ready-for-agent` 和 Blocked by）。每个仓库第一次用时，先跑 `/setup-matt-pocock-skills` 并选 GitLab 作为 tracker。
2. **选在哪做**：每张票或整个 spec，从 Orca 的 issue 抽屉里建 worktree：
   - 本地：Run on 选本机，agent 选 opencode，提示词是 `/implement #N`。
   - 远端：Run on 选自己的工作站。单张票用 `/implement #N`，整个 spec 用 `/implement-spec #S`。
   - 派发插件同时给 issue 打 `afk:local` 或 `afk:remote` 标签，并在评论里写分支名。这样团队在 GitLab 里就能看到每张票在哪做。
3. **执行和查看**：远端 agent 在工作站上跑。笔记本上的 Orca 显示结构化时间线和终端，合上笔记本也不影响。agent 进入「等输入」或「完成」时，Orca 桌面和手机会通知，另外再发一条飞书。
4. **介入**：发消息纠偏；或者直接停掉；或者接手——在 Orca 里打开远端 worktree 直接改，或者 `git fetch` 分支到本地 worktree 接着做。
5. **交付**：skill 负责提交、推分支、开 draft MR。CI 跑项目自己的门禁和 agent-guard；`code-review` 两轴的结论写成 MR 评论。
6. **发 test 和验收**：用 `deploy-test` skill 或发布插件，把 MR 对应的 commit 发到 test，并核验环境里实际跑的版本。人看证据后决定合并。
7. **上线**：沿用现有的变更流程，agent 没有生产发布权限。

本地和远端两条路最后都落到 MR，过同一套 CI 门禁。所以不会因为「在本地做的」就绕开检查。

## 5. 远端 AFK 工作站

### 5.1 形态：每人一个容器，不再每票一个

- Orca 服务器的配对、账号和 worktree，都是按「一个服务器就是一个人的工作区」设计的。
- 每人一个容器，身份自然就是「代表具体的人」：GitLab 用本人的 token，只给 `api` 和 `write_repository` 两个范围；模型网关用本人的虚拟密钥，预算和成本自然归到人。
- 票和票之间靠 git worktree 隔离，和本地 ADE 一样。不再是 AFK 现在的每票一个沙箱容器。安全边界从「每票」放宽到了「每人」，用 5.3 的措施补回来。
- 如果需要团队共用的无人值守身份（比如夜间批量任务），就给每个机器人身份单独开一个容器。

### 5.2 镜像和部署

- **镜像内容**：
  - `orca-server-linux-<arch>.tar.gz`：包含 orcad、它用的 Node 运行时和 `orca-ide` CLI，不需要桌面依赖。
  - opencode，锁定 2.x 的某个版本。
  - git、glab、gh。
  - 各团队要的语言工具链：基础镜像加团队层，沿用 #159「每仓库镜像」的思路。
- **数据卷**：把 `/home/dev` 挂成持久卷，放仓库、worktree、Orca 状态和 opencode 会话。重建容器时会话不丢。
- **启动**：用 `orca-ide serve --supervise --bind <内网 IP> --port <每人一个端口> --refuse-public` 启动。用 `orca pair` 生成配对链接，交给本人一次；人离开团队时用 `orca pair revoke` 吊销。
- **skills**：按 `skills-lock.json` 锁定版本装 matt skills；再用 `orca skills install --skill orca-cli --skill orchestration` 装 Orca 自带的。
- **容量**：先按「每路并发 agent（含构建和测试）2 核、4–8 GB」估算，验证阶段实测后再定机器规格。

### 5.3 安全和数据边界

- **出网**：工作站上不放生产凭证。出网只放行 GitLab、模型网关和制品库代理（npm、Go、Maven），其余一律拒绝。M4 推迟的出网白名单在这里一次做掉：容器是长期运行的，用网络策略做，比每票容器简单。
- **Orca**：
  - 端口只绑内网，并开 `--refuse-public`。
  - 用 `ORCA_TELEMETRY_DISABLED=1` 或托管配置 `disableTelemetry` 关掉遥测。
  - 手机配对默认经过 `relay.onorca.dev`：要么不用手机，要么只走内网直连。
- **opencode**：关掉分享和自动更新（键名在 V7 里核实），模型只走网关。
- **默认分支保护**：agent 只能推自己的分支、开 MR。GitLab CE 自带的分支保护就够用。
- **审计**：靠三份记录：网关的调用日志、Orca 和 opencode 的会话历史（在工作站的卷上）、git 历史。
- **急停**：在网关上一键停用全部虚拟密钥，所有 agent 就都停了。这是急停开关最便宜的做法。

### 5.4 无人值守的护栏

- **权限**：opencode 的权限按白名单放行：在工作区内改文件、跑构建和测试命令，自动通过；推默认分支、改 CI 配置、访问工作区外的路径，一律拒绝。
- **预算**：网关按每把密钥、每天限额，超了自动停下并通知。
- **重试**：模型限流和 5xx 由 opencode 和网关重试。Orca 的 opencode dialect 已经能识别 `provider.quota` 和 `provider.rate-limit`，并显示多久后重试。
- **卡住**：agent 等输入时发通知；超过设定时间没有进展也提醒（由 Orca 的状态事件驱动通知插件）。

## 6. 发布平台对接

按「CLI 优先」分三层做：

1. **`rel` CLI**：自研，薄薄封装发布平台的 API，例如 `rel deploy --env test --service <svc> --commit <sha>`、`rel status`、`rel version --env test --service <svc>`。笔记本上用本人的 token；工作站上只放一个只有 test 权限的 token。
2. **`deploy-test` skill**：MR 就绪后，agent 调用 `rel` 发 test，等发布完成，核验 test 上实际跑的版本就是 MR 的 commit，然后把结果写进 MR 评论。这样「test 上测的，就是要合并的那个版本」。
3. **「发布」插件**：Orca 的完全权限插件（`trusted-worker`）。面板列出当前 worktree 或 MR 对应的服务、环境和版本，可以一键发 test、看发布日志。生产环境的按钮只跳转到现有变更流程，不直接发。

agent 只碰 test 环境；生产发布只能由人从变更流程发起。

## 7. 现有 AFK 怎么处理

| AFK 现在的能力 | 新方案里由谁承担 | 处理 |
| --- | --- | --- |
| 需求和票的存储（tracker、依赖边、内容版本） | GitLab / GitHub issue（`to-spec`、`to-tickets`） | 删除 |
| `plat` 导入和确认 | 不需要了 | 删除 |
| 作业队列、租约、调度、多需求并行 | 每人的工作站加 Orca；并发数就是同时开几个 worktree | 删除 |
| 票阶段流水线（实现 → 门禁 → 审查 → 修复） | `/implement`（`tdd` + `code-review`） | 交给 skill |
| 需求收尾（集成分支、最终审查、Tidy、开 PR） | `/implement-spec` 的集成分支 + `code-review` + draft PR；联调和最终 e2e 放到 CI 或 `deploy-test` | 交给 skill 和 CI |
| 门禁（命令、按测试名比较、基线门禁、保护路径） | 项目 CI；「测试名不能少」「保护路径」抽成 agent-guard CI 模板 | 思路保留，换到 CI |
| 两轴审查 | `code-review` skill（Standards + Spec 两轴） | 上游已有 |
| 沙箱（Sandcastle，每票一个容器） | 每人一个工作站容器 | 隔离放宽，用 5.3 补 |
| 控制塔页面、SSE 时间线 | Orca（本地和远端会话）+ GitLab | 删除 |
| GitLab 适配器（轮询、MR） | glab 和 Orca | 删除 |
| 飞书通知 | 通知插件或钩子 | 重写成小脚本 |
| 度量（耗时、等人时间） | 网关成本 + GitLab MR 数据，出周报 | 简化 |
| Decision / Ruling、needs-human | issue 评论 + `ready-for-human` 标签（matt triage 的标签） | 换成 issue 上的约定 |
| ADR、GLOSSARY、复盘数据 | 留在本仓库 | 作为经验保留 |

**迁移节奏**：

1. 定下方案后，AFK 不再加功能，正在跑的需求跑完为止。
2. 新旧并行两到四周，用同样的需求做对比（第 8 节 V10）。
3. 新方案达标后，停掉 API、worker 和 web，代码打 tag 归档。本仓库改为放工作站镜像、配置包、插件、本地 skill、CI 模板和 ADR。

**在途工作（需要你定）**：下面两组票都是在给现有平台加功能，按本方案大多会作废：

- spec #380 的票 #381–#390（作业失败后重跑）
- spec #393 的票 #394–#404（平台 skill 和原生 matt skill 并存）

建议没开工的先暂停，等第 8 节的验证结论出来，再决定关掉还是继续。#395 `plat leave` 例外：它负责清掉 AFK 写进需求项目的文件，迁移时用得上，可以保留。

**蓝图要跟着改的地方**（蓝图不在本仓库，由你来改）：

- **D1**：「用 `plat` 派给 AFK」改成「在 Orca 里派到个人工作站」。
- **D3**：原来 spec 和票只在 AFK 存一份，改成放在 GitLab issue 里，AFK 不再是作业台。
- **D9**：ADE 定为 Orca。「本地只做到 Commit，合并前交回 AFK」改成「本地和远端都开 MR，过同一套 CI」。
- **V4**：风险分级合并原来由 AFK 执行，改成 CI 加合并机器人，放到后面做。

## 8. 验证计划（P0，约两周）

| # | 验证什么 | 怎么做 | 通过标准 |
| --- | --- | --- | --- |
| V1 | Orca 接自建 GitLab | 在 Mac 上用 `glab auth login --hostname` 登录公司 GitLab，用 Orca 打开试点仓库 | issue 抽屉能列出 issue；能从 issue 建 worktree；能开 MR；Checks 面板能看到流水线 |
| V2 | opencode 接公司模型 | opencode 配好网关 provider，在 Orca 的结构化会话里选 opencode | 对话、工具调用、改文件都正常；一次 30 分钟以上的会话不中断；provider 配置的键名核实 |
| V3 | 规划 skill | 在试点仓库依次跑 setup → grill → to-spec → to-tickets | spec 和票都以 GitLab issue 发出，带 `ready-for-agent` 和 Blocked by |
| V4 | 远端工作站 | 在 Linux 容器里装 orca-server-linux，`orca-ide serve` 绑内网，Mac 配对 | 从 Mac 能在工作站上建 worktree，并启动 opencode 结构化会话（文档写着远端服务器支持结构化会话，SSH 模式不支持） |
| V5 | 断线续跑 | 远端跑 `/implement #N`，中途合上 Mac 30 分钟 | agent 没停；重新打开能看到完整过程；第二个客户端也能看 |
| V6 | 无人值守 | 远端跑一张中等大小的票 | 没有卡在权限确认上；推默认分支被拒；超预算会停 |
| V7 | 数据边界 | 抓工作站和 Mac 的出网流量 | 只连 GitLab、网关和制品库；关掉遥测后，没有发往 Orca 或 opencode 的外联 |
| V8 | 整个 spec | 远端跑 `/implement-spec #S`（3 张票以上） | 得到集成分支和 draft MR。看 opencode 能不能并行跑子 agent；不能就改用 Orca orchestration，或逐张票 `/implement` |
| V9 | 发布 | 用 `rel` 原型发 test，并核验版本 | test 上的版本和 MR 的 commit 一致 |
| V10 | 和现有 AFK 对比 | 选 3 个已经在 AFK 跑过的需求，用新方案重跑 | 比较合并率、人花的时间、模型费用；达标线由你定 |

验证完怎么走：

- V1–V7 全部通过：用方案 A。
- V4 或 V5 不通过：改用方案 B（tmux + Web 终端）。
- V2 不通过：先解决模型问题（换模型，或开外部模型白名单）。这和选哪个 ADE 无关。

## 9. 实施路线

工作量是按一个人估的粗略数字，验证后再修正。

| 阶段 | 内容 | 产出 | 粗估 |
| --- | --- | --- | --- |
| P0 验证 | 第 8 节 | 验证记录，选定 A 或 B | 约 2 周 |
| P1 个人能用 | 工作站镜像和部署脚本；opencode 和 Orca 的配置包；锁定 skills 版本；使用手册 | 1–2 人试用 | 2–3 周 |
| P2 团队能用 | 派发插件、通知、`rel` CLI、`deploy-test` skill、发布插件、agent-guard CI 模板、成本周报 | 推广到一个团队 | 3–4 周 |
| P3 治理（按需） | 风险分级合并机器人、验收脚本留出、可信报告、回放评测 | 每项单独立项 | — |

P3 的每一项都做成 CI 任务或小服务，不再长回一个平台。

## 10. 二次开发原则

- **先用扩展点，最后才 fork**。顺序是：配置和托管配置 → skills → 插件 → CLI 脚本 → 给上游提 PR → fork。
- **如果真要 fork**：补丁越少越好，每月跟一次上游；工作站上的 orcad 和桌面端一起升级，因为远端服务器还是 Beta，两边版本错开容易出问题。
- **可能需要 fork 的地方**（验证时确认）：注册自定义的 ACP agent。文档只写了在 Settings → Agents 里配 Command 和 Arguments，而结构化会话只对内置列表里的 agent 开放。哪天不用 opencode、换成别的 agent，就要给它加一个 dialect。这类改动适合直接提给上游。
- **本仓库的新角色**：放工作站镜像、配置包、插件、本地 skill、CI 模板和 ADR，不再放服务端代码。

## 11. 风险和对策

| 风险 | 对策 |
| --- | --- |
| Orca 远端服务器是 Beta，协议没有文档 | 用 V4、V5 验证；锁定版本；准备好方案 B |
| Orca 发版很快，升级可能把东西搞坏 | 锁定版本；每月先在一台工作站上升级并冒烟测试，没问题再推开 |
| 公司模型跑长任务不稳 | 网关按场景选模型；票拆小一点；用 V10 和 AFK 的回放集做比较 |
| 每人一个容器，隔离比每票一个容器弱 | 出网白名单、不放生产凭证、默认分支保护、agent-guard CI |
| 去掉平台后，确定性检查变少 | agent-guard CI 对所有 MR 都跑，覆盖面反而比平台只管 agent 的票更广 |
| 没有统一看板，管理者看不到全局 | 用 GitLab 标签、MR 列表和网关成本周报；不另建第三套系统 |
| `implement-spec` 依赖 agent 的子 agent 能力，opencode 不一定和 Claude Code 一样 | 用 V8 验证；不行就改用 Orca orchestration，或逐张票 `/implement` |
| ACP 的远端传输还没定 | 这一期不依赖它；远端会话由 orcad 持有 |

## 12. 需要你决定的事

1. ADE 底座定为 Orca 吗？（Kepler 闭源，不能二开；Emdash 的主线已经转向商业版。）
2. 工作站按人一个容器，还是按团队一个？
3. 现有 AFK 什么时候冻结？#381–#390、#394–#404 要不要先暂停？
4. 信息安全：哪些仓库可以用外部模型，私有模型要不要先上？本方案沿用原来的数据边界，没有改。
5. 发布平台的 token：每人用自己的，还是工作站统一用一个只有 test 权限的服务账号？

## 参考

- Orca：[仓库](https://github.com/stablyai/orca)，[运行方式](https://orca.dev/docs/ways-to-run)，[远端服务器](https://orca.dev/docs/remote-servers)，[SSH](https://orca.dev/docs/ssh)，[结构化会话](https://orca.dev/docs/agents/native-chat)，[CLI](https://orca.dev/docs/cli/reference)，[skills](https://orca.dev/docs/cli/skills)，[手机端](https://orca.dev/docs/mobile)
- opencode：[ACP](https://opencode.ai/docs/cli/acp/)，[CLI](https://opencode.ai/docs/cli/)，[server](https://opencode.ai/docs/server/)，[skills](https://opencode.ai/docs/skills/)，[providers](https://opencode.ai/docs/providers/)，[PR #7340（acp --attach，未合并）](https://github.com/anomalyco/opencode/pull/7340)
- ACP：[远端传输 RFD](https://agentclientprotocol.com/rfds/streamable-http-websocket-transport)，[传输工作组](https://agentclientprotocol.com/announcements/transports-working-group)
- Kepler：[产品页](https://gitkraken.com/kepler)，[ACP 博客](https://www.gitkraken.com/blog/acp-the-protocol-powering-kepler)，[公测公告](https://www.gitkraken.com/blog/kepler-is-in-public-preview-one-task-every-repo-every-agent)
- Emdash：[仓库](https://github.com/generalaction/emdash)
- mattpocock/skills：[仓库](https://github.com/mattpocock/skills)；本仓库的 `.agents/skills/implement-spec/SKILL.md`、`to-tickets/SKILL.md`、`setup-matt-pocock-skills/SKILL.md`
