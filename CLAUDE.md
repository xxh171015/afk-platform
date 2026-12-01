仓库结构、怎么跑门禁、编码规范、保护路径：看根目录 **`AGENTS.md`**。它也是平台 worker 在沙箱里读的那一份，只放两边都成立的内容；只对本机成立的写在这里。

## 本机用哪份 skill

内部库在 `skills/upstream/`（固定 SHA 的原文）、`skills/local/`（登记过的适配）、`skills/own/`（afk-setup、afk-plat）。沙箱里的 implement、tdd、code-review、codebase-design 由 worker 启动时从内部库写到 `$AFK_HOME/skills/<内容哈希>/` 再挂载：本机开发不读那份生成目录。规划用的 `/afk-*` 由 plat 写进规划仓库的 `.agents/skills/afk-*` 和 `.afk/`，不从这里的内部库目录当 skill 装。

## 本机平台栈（checkout / 重启 / 镜像）

没有「平台向 worker 推文件」的通道。跑 worker 的机器上 `git pull` 到含改动的 commit，改 `skills/` 或 pipeline 后用 `scripts/restart.sh worker`，改 API 后用 `scripts/restart.sh api`，改 `.sandcastle/Dockerfile` 后重建 `sandcastle:afk-platform` 再 `scripts/restart.sh worker`。Ctrl-C `up.sh` 是关机，会放弃正在跑的作业。业务仓代码走 Git 远端，不靠本机未提交改动。滚动重启时旧 worker 仍挂着启动时生成的那份目录，不受 `git pull` 影响。细节见 `docs/operations-manual.md` §1 与 §9。

## 在这个仓库里规划（grill / to-spec / to-tickets）

规划机器上装的是内部库解析后的规划 skill（`skills/local/` 覆盖 `skills/upstream/`，加上 `skills/own/afk-setup`）。只对这个仓库成立的规划规则写在这里，不写进那些文件。

- 推荐答案里说到平台现在怎么做（票的阶段、需求收尾、什么只跑一次、什么会重试）时，先读源码再推荐：从 `AGENTS.md` 的目录说明出发，读 `stage-flow.ts`、`finalize-flow.ts` 这类它点名的文件。没读过就不要当事实说，把问题留到下一轮去查。
- 同一个行为在**票的流水线**和**需求收尾**（联调、最终 e2e 之类）两条路上都要成立时，验收标准里把两条路都写出来，审查才能发现只修了一边的改动。
- grilling、to-spec、to-tickets 在这个仓库里改的文件都不提交、不推送。
- `plat spec confirm` 列出本地改动要你选时，把清单给人看，问哪些是这次规划改的，再用 `--send` / `--keep-local` 重跑；不要自己猜。

## Agent skills

### Issue tracker

Issues and specs live as GitHub issues in this repo. See `docs/agents/issue-tracker.md`.

### Triage labels

Five canonical triage roles with matching label strings on GitHub. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
