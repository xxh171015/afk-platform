# afk-platform

pnpm monorepo for the AFK platform. Design: [docs/design.md](docs/design.md), stack: [docs/m1-tech-stack.md](docs/m1-tech-stack.md).

Packages: `shared`, `api`, `pipeline`, `worker`, `cli`, `web` (dependency direction is in the tech-stack doc; `worker` does not depend on `api`).

## Requirements

- Node ≥ 22.18 (runs `.ts` directly)
- pnpm (`corepack enable`)
- A Postgres to test against, reached through `DATABASE_URL`

## Start Postgres

Tests use a real Postgres, never a mock. Pick one:

**Docker (local machine)**

```sh
docker compose up -d --wait postgres
export DATABASE_URL=postgres://afk:afk@localhost:5432/afk   # see .env.example
```

Postgres keeps its data in the named volume `afk-platform_pgdata`, so removing the container does not lose it (`docker compose down -v` still does). A container made before the volume existed keeps its data in an anonymous volume; `docker compose up` would start the new one empty. To move over: `pg_dump` the database first (`docker compose exec -T postgres pg_dump -U afk afk > afk.sql`), recreate the container, and load the dump into it.

**No Docker (sandbox, CI)** — starts a throwaway instance from an installed PostgreSQL (`/tmp/afk-pg`, port 54329):

```sh
eval "$(scripts/pg-temp.sh start)"   # exports DATABASE_URL
scripts/pg-temp.sh stop
```

Override the location and port with `PGTEMP_DIR` and `PGTEMP_PORT`.

## Database migrations

Tables are defined in `packages/api/src/db/schema.ts` (Drizzle); the generated SQL lives in `packages/api/drizzle/` and is committed.

```sh
pnpm --filter @afk/api db:generate   # after editing schema.ts: writes a new migration file
pnpm db:migrate                      # applies pending migrations to $DATABASE_URL (safe to re-run)
```

The API never migrates on its own: `pnpm api` refuses to start while migrations are pending (`assertMigrated()` in `packages/api/src/db/migrate.ts`).

Columns with a closed vocabulary (ticket and spec states and types, blocked reasons, edge kinds) are CHECK-constrained from the constants in `@afk/shared`, so the database and the zod schemas cannot drift apart. `drizzle.config.ts` has no database credentials: it only serves `db:generate`; use `pnpm db:migrate` to apply.

## Job queue and worker API

Jobs live in the `jobs` table; `packages/api/src/jobs/queue.ts` holds the queue and `packages/api/src/http/worker-routes.ts` the worker-facing HTTP routes (`POST /worker/jobs/claim`, then `/{id}/heartbeat`, `/pre-push`, `/complete`, `/fail`, plus the read-only `GET /{id}/lease?attempt=` a worker asks before treating a slot lock as a zombie's). A claim takes a 2-minute lease (`FOR UPDATE SKIP LOCKED`); workers heartbeat every 30 seconds. Every call after the claim carries `(workerId, attempt)` and is refused with 409 unless it is the current lease holder; a lease that runs out puts the job back with `attempt + 1`. The first attempt is 1. Jobs are enqueued in-process with `enqueueJob`, keyed by `ticketJobKey(...)`; the same key returns the existing job. The routes have no authentication yet.

## Run it on this machine (Mac)

Four processes: Postgres, the API, the page and one worker. All of them listen on 127.0.0.1 only (compose binds Postgres there too).

**The first time, just run `scripts/up.sh`.** It checks everything under "Once" below (Docker, Node, dependencies, the sandbox image, `AFK_MODEL`, the Cursor key, the GitHub App files) and, in a terminal, offers to do each missing step for you: it saves the model and the key to `~/.afk/env` (mode 600). The GitHub App cannot be made for you; the script points at it and starts without. `scripts/up.sh --check` only checks. Settings come from the environment first, then `~/.afk/env`. The steps below are what it does, for doing them by hand.

**Once**

1. Docker Desktop running, and the sandbox image built: `scripts/verify-sandbox-image.sh` (tags `sandcastle:afk-platform`).
2. Credentials for each code host the repos are on; the worker tells the API which hosts it has at start, and `plat init` registers no repo on another host, nor a project whose repos are on two kinds of host.
   - GitHub: the GitHub App in `~/.afk/secrets/github-app/`: `private-key.pem` (mode 600) and `app.json` = `{"appId":"…","installationId":"…"}`. Check them with `node scripts/check-github-app.ts <owner>/<repo>`.
   - GitLab: a PAT in `~/.afk/secrets/gitlab/<host>` (mode 600), one file per host, named after it (`~/.afk/secrets/gitlab/git.example.com`).
3. The Cursor key in `~/.afk/env` as `CURSOR_API_KEY=…` (or exported). The worker reads nothing else from that file.

The skills the agents run in the sandbox (implement, tdd, code-review, codebase-design) come from the skills lib (`skills/upstream/`, overlay `skills/local/`). At start the worker writes them under `$AFK_HOME/skills/<content-hash>/` and mounts that directory read-only. A Run records `SKILLS_SHA`, or `SKILLS_SHA+<hash>` when a sandbox skill has a `local/` adaptation.

**Each time**: `AFK_MODEL=<cursor model> scripts/up.sh` starts all of the below in one terminal (output prefixed `[api]`, `[web]`, `[worker]`; Ctrl-C is shutdown and abandons jobs in hand; planned restart without losing work is `scripts/restart.sh api|web|worker`, see `docs/operations-manual.md` §1.1; `WEB=0` / `WORKER=0` leave one out). Or by hand, one terminal each:

```sh
docker compose up -d --wait postgres
export DATABASE_URL=postgres://afk:afk@localhost:5432/afk
pnpm db:migrate
pnpm api                      # http://127.0.0.1:3000 ($PORT to change); run logs go to ~/.afk/logs/<instance id>/ ($AFK_LOG_DIR to change; give each database its own)
pnpm web                      # http://127.0.0.1:5173 （工作台）

export AFK_MODEL=<cursor model>
pnpm worker                   # Ctrl-C aborts the runs in hand and stops; those jobs are dispatched again when their lease runs out (Ctrl-C twice: exit at once)
```

| Worker setting                                  | Default                                              |
| ----------------------------------------------- | ---------------------------------------------------- |
| `AFK_API_URL`                                   | `http://127.0.0.1:3000`                              |
| `AFK_HOME`                                      | `~/.afk` (slots, main clones, salvage, sandbox logs) |
| `AFK_SLOTS`                                     | 2 (jobs at once)                                     |
| `AFK_SANDBOX_IMAGE`                             | `sandcastle:afk-platform`                            |
| `AFK_WORKER_ID`                                 | the host name                                        |
| `AFK_GITHUB_APP_DIR`                            | `~/.afk/secrets/github-app`                          |
| `AFK_GITLAB_DIR`                                | `~/.afk/secrets/gitlab`                              |
| `CURSOR_API_KEY`, `AFK_MODEL`                   | required                                             |

A worker that is missing any of these, or cannot reach the API, says what is wrong and exits before taking a job. A worker with GitHub App credentials also does the jobs for the code host: opening and following a spec's pull requests, and, once a spec is cancelled or merged, closing its pull requests that are still open and deleting its `spec/*` and `agent/*` branches on the remote (closing a pull request needs the App's `pull_requests: write`, deleting a branch `contents: write`; the App already has both). A worker that was killed leaves its sandbox container running on its slot; the next worker to reuse that slot (after the lease runs out) removes the containers that still mount it before it salvages the slot.

How a run is carried out comes from the project, per job, not from the worker: `--limit runIdleSeconds=…` (an agent silent for that long is stopped; default 600) and `--limit runWallclockSeconds=…` (a run's total time; default 3600) on `plat project create` or `plat project edit`, and the project's default model (`--default-model` on the same commands; `AFK_MODEL` is what a project without one gets; the Run records the model it used). Cursor's raw event lines go to the run's log (`plat run logs R-…`) with the worker's `CURSOR_API_KEY` replaced by `***`; a line that would exceed 16 KB is compacted into still-parseable JSON (tool output truncated), and a stage uploads at most 8 MB of them. The full stream also stays on the worker, unredacted, under `$AFK_HOME/sandbox-logs/` (keep that folder private: a tool that echoed the key puts it there).

Branch names carry the database's id (six hex digits, made once by the migration, kept in the `instance` table) so that two databases working on one repository never make the same branch: `spec/<id>/<slug>`, `agent/<id>/T-<n>`, `agent/<id>/S-<n>-final`. A spec made before the ids existed keeps `spec/<slug>`, `agent/T-<n>`, `agent/S-<n>-final`. Upgrade the API and its workers together: a worker and an API from before and after this change do not understand each other's bundles.

**Setting a project up**: on the planning machine, two steps, with nothing to choose or answer. 1: in the planning repo, the command the control tower gives, `curl -fsSL <platform>/setup.sh | sh` (GET /setup.sh, for the address it is fetched from). It names everything missing at once (a git checkout, git, Node 20+) and changes nothing then; otherwise it puts the platform's `plat` (`GET /cli/plat.mjs`) into a writable directory on PATH, runs `plat connect <platform>` and `plat sync`. plat carries the platform's skills package (`afk-setup` and `afk-plat` from `skills/own/`, and `/afk-grill-with-docs`, `/afk-to-spec`, `/afk-to-tickets` generated from `skills/upstream/` with `skills/local/` overlay) and writes the `afk-*` skills plus this repo's `.afk/` (tracker doc, planning conventions, attached skills) into the planning repo, kept out of git by `.git/info/exclude` (`/.afk/`, `/.agents/skills/afk-*`, `/.claude/skills/afk-*`): nothing reaches GitHub, nothing is installed for the user. `~/.afk` (`$AFK_HOME`) is the platform's directory on this machine; the repo's `.afk/` is this repo's planning files — they are not the same. The native `/grill-with-docs` / `/to-spec` / `/to-tickets` still publish to the code host; `/afk-*` publish to the platform; when not planning, `/afk-plat`. An old-layout checkout is switched by a person with `plat leave`, then `plat sync`, then `plat setup`. 2: open the project's repos in Cursor or Claude Code and type `/afk-setup`. `plat setup` does its fixed steps: one check of the machine (gh only when a repo is on GitHub), `plat init` (registers the repos, writes `.afk/`, asks a worker about the GitHub App or GitLab membership), clears an older afk-setup's leftovers, and makes a detached worktree under `~/.afk/setup/<planning repo>/<repo>` for each repo whose origin lacks `.sandcastle/gates.yaml` or `AGENTS.md`, whose `afk/setup` no longer merges into the default branch, or whose earlier worktree is still there. The agent writes those there (skills/own/afk-setup; it does not add Running unattended), and `plat setup --finish` commits them with a message naming what was added and replaced, pushes each to `afk/setup`, has the platform run its gate (`plat repo check`), removes the worktrees that pass, and runs `plat doctor`: no pull request. Every spec's integration branch in a repo starts with the repo's `afk/setup` merged onto the default branch's head (the setup commit, ADR 0006), so the gate and the agents read the setup and it reaches the default branch with the spec's pull request; once the default branch has it, there is no setup commit. What only the planning reads (`.afk/issue-tracker.md`, `.afk/planning.md`, `.afk/domain.md`, `.afk/skills/`) stays on the planning machine, in the person's own checkout of the planning repo, kept out of git by `.git/info/exclude` (ADR 0007, ADR 0014): the person plans there on any branch with `/afk-grill-with-docs`, and each planning machine does the two steps once (a project set up already only gets this machine's part: 本机已就绪). After the platform is upgraded, planning machines follow by themselves: before a command, plat compares itself with the plat the platform hands out (`GET /version`'s `platFingerprint`), replaces itself when they differ and runs the command again; the new plat writes the `afk-*` skills again where they are and rewrites `.afk/`, and says in a few lines what changed. The API refuses a spec, ticket files or a confirm from an older plat (409 `plat-outdated`), and the planning conventions have the agent run `plat sync` before planning. A repo added later is set up by the planning agent when a ticket first needs it (plat says the repo does not belong to the project, and the agent follows `.agents/skills/afk-setup/SKILL.md`, which runs `plat setup --with` that repo); `plat spec confirm` refuses to start while a ticket's repo has no `.sandcastle/gates.yaml` on its default branch or on `afk/setup`. End-to-end environments are not set up here: a spec that needs one adds it as tickets (the tracker doc's "Integration tickets"), and `plat tickets import` warns when one is missing. The sandbox image is the platform's, shared by every repo.

**A first spec** (`pnpm plat …` talks to `--api-url`, else `$AFK_API_URL`, else the address `plat connect` remembered, else `http://127.0.0.1:3000`; add `--json` for machine output)

```sh
(cd <afk-pilot-backend checkout> && node <afk-platform>/packages/cli/src/bin.ts init)   # registers project and repo, writes .afk/issue-tracker.md; run it in the repo, not through pnpm, which changes directory
pnpm plat spec create --project 1 --type feature --title "订单备注" --file spec.md
pnpm plat tickets import S-1 docs/specs/m1-acceptance/tickets
pnpm plat spec confirm S-1     # the scheduler starts; watch it on the page or with: pnpm plat spec show S-1
```

`plat init` (run in the planning repo, `--with <path>[=<name>]` for each other repo) reads each repo's address, code host, default branch and, for the planning repo, its single openapi file from git; it shows the plan (`--dry-run` stops there), asks once, registers what is not registered yet (a registered repo is found by its address and keeps its name and settings), writes `.afk/issue-tracker.md`, `.afk/planning.md` and `.afk/domain.md` on this machine only: files the repo does not track go to its `.git/info/exclude`, and none of this is written into `AGENTS.md`, `docs/agents/` or local rule files (a repo that already tracks a `.afk/` path is left alone, `plat doctor` flags it), and prints whether the GitHub App can work on each repo. A repo is known by its name (`--role` still works as another word for `--name`); the name is what `repo:` in the ticket file says. The contract path belongs to the repo that owns the contract: set it with `plat repo edit <name> --project <id> --contract-path <path>`, change it the same way, or pass `--contract-path ""` to clear it. Other project settings are edited in place with `pnpm plat project edit 1 --max-concurrency 3`. Only the options given change (`--protected-path` replaces the whole list, `--limit name=value` is merged with the limits already set; `--budget-limit` too). Tickets already made keep what they have; bundles built afterwards use the new values. `plat project create/edit --contract-path` is refused with a pointer to `plat repo edit`.

**Adding to a confirmed spec**: `pnpm plat tickets import S-1 more --append` (`more` is a directory of ticket files) adds tickets and edges to a spec that is running (or planned, or paused); they take effect at once and nothing is asked again. The file may name existing tickets as `T-<n>` in `blocked_by` / `contract`, and `blocks: [T-<n>]` in a file makes the new ticket block an existing pending or blocked one (only a plain blocking edge: a contract edge cannot point at an existing ticket; an edge between two existing tickets is refused). The whole merged graph is checked, cancelled tickets left out. Appending a contract ticket prints which tickets still stand on the old contract. A finished ticket is never reopened. **To split a ticket**: append the new tickets, then `pnpm plat ticket cancel T-n` on the old one.

**Editing a ticket**: `pnpm plat ticket view T-3 --md > t.md` prints the ticket file (the same text the agent reads as `/context/ticket.md`), and `pnpm plat ticket edit T-3 --file t.md` changes the content of a pending, blocked or taken-over ticket from such a file (`title`, the body, `modules`, `protected_paths_ok`; the acceptance criteria are read again from the body); the content version goes up by one if anything changed and the ticket keeps its state, so a blocked ticket is still retried by hand. The repo, type, dependencies, contract, `refs` and `environment` may be left out of the file, and written must equal the ticket's; they cannot be changed: cancel the ticket and append a new one. Every version is kept: `pnpm plat ticket view T-3 --version 1` shows the content the ticket had then.

**Merge order and draft pull requests**: all of a spec's pull requests are opened together, but the repo that uses another repo's contract (a contract edge from X's ticket to Y's) is opened as a **draft** until X's pull request is merged. Repos with no contract relation have no order and no draft. When a look at the host sees X merged, a `pr-ready` job turns Y's draft ready (GitHub lets the App turn a draft ready only with a token that writes both pull requests and contents, so the job asks for both; seen on the pilot repos with the App's `pull_requests: write` and `contents: write`. If the host refuses, the job fails three times, a minute apart, and `plat blocked` lists the pull request: turn it ready by hand and the next look at the host takes note). `plat spec show` and the spec page list the pull requests in merge order, each with draft/ready and what it waits for.

**Read-only snapshots (`refs:`)**: a ticket that lists `refs: [repo…]` gets each of those repos at `/refs/<repo>/` in the agent's sandbox, read-only, at the head of that repo's integration branch for the spec (the head of its default branch when nothing of the spec has merged there). The worker keeps them under `~/.afk/snapshots/<repo>@<sha>` and deletes the ones unused for 7 days when it starts. Known limits: submodules are not exported, and Git LFS files are not expanded (you get the pointer files).

## Run the checks

```sh
pnpm install
pnpm check      # typecheck + test + lint
```

Single steps: `pnpm typecheck`, `pnpm test`, `pnpm lint`. Tests write JUnit XML to `reports/junit.xml`.

## Gate config

`.sandcastle/gates.yaml` lists `setup`, `typecheck`, `test` (with JUnit path) and `lint`, in the M0 draft format from design.md.

## Sandbox image

`.sandcastle/Dockerfile` is the one sandbox image both projects use: Node 22, the pinned Cursor CLI, pnpm, Go (`ARG GO_VERSION`), a PostgreSQL server (so this repo's gate can start a throwaway instance with `scripts/pg-temp.sh`), and Playwright Chromium (pilot frontend e2e). The sandbox has no Docker, so the image is built on the worker's machine:

```sh
scripts/check-sandbox-image.sh    # unattended: build, check the toolchain, run this repo's gate, the pilot frontend gate, and shop e2e
scripts/verify-sandbox-image.sh   # the same checks, one confirmed stage at a time
```

Both tag `sandcastle:afk-platform` (the worker's default). Bump `ARG CURSOR_CLI_VERSION`, `ARG GO_VERSION`, or `ARG PLAYWRIGHT_VERSION` in the Dockerfile and rebuild to change versions. Results go to `reports/sandbox-image.env`.
