import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join, relative } from "node:path";
import { gitOrThrow } from "@afk/pipeline";
import { skillFile } from "@afk/shared/skills-lib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type PlatWorkspace, platWorkspace } from "../test/plat-workspace.ts";

// `plat init` against the real HTTP API and a real Postgres, in real git checkouts (test/plat-workspace.ts).

let ws: PlatWorkspace;

beforeEach(async () => {
  ws = await platWorkspace();
});
afterEach(async () => {
  await ws.close();
});

const checkout: PlatWorkspace["checkout"] = (...args) => ws.checkout(...args);
const plat: PlatWorkspace["plat"] = (...args) => ws.plat(...args);

async function project(id: number) {
  const response = await fetch(`${ws.api.url}/projects/${id}`);
  return { status: response.status, body: await response.json() };
}

const trackerDoc = (dir: string) =>
  readFileSync(join(dir, ".afk/issue-tracker.md"), "utf8");

function worktreeFiles(root: string): Set<string> {
  const out = new Set<string>();
  const walk = (dir: string) => {
    for (const name of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, name.name);
      const rel = relative(root, full).split("\\").join("/");
      if (rel === ".git" || rel.startsWith(".git/")) continue;
      if (name.isDirectory() && !name.isSymbolicLink()) walk(full);
      else out.add(rel);
    }
  };
  walk(root);
  return out;
}

function isAllowedPlatWrite(path: string): boolean {
  if (path === ".afk" || path.startsWith(".afk/")) return true;
  return /(?:^|\/)skills\/afk-[^/]+(?:\/|$)/.test(path);
}

describe("plat init on a code host the platform cannot work on", () => {
  const projects = async () =>
    (await (await fetch(`${ws.api.url}/projects`)).json()).projects;

  it("stops before registering anything, and says where to put the GitLab token", async () => {
    const api = checkout("api", "https://git.corp.example/team/sub/api.git");
    const result = await plat(api.dir, ["init", "--yes"]);
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain(
      "api 在 git.corp.example，平台没有这台主机的凭据",
    );
    expect(result.stderr).toContain(
      "把 GitLab 的 PAT 放到 `~/.afk/secrets/gitlab/git.corp.example`，重启 worker 后再跑 /afk-setup",
    );
    expect(await projects()).toEqual([]);
  });

  it("stops before registering anything when the repos are on different kinds of host", async () => {
    const backend = checkout("backend", "https://github.com/acme/backend.git");
    const frontend = checkout(
      "frontend",
      "https://gitlab.com/acme/frontend.git",
    );
    const result = await plat(backend.dir, [
      "init",
      "--with",
      frontend.dir,
      "--yes",
    ]);
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain("backend 在 GitHub，frontend 在 GitLab");
    expect(result.stderr).toContain("搬到同一种托管，或为它单独建项目");
    expect(await projects()).toEqual([]);
  });

  it("registers a repo on a GitLab host whose name does not say so as GitLab, nested groups and all", async () => {
    await fetch(`${ws.api.url}/worker/hosts`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        workerId: "w1",
        hosts: [{ host: "git.corp.example", kind: "gitlab" }],
      }),
    });
    const api = checkout("api", "git@git.corp.example:team/sub/api.git");
    const result = await plat(api.dir, ["init", "--yes"]);
    expect(result.stderr).toBe("");
    expect((await project(1)).body.repos).toMatchObject([
      {
        name: "api",
        url: "https://git.corp.example/team/sub/api.git",
        hostKind: "gitlab",
      },
    ]);
  });
});

describe("plat init", () => {
  it("registers a new project with the planning repo and the repos given, and writes the tracker doc", async () => {
    const backend = checkout(
      "afk-pilot-backend",
      "git@github.com:acme/afk-pilot-backend.git",
      { "openapi/openapi.yaml": "openapi: 3.1.0\n", "README.md": "b\n" },
    );
    const frontend = checkout(
      "afk-pilot-frontend",
      "https://github.com/acme/afk-pilot-frontend.git",
      { "contract/openapi.yaml": "openapi: 3.1.0\n", "README.md": "f\n" },
      { defaultBranch: "trunk" },
    );

    const result = await plat(backend.dir, [
      "init",
      "--with",
      frontend.dir,
      "--yes",
    ]);

    expect(result.stderr).toBe("");
    expect(result.code).toBe(0);
    expect(await project(1)).toEqual({
      status: 200,
      body: {
        id: 1,
        name: "afk-pilot-backend",
        defaultAgent: null,
        feishuChatId: null,
        ticketReview: "spec",
        stageModels: {},
        tidy: true,
        repos: [
          {
            name: "afk-pilot-backend",
            url: "https://github.com/acme/afk-pilot-backend.git",
            defaultBranch: "main",
            contractPath: "openapi/openapi.yaml",
            hostKind: "github",
          },
          {
            name: "afk-pilot-frontend",
            url: "https://github.com/acme/afk-pilot-frontend.git",
            defaultBranch: "trunk",
            contractPath: null,
            hostKind: "github",
          },
        ],
      },
    });
    const doc = trackerDoc(backend.dir);
    expect(doc.split("\n")[0]).toMatch(
      / project 1 repo afk-pilot-backend -->$/,
    );
    expect(doc).toContain("afk-pilot-frontend");
    expect(existsSync(join(frontend.dir, ".afk/issue-tracker.md"))).toBe(false);
    expect(result.stdout).not.toContain("git add");
  });

  it("run again, finds the project through the tracker doc, keeps registered names and adds only the new repo", async () => {
    const backend = checkout("backend", "https://github.com/acme/backend.git", {
      "openapi.yaml": "openapi: 3.1.0\n",
    });
    const web = checkout("web", "https://github.com/acme/web.git");
    const admin = checkout("admin", "https://github.com/acme/admin.git");
    await plat(backend.dir, ["init", "--with", `${web.dir}=frontend`, "--yes"]);

    const again = await plat(backend.dir, [
      "init",
      "--with",
      `${web.dir}=renamed`,
      "--with",
      admin.dir,
      "--yes",
    ]);

    expect(again.code).toBe(0);
    expect(again.stdout).toContain("already registered as frontend");
    expect(again.stdout).toContain("registered: admin");
    expect(again.stdout).toContain(
      "tracker doc .afk/issue-tracker.md: updated",
    );
    const { body } = await project(1);
    expect(body.repos.map((r: { name: string }) => r.name)).toEqual([
      "backend",
      "frontend",
      "admin",
    ]);
    expect((await project(2)).status).toBe(404);

    const third = await plat(backend.dir, [
      "init",
      "--with",
      web.dir,
      "--with",
      admin.dir,
    ]);
    expect(third.code).toBe(0);
    expect(third.questions).toEqual([]);
    expect(third.stdout).toContain(
      "nothing to register and the agent docs are up to date",
    );
  });

  it("without a tracker doc, finds the project the planning repo is registered in by its address, however it is spelt", async () => {
    const backend = checkout(
      "afk-pilot-backend",
      "git@github.com:acme/afk-pilot-backend.git",
    );
    const frontend = checkout(
      "afk-pilot-frontend",
      "https://github.com/acme/afk-pilot-frontend.git",
    );
    await plat(backend.dir, ["project", "create", "shop"]);
    await plat(backend.dir, [
      "repo",
      "add",
      "--project",
      "1",
      "--name",
      "backend",
      "--url",
      "https://github.com/acme/afk-pilot-backend",
    ]);

    const result = await plat(backend.dir, [
      "init",
      "--with",
      `${frontend.dir}=frontend`,
      "--yes",
    ]);

    expect(result.code).toBe(0);
    const { body } = await project(1);
    expect(body.name).toBe("shop");
    expect(body.repos.map((r: { name: string }) => r.name)).toEqual([
      "backend",
      "frontend",
    ]);
    expect(trackerDoc(backend.dir).split("\n")[0]).toMatch(
      / project 1 repo backend -->$/,
    );
  });

  it("shows the plan with the default protected path and what each repo lacks, and on no registers and writes nothing", async () => {
    const backend = checkout("backend", "https://github.com/acme/backend.git", {
      ".sandcastle/gates.yaml": "version: 1\n",
      ".sandcastle/integration/compose.yaml": "services: {}\n",
      "README.md": "b\n",
    });

    const result = await plat(backend.dir, ["init"], false);

    expect(result.code).toBe(0);
    expect(result.questions).toHaveLength(1);
    expect(result.stdout).toContain(
      "project: new, backend (protected paths: .github/**)",
    );
    expect(result.stdout).toContain("readiness: missing AGENTS.md");
    expect(result.stdout).toContain("has .sandcastle/integration/compose.yaml");
    expect(result.stdout).toContain("nothing done");
    expect((await project(1)).status).toBe(404);
    expect(existsSync(join(backend.dir, ".afk/issue-tracker.md"))).toBe(false);
  });

  it("does not print GitHub-only steps for a GitLab project", async () => {
    const web = checkout("web", "https://gitlab.com/acme/web.git");

    const result = await plat(web.dir, ["init", "--yes"]);

    expect(result.code).toBe(0);
    expect(result.stdout).not.toContain("GitHub App");
    expect(result.stdout).not.toContain(".github/**");
    expect(result.stdout).not.toContain("gh auth");
    expect(result.stdout).not.toContain("gh label");
    expect(result.stdout).toContain(
      "project: new, web (protected paths: .gitlab-ci.yml)",
    );
    const doc = trackerDoc(web.dir);
    expect(doc).not.toMatch(/pull request/i);
    expect(doc).not.toContain(".github/");
    expect(doc).not.toContain("## On GitLab");
  });

  it("with --dry-run shows the plan without asking, registers and writes nothing, and succeeds", async () => {
    const backend = checkout("backend", "https://github.com/acme/backend.git", {
      "AGENTS.md": "# agents\n",
    });

    const result = await plat(backend.dir, ["init", "--dry-run"], "nobody");

    expect(result.stderr).toBe("");
    expect(result.code).toBe(0);
    expect(result.questions).toEqual([]);
    expect(result.stdout).toContain("project: new, backend");
    expect(result.stdout).toContain(
      "readiness: missing .sandcastle/gates.yaml\n",
    );
    expect(result.stdout).toContain("dry run: nothing registered or written");
    expect((await project(1)).status).toBe(404);
    expect(existsSync(join(backend.dir, ".afk/issue-tracker.md"))).toBe(false);
  });

  it("does not register without a yes when nobody can answer", async () => {
    const backend = checkout("backend", "https://github.com/acme/backend.git");
    const result = await plat(backend.dir, ["init"], "nobody");

    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain(
      "plat init asks before it registers: run it in a terminal, or pass --yes",
    );
    expect((await project(1)).status).toBe(404);
  });

  it("sets the contract path only from a single openapi file or --contract-path, and reports a registered one that differs instead of changing it", async () => {
    const files = {
      "openapi/openapi.yaml": "openapi: 3.1.0\n",
      "docs/openapi-v0.json": "{}\n",
    };
    const backend = checkout(
      "backend",
      "https://github.com/acme/backend.git",
      files,
    );

    const several = await plat(backend.dir, ["init", "--yes"]);
    expect(several.stdout).toContain(
      "several openapi files (docs/openapi-v0.json, openapi/openapi.yaml), so no contract path",
    );
    expect((await project(1)).body.repos[0].contractPath).toBeNull();

    const other = checkout("other", "https://github.com/acme/other.git", files);
    await plat(other.dir, [
      "init",
      "--contract-path",
      "openapi/openapi.yaml",
      "--yes",
    ]);
    expect((await project(2)).body.repos[0].contractPath).toBe(
      "openapi/openapi.yaml",
    );

    const again = await plat(backend.dir, [
      "init",
      "--contract-path",
      "openapi/openapi.yaml",
      "--yes",
    ]);
    expect(again.stdout).toContain(
      "plat repo edit backend --project 1 --contract-path openapi/openapi.yaml",
    );
    expect((await project(1)).body.repos[0].contractPath).toBeNull();
  });

  it("takes main as the default branch, marked unconfirmed, when the remote cannot be asked", async () => {
    const backend = checkout(
      "backend",
      "https://github.com/acme/backend.git",
      { "README.md": "b\n" },
      { defaultBranch: "trunk", reachable: false },
    );

    const result = await plat(backend.dir, ["init", "--yes"]);

    expect(result.code).toBe(0);
    expect(result.stdout).toContain("branch main (unconfirmed)");
    expect((await project(1)).body.repos[0].defaultBranch).toBe("main");
  });

  it("asks only about the tracker doc when every repo is registered and the doc is out of date", async () => {
    const backend = checkout("backend", "https://github.com/acme/backend.git");
    await plat(backend.dir, ["init", "--yes"]);
    const docPath = join(backend.dir, ".afk/issue-tracker.md");
    const generated = readFileSync(docPath, "utf8");
    writeFileSync(docPath, `${generated}\nedited by hand\n`);

    const result = await plat(backend.dir, ["init"], true);

    expect(result.questions).toEqual(["Write the agent docs?"]);
    expect(result.stdout).toContain(".afk/issue-tracker.md: updated");
    expect(readFileSync(docPath, "utf8")).toBe(generated);
  });

  it("writes the planning files only on this machine: in the checkout, kept out of git by .git/info/exclude, AGENTS.md untouched", async () => {
    const backend = checkout("backend", "https://github.com/acme/backend.git", {
      "AGENTS.md": "# agents\n",
    });

    const result = await plat(backend.dir, ["init", "--yes"]);

    expect(result.code).toBe(0);
    const read = (path: string) =>
      readFileSync(join(backend.dir, path), "utf8");
    expect(read(".afk/domain.md")).toBe(
      skillFile("setup-matt-pocock-skills/domain.md"),
    );
    expect(existsSync(join(backend.dir, "docs/agents/triage-labels.md"))).toBe(
      false,
    );
    expect(read("AGENTS.md")).toBe("# agents\n");
    expect(existsSync(join(backend.dir, "CLAUDE.local.md"))).toBe(false);
    expect(
      existsSync(join(backend.dir, ".cursor/rules/afk-platform.mdc")),
    ).toBe(false);
    expect(gitOrThrow(backend.dir, ["status", "--porcelain"])).toBe("");
    const exclude = read(".git/info/exclude");
    for (const path of [
      "/.afk/",
      "/.agents/skills/afk-*",
      "/.claude/skills/afk-*",
    ])
      expect(exclude.split("\n")).toContain(path);
    expect(result.stdout).toContain(".afk/domain.md: new");
    expect(result.stdout).toContain(".afk/planning.md: new");
    expect(result.stdout).toContain("on this machine only");

    const again = await plat(backend.dir, ["init"]);
    expect(again.stdout).toContain(
      "nothing to register and the agent docs are up to date",
    );
    await plat(backend.dir, ["init", "--yes"]);
    expect(read(".git/info/exclude")).toBe(exclude);
  });

  it("writes .afk/ platform files and the three exclude lines, and keeps the old tracker the full document", async () => {
    const backend = checkout("backend", "https://github.com/acme/backend.git", {
      "AGENTS.md": "# agents\n",
    });

    const result = await plat(backend.dir, ["init", "--yes"]);

    expect(result.code).toBe(0);
    const read = (path: string) =>
      readFileSync(join(backend.dir, path), "utf8");
    const afkTracker = read(".afk/issue-tracker.md");
    expect(afkTracker.split("\n")[0]).toMatch(/^<!-- plat tracker-doc /);
    expect(afkTracker).toContain("## On the platform (`plat`)");
    expect(afkTracker).not.toContain("| A skill says");
    expect(afkTracker).not.toContain("wayfinder: the map");
    expect(afkTracker).not.toContain("## On GitHub");
    expect(existsSync(join(backend.dir, "docs/agents/issue-tracker.md"))).toBe(
      false,
    );
    const planning = read(".afk/planning.md");
    expect(planning).toContain("/afk-grill-with-docs");
    expect(planning).toContain("/afk-to-spec");
    expect(planning).toContain("/afk-to-tickets");
    expect(planning).toContain(
      "术语和已定决策看 `docs/agents/domain.md`，没有就看 `.afk/domain.md`。",
    );
    expect(planning).not.toContain("领域文档");
    expect(planning).toContain("run `plat sync`");
    expect(planning).toContain("把清单给人看，问哪些是这次规划改的");
    expect(read(".afk/domain.md")).toBe(
      skillFile("setup-matt-pocock-skills/domain.md"),
    );
    const exclude = read(".git/info/exclude").split("\n");
    expect(exclude).toContain("/.afk/");
    expect(exclude).toContain("/.agents/skills/afk-*");
    expect(exclude).toContain("/.claude/skills/afk-*");
    expect(exclude).not.toContain("/.cursor/skills/afk-*");
    expect(gitOrThrow(backend.dir, ["status", "--porcelain"])).toBe("");
  });

  it("writes only .afk/ and afk-* skill paths into the worktree", async () => {
    const backend = checkout("backend", "https://github.com/acme/backend.git");
    const before = worktreeFiles(backend.dir);

    expect((await plat(backend.dir, ["init", "--yes"])).code).toBe(0);
    expect((await plat(backend.dir, ["sync"])).code).toBe(0);

    const added = [...worktreeFiles(backend.dir)].filter((p) => !before.has(p));
    expect(added.length).toBeGreaterThan(0);
    expect(added.filter((p) => !isAllowedPlatWrite(p))).toEqual([]);
  });

  it("leaves a committed GitHub tracker, CLAUDE.md Agent skills, and untracked native skills byte-identical across init, sync, update and self-update", async () => {
    const github = `# Issue tracker: GitHub\n\nIssues live on GitHub.\n`;
    const claude =
      "# Shop\n\n## Agent skills\n\nSee `docs/agents/issue-tracker.md`.\n\n## Style\n\nTabs.\n";
    const backend = checkout("backend", "https://github.com/acme/backend.git", {
      "CLAUDE.md": claude,
      "docs/agents/issue-tracker.md": github,
    });
    mkdirSync(join(backend.dir, ".agents/skills/to-spec"), { recursive: true });
    writeFileSync(
      join(backend.dir, ".agents/skills/to-spec/SKILL.md"),
      "native to-spec\nedited line\n",
    );
    const status = () =>
      gitOrThrow(backend.dir, [
        "status",
        "--porcelain",
        "--untracked-files=all",
      ]);
    const before = status();
    expect(before).toContain(".agents/skills/to-spec/SKILL.md");
    const bytes = {
      tracker: readFileSync(
        join(backend.dir, "docs/agents/issue-tracker.md"),
        "utf8",
      ),
      claude: readFileSync(join(backend.dir, "CLAUDE.md"), "utf8"),
      skill: readFileSync(
        join(backend.dir, ".agents/skills/to-spec/SKILL.md"),
        "utf8",
      ),
    };

    for (const args of [
      ["init", "--yes"],
      ["sync"],
      ["update"],
    ] as string[][]) {
      expect((await plat(backend.dir, args)).code).toBe(0);
    }
    expect(
      (
        await plat(backend.dir, ["project", "show", "1"], undefined, {
          env: { AFK_PLAT_UPDATED_FROM: "0.2.0" },
          platPath: "",
        })
      ).code,
    ).toBe(0);

    expect(status()).toBe(before);
    expect(
      readFileSync(join(backend.dir, "docs/agents/issue-tracker.md"), "utf8"),
    ).toBe(bytes.tracker);
    expect(readFileSync(join(backend.dir, "CLAUDE.md"), "utf8")).toBe(
      bytes.claude,
    );
    expect(
      readFileSync(
        join(backend.dir, ".agents/skills/to-spec/SKILL.md"),
        "utf8",
      ),
    ).toBe(bytes.skill);
  });

  it("shows native docs/agents files in git status and still recognizes the project from .afk/", async () => {
    const backend = checkout("backend", "https://github.com/acme/backend.git");
    expect((await plat(backend.dir, ["init", "--yes"])).code).toBe(0);
    mkdirSync(join(backend.dir, "docs/agents"), { recursive: true });
    writeFileSync(
      join(backend.dir, "docs/agents/issue-tracker.md"),
      `# Issue tracker: GitHub\n\nIssues live on GitHub.\n`,
    );
    writeFileSync(
      join(backend.dir, "docs/agents/domain.md"),
      "native domain\n",
    );

    const status = gitOrThrow(backend.dir, [
      "status",
      "--porcelain",
      "--untracked-files=all",
    ]);
    expect(status).toContain("docs/agents/issue-tracker.md");
    expect(status).toContain("docs/agents/domain.md");

    expect((await plat(backend.dir, ["sync"])).code).toBe(0);
    const created = await plat(backend.dir, [
      "spec",
      "create",
      "--project",
      "1",
      "--type",
      "feature",
      "--title",
      "Export",
      "--slug",
      "export",
    ]);
    expect(created.code).toBe(0);
    expect(created.stdout).toMatch(/^S-\d/);
    expect(
      readFileSync(join(backend.dir, "docs/agents/issue-tracker.md"), "utf8"),
    ).toContain("Issues live on GitHub");
    expect(
      readFileSync(join(backend.dir, ".afk/issue-tracker.md"), "utf8"),
    ).toMatch(/^<!-- plat tracker-doc /);
  });

  it("does not write .afk/domain.md when the repo already has docs/agents/domain.md, and adds the cursor exclude line when that skills dir is in use", async () => {
    const backend = checkout("backend", "https://github.com/acme/backend.git", {
      "docs/agents/domain.md": "our own domain rules\n",
      ".cursor/skills/.keep": "x\n",
    });

    const result = await plat(backend.dir, ["init", "--yes"]);

    expect(result.code).toBe(0);
    expect(existsSync(join(backend.dir, ".afk/domain.md"))).toBe(false);
    expect(
      readFileSync(join(backend.dir, "docs/agents/domain.md"), "utf8"),
    ).toBe("our own domain rules\n");
    expect(
      readFileSync(join(backend.dir, ".git/info/exclude"), "utf8").split("\n"),
    ).toContain("/.cursor/skills/afk-*");
  });

  it("tells the planning agent to show confirm's local-change list to the person and ask which files this planning changed", async () => {
    const backend = checkout("backend", "https://github.com/acme/backend.git");

    await plat(backend.dir, ["init", "--yes"]);

    const planning = readFileSync(
      join(backend.dir, ".afk/planning.md"),
      "utf8",
    );
    expect(planning).toContain("把清单给人看，问哪些是这次规划改的");
    expect(planning).toContain("--send");
    expect(planning).toContain("--keep-local");
  });

  it("puts back an exclude entry that went missing, without asking about anything else", async () => {
    const backend = checkout("backend", "https://github.com/acme/backend.git");
    await plat(backend.dir, ["init", "--yes"]);
    const path = join(backend.dir, ".git/info/exclude");
    writeFileSync(path, readFileSync(path, "utf8").replace("/.afk/\n", ""));

    const result = await plat(backend.dir, ["init", "--yes"]);

    expect(result.code).toBe(0);
    expect(readFileSync(path, "utf8").split("\n")).toContain("/.afk/");
    expect(gitOrThrow(backend.dir, ["status", "--porcelain"])).toBe("");
  });

  it("plat sync refreshes only .afk/ when the committed tracker is the GitHub edition", async () => {
    const backend = checkout("backend", "https://github.com/acme/backend.git");
    expect((await plat(backend.dir, ["init", "--yes"])).code).toBe(0);
    const github = `# Issue tracker: GitHub\n\nIssues live on GitHub.\n`;
    mkdirSync(join(backend.dir, "docs/agents"), { recursive: true });
    writeFileSync(join(backend.dir, "docs/agents/issue-tracker.md"), github);
    gitOrThrow(backend.dir, ["add", "-f", "docs/agents/issue-tracker.md"]);
    gitOrThrow(backend.dir, ["commit", "--quiet", "-m", "github tracker"]);
    const afkPath = join(backend.dir, ".afk/issue-tracker.md");
    const versionLine = readFileSync(afkPath, "utf8").split("\n")[0];
    writeFileSync(afkPath, `${versionLine}\nstale platform tracker\n`);

    const synced = await plat(backend.dir, ["sync"]);

    expect(synced.code).toBe(0);
    expect(
      readFileSync(join(backend.dir, "docs/agents/issue-tracker.md"), "utf8"),
    ).toBe(github);
    const afk = readFileSync(afkPath, "utf8");
    expect(afk).toMatch(/^<!-- plat tracker-doc /);
    expect(afk).toContain("## On the platform (`plat`)");
    expect(afk).not.toContain("| A skill says");
  });

  it("does not overwrite a .afk/ path git tracks", async () => {
    const backend = checkout("backend", "https://github.com/acme/backend.git");
    expect((await plat(backend.dir, ["init", "--yes"])).code).toBe(0);
    gitOrThrow(backend.dir, ["add", "-f", ".afk/planning.md"]);
    gitOrThrow(backend.dir, ["commit", "--quiet", "-m", "track afk planning"]);
    writeFileSync(join(backend.dir, ".afk/planning.md"), "the person's copy\n");

    const again = await plat(backend.dir, ["init", "--yes"]);

    expect(again.code).toBe(0);
    expect(readFileSync(join(backend.dir, ".afk/planning.md"), "utf8")).toBe(
      "the person's copy\n",
    );
  });

  it("refuses a new repo whose name the project already gives to another address", async () => {
    const backend = checkout("backend", "https://github.com/acme/backend.git");
    const web = checkout("web", "https://github.com/acme/web.git");
    const site = checkout("site", "https://github.com/other/web.git");
    await plat(backend.dir, ["init", "--with", web.dir, "--yes"]);

    const result = await plat(backend.dir, [
      "init",
      "--with",
      site.dir,
      "--yes",
    ]);

    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain(
      `the project already has a repo named web at another address; give this one another name: --with ${site.dir}=<name>`,
    );
    expect((await project(1)).body.repos).toHaveLength(2);
  });
});
