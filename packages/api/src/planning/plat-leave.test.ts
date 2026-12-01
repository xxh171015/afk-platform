import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { gitOrThrow } from "@afk/pipeline";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { OLD_SKILL_NAMES } from "../../../cli/src/old-layout.ts";
import { lastWrittenOldSkillFiles } from "../../../cli/src/old-layout-history.ts";
import { type PlatWorkspace, platWorkspace } from "../test/plat-workspace.ts";

// `plat leave` against the real HTTP API and a real Postgres, in real git checkouts (test/plat-workspace.ts).

let ws: PlatWorkspace;

beforeEach(async () => {
  ws = await platWorkspace();
});
afterEach(async () => {
  await ws.close();
});

const plat: PlatWorkspace["plat"] = (...args) => ws.plat(...args);

function snapshot(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (dir: string) => {
    for (const name of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, name.name);
      const rel = relative(root, full);
      if (rel === ".git") {
        const exclude = join(full, "info/exclude");
        if (existsSync(exclude))
          out[".git/info/exclude"] = readFileSync(exclude, "utf8");
        continue;
      }
      if (name.isSymbolicLink()) out[rel] = `-> ${readlinkSync(full)}`;
      else if (name.isDirectory()) walk(full);
      else if (name.isFile()) out[rel] = readFileSync(full, "utf8");
    }
  };
  walk(root);
  return out;
}

describe("plat leave --yes", () => {
  it("restores the worktree and exclude to how they were before plat init and plat sync", async () => {
    const backend = ws.checkout(
      "backend",
      "https://github.com/acme/backend.git",
    );
    const before = snapshot(backend.dir);

    await plat(backend.dir, ["init", "--yes"]);
    await plat(backend.dir, ["sync"]);
    mkdirSync(join(backend.dir, ".afk"), { recursive: true });
    writeFileSync(join(backend.dir, ".afk/issue-tracker.md"), "future\n");
    expect(existsSync(join(backend.dir, ".agents/skills/afk-setup"))).toBe(
      true,
    );
    expect(snapshot(backend.dir)).not.toEqual(before);

    const left = await plat(backend.dir, ["leave", "--yes"]);

    expect(left.code).toBe(0);
    expect(snapshot(backend.dir)).toEqual(before);
    expect(existsSync(join(backend.dir, ".agents"))).toBe(false);
    expect(existsSync(join(backend.dir, ".claude"))).toBe(false);
    expect(existsSync(join(backend.dir, ".afk"))).toBe(false);
    expect((await fetch(`${ws.api.url}/projects/1`)).status).toBe(200);
    expect(left.questions).toEqual([]);
    expect(left.stdout).toContain(join(ws.afkHome, "removed"));
    expect(left.stdout).toContain("project 1");
    expect(left.stdout).toContain("plat sync");
    expect(left.stdout).toContain("plat setup");
  });

  it("deletes afk-* skills, their links, and .afk/skills/", async () => {
    const backend = await joinedCheckout("afk-gone");
    expect(
      existsSync(join(backend.dir, ".agents/skills/afk-to-spec/SKILL.md")),
    ).toBe(true);
    expect(existsSync(join(backend.dir, ".claude/skills/afk-to-spec"))).toBe(
      true,
    );
    expect(existsSync(join(backend.dir, ".afk/skills/grilling/SKILL.md"))).toBe(
      true,
    );

    const left = await plat(backend.dir, ["leave", "--yes"]);

    expect(left.code).toBe(0);
    expect(existsSync(join(backend.dir, ".agents/skills/afk-to-spec"))).toBe(
      false,
    );
    expect(existsSync(join(backend.dir, ".claude/skills/afk-to-spec"))).toBe(
      false,
    );
    expect(existsSync(join(backend.dir, ".afk"))).toBe(false);
  });

  it("on a mixed old+new repo deletes .afk/, the new exclude lines, and the old layout", async () => {
    const backend = await joinedCheckout("mixed");
    plantOldLayout(backend.dir, 1, "mixed");
    const exclude = readFileSync(
      join(backend.dir, ".git/info/exclude"),
      "utf8",
    ).split("\n");
    expect(exclude).toContain("/.afk/");
    expect(exclude).toContain("/.agents/skills/afk-*");
    expect(exclude).toContain("/.claude/skills/afk-*");
    expect(existsSync(join(backend.dir, ".afk/issue-tracker.md"))).toBe(true);
    expect(existsSync(join(backend.dir, "docs/agents/issue-tracker.md"))).toBe(
      true,
    );

    const left = await plat(backend.dir, ["leave", "--yes"]);

    expect(left.code).toBe(0);
    expect(existsSync(join(backend.dir, ".afk"))).toBe(false);
    expect(existsSync(join(backend.dir, "docs/agents/issue-tracker.md"))).toBe(
      false,
    );
    const after = existsSync(join(backend.dir, ".git/info/exclude"))
      ? readFileSync(join(backend.dir, ".git/info/exclude"), "utf8").split("\n")
      : [];
    expect(after).not.toContain("/.afk/");
    expect(after).not.toContain("/.agents/skills/afk-*");
    expect(after).not.toContain("/.claude/skills/afk-*");
  });

  it("on old layout prints that commands were renamed, leftover files, and not to keep using old commands in open sessions", async () => {
    const backend = ws.checkout(
      "renamed",
      "https://github.com/acme/renamed.git",
    );
    await plat(backend.dir, ["init", "--yes"]);
    plantOldLayout(backend.dir, 1, "renamed");
    writeFileSync(
      join(backend.dir, ".agents/skills/to-spec/SKILL.md"),
      "a hand-edited to-spec\n",
    );

    const left = await plat(backend.dir, ["leave", "--yes"]);

    expect(left.code).toBe(0);
    expect(left.stdout).toContain("命令改名了：");
    expect(left.stdout).toContain("/afk-to-spec");
    expect(left.stdout).toContain("已经开着的会话不要继续用旧命令");
    expect(left.stdout).toContain("content is not a version plat has written");
    expect(left.stdout).toContain("npx skills@latest add mattpocock/skills");
    expect(
      readFileSync(
        join(backend.dir, ".agents/skills/to-spec/SKILL.md"),
        "utf8",
      ),
    ).toBe("a hand-edited to-spec\n");
  });

  it("leave then sync then setup on an old-layout repo leaves only the new layout and still recognizes the project", async () => {
    const backend = ws.checkout(
      "migrate",
      "https://github.com/acme/migrate.git",
    );
    expect((await plat(backend.dir, ["init", "--yes"])).code).toBe(0);
    plantOldLayout(backend.dir, 1, "migrate");

    expect((await plat(backend.dir, ["leave", "--yes"])).code).toBe(0);
    expect((await plat(backend.dir, ["sync"])).code).toBe(0);
    expect((await plat(backend.dir, ["setup"])).code).toBe(0);

    expect(existsSync(join(backend.dir, ".afk/issue-tracker.md"))).toBe(true);
    expect(existsSync(join(backend.dir, ".agents/skills/afk-setup"))).toBe(
      true,
    );
    expect(existsSync(join(backend.dir, ".agents/skills/to-spec"))).toBe(false);
    expect(existsSync(join(backend.dir, "docs/agents/issue-tracker.md"))).toBe(
      false,
    );
    expect(existsSync(join(backend.dir, "CLAUDE.local.md"))).toBe(false);
    const shown = await plat(backend.dir, ["project", "show", "1"]);
    expect(shown.code).toBe(0);
    expect(shown.stdout).toContain("migrate");
  });

  it("leave --yes on an old-only checkout restores the worktree and exclude", async () => {
    const backend = ws.checkout(
      "old-only",
      "https://github.com/acme/old-only.git",
    );
    const before = snapshot(backend.dir);
    plantOldLayout(backend.dir, 1, "old-only");

    const left = await plat(backend.dir, ["leave", "--yes"]);

    expect(left.code).toBe(0);
    expect(snapshot(backend.dir)).toEqual(before);
  });
});

async function joinedCheckout(folder = "backend") {
  const backend = ws.checkout(folder, `https://github.com/acme/${folder}.git`);
  await plat(backend.dir, ["init", "--yes"]);
  await plat(backend.dir, ["sync"]);
  return backend;
}

function plantOldLayout(dir: string, project = 1, repo = "backend") {
  mkdirSync(join(dir, "docs/agents"), { recursive: true });
  writeFileSync(
    join(dir, "docs/agents/issue-tracker.md"),
    `<!-- plat tracker-doc 0.3.0 skills mattpocock/skills@deadbeef project ${project} repo ${repo} -->\nold tracker\n`,
  );
  writeFileSync(
    join(dir, "CLAUDE.local.md"),
    "## Planning on this machine\n\n- older rules\n",
  );
  mkdirSync(join(dir, ".cursor/rules"), { recursive: true });
  writeFileSync(
    join(dir, ".cursor/rules/afk-platform.mdc"),
    "---\nalwaysApply: true\n---\n\n## Planning on this machine\n",
  );
  for (const name of OLD_SKILL_NAMES) {
    const files = lastWrittenOldSkillFiles(name);
    for (const [rel, text] of Object.entries(files)) {
      const full = join(dir, ".agents/skills", name, rel);
      mkdirSync(join(full, ".."), { recursive: true });
      writeFileSync(full, text);
    }
  }
}

describe("plat leave asks once, and --json lists the same inventory", () => {
  it("asks one confirm question and removes only when the person says yes", async () => {
    const backend = await joinedCheckout("shop");
    const installed = snapshot(backend.dir);

    const refused = await plat(backend.dir, ["leave"], false);
    expect(refused.code).toBe(0);
    expect(refused.questions).toEqual([
      "Remove the platform's files from this repo on this machine?",
    ]);
    expect(refused.stdout).toContain("nothing done");
    expect(snapshot(backend.dir)).toEqual(installed);

    const accepted = await plat(backend.dir, ["leave"], true);
    expect(accepted.code).toBe(0);
    expect(accepted.questions).toEqual([
      "Remove the platform's files from this repo on this machine?",
    ]);
    expect(existsSync(join(backend.dir, ".agents/skills/afk-setup"))).toBe(
      false,
    );
  });

  it("with --json prints the inventory; without a terminal and without --yes lists it and writes nothing", async () => {
    const backend = await joinedCheckout("listed");
    plantOldLayout(backend.dir, 1, "listed");
    mkdirSync(ws.afkHome, { recursive: true });
    writeFileSync(join(ws.afkHome, "plat.json"), '{ "apiUrl": "kept" }\n');
    const installed = snapshot(backend.dir);

    const listed = await plat(backend.dir, ["leave", "--json"], "nobody");
    expect(listed.code).toBe(0);
    expect(listed.questions).toEqual([]);
    const body = JSON.parse(listed.stdout) as {
      remove: string[];
      removedTo?: string;
    };
    expect(body.remove).toContain(".agents/skills/afk-setup");
    expect(body.remove).toContain("docs/agents/issue-tracker.md");
    expect(body.removedTo).toBeUndefined();
    expect(snapshot(backend.dir)).toEqual(installed);

    const applied = await plat(backend.dir, ["leave", "--json", "--yes"]);
    expect(applied.code).toBe(0);
    const done = JSON.parse(applied.stdout) as {
      remove: string[];
      removedTo: string;
    };
    expect(done.remove).toEqual(body.remove);
    expect(done.removedTo.startsWith(join(ws.afkHome, "removed"))).toBe(true);
    expect(existsSync(join(backend.dir, ".agents"))).toBe(false);
    expect(readFileSync(join(ws.afkHome, "plat.json"), "utf8")).toBe(
      '{ "apiUrl": "kept" }\n',
    );
  });
});

const repoRoot = fileURLToPath(new URL("../../../../", import.meta.url));

function writeTreeFromGit(dest: string, commit: string, prefix: string) {
  const names = spawnSync(
    "git",
    ["ls-tree", "-r", "--name-only", commit, "--", prefix],
    { cwd: repoRoot, encoding: "utf8" },
  )
    .stdout.split("\n")
    .filter(Boolean);
  for (const path of names) {
    const rel = path.slice(prefix.length + 1);
    const full = join(dest, rel);
    mkdirSync(join(full, ".."), { recursive: true });
    writeFileSync(
      full,
      spawnSync("git", ["show", `${commit}:${path}`], {
        cwd: repoRoot,
        encoding: "utf8",
      }).stdout,
    );
  }
}

describe("plat leave judges platform files by the historical table", () => {
  it("removes an older plat skill still in the table, and leaves a same-named skill whose content is not", async () => {
    const backend = await joinedCheckout("history");
    rmSync(join(backend.dir, ".agents/skills/grilling"), {
      recursive: true,
      force: true,
    });
    writeTreeFromGit(
      join(backend.dir, ".agents/skills/grilling"),
      "868aff8c5b7eb9636a289d7b898dd0b3f87a0219",
      "skills/grilling",
    );
    mkdirSync(join(backend.dir, ".agents/skills/to-spec"), {
      recursive: true,
    });
    writeFileSync(
      join(backend.dir, ".agents/skills/to-spec/SKILL.md"),
      "a hand-edited to-spec\n",
    );
    mkdirSync(join(backend.dir, "docs/agents"), { recursive: true });
    writeFileSync(
      join(backend.dir, "docs/agents/domain.md"),
      "our own domain rules\n",
    );

    const left = await plat(backend.dir, ["leave", "--yes"]);

    expect(left.code).toBe(0);
    expect(existsSync(join(backend.dir, ".agents/skills/grilling"))).toBe(
      false,
    );
    expect(
      readFileSync(
        join(backend.dir, ".agents/skills/to-spec/SKILL.md"),
        "utf8",
      ),
    ).toBe("a hand-edited to-spec\n");
    expect(left.stdout).toContain("content is not a version plat has written");
    expect(left.stdout).toContain("npx skills@latest add mattpocock/skills");
    expect(
      readFileSync(join(backend.dir, "docs/agents/domain.md"), "utf8"),
    ).toBe("our own domain rules\n");
  });

  it("still finds and removes old-layout skills when .gitignore already ignores .agents and .claude", async () => {
    const backend = ws.checkout(
      "ignored",
      "https://github.com/acme/ignored.git",
      { ".gitignore": ".agents/\n.claude/\n" },
    );
    await plat(backend.dir, ["init", "--yes"]);
    await plat(backend.dir, ["sync"]);
    const exclude = readFileSync(
      join(backend.dir, ".git/info/exclude"),
      "utf8",
    );
    expect(exclude.split("\n")).not.toContain("/.agents/skills/afk-setup");
    expect(exclude.split("\n")).not.toContain(
      "/.agents/skills/grill-with-docs",
    );
    expect(exclude.split("\n")).toContain("/.agents/skills/afk-*");

    const left = await plat(backend.dir, ["leave", "--yes"]);

    expect(left.code).toBe(0);
    expect(existsSync(join(backend.dir, ".agents"))).toBe(false);
    expect(existsSync(join(backend.dir, ".claude"))).toBe(false);
  });

  it("prints restore commands for tracked files and does not delete them", async () => {
    const backend = ws.checkout(
      "tracked",
      "https://github.com/acme/tracked.git",
      {
        "docs/agents/issue-tracker.md": "github issues\n",
        "CLAUDE.md":
          "# Shop\n\nRead this first.\n\n## Agent skills\n\nold block\n\n## Style\n\nTabs.\n",
      },
    );
    await plat(backend.dir, ["init", "--yes"]);
    const tracker = join(backend.dir, "docs/agents/issue-tracker.md");
    writeFileSync(
      tracker,
      "<!-- plat tracker-doc 0.3.0 skills mattpocock/skills@deadbeef project 1 repo tracked -->\nold tracker\n",
    );
    writeFileSync(
      join(backend.dir, "CLAUDE.md"),
      "# Shop\n\nRead this first.\n\n## Agent skills\n\nAFK platform\n\n## Style\n\nTabs.\n",
    );
    expect(readFileSync(tracker, "utf8")).toMatch(/^<!-- plat tracker-doc /);

    const left = await plat(backend.dir, ["leave", "--yes"]);

    expect(left.code).toBe(0);
    expect(readFileSync(tracker, "utf8")).toMatch(/^<!-- plat tracker-doc /);
    expect(left.stdout).toContain(
      "git checkout -- docs/agents/issue-tracker.md",
    );
    expect(left.stdout).toContain("## Agent skills");
    expect(readFileSync(join(backend.dir, "CLAUDE.md"), "utf8")).toContain(
      "AFK platform",
    );
    gitOrThrow(backend.dir, ["checkout", "--", "docs/agents/issue-tracker.md"]);
    expect(readFileSync(tracker, "utf8")).toBe("github issues\n");
  });

  it("prints git checkout of a historical commit when HEAD is platform and an older version is not", async () => {
    const backend = ws.checkout(
      "history-head",
      "https://github.com/acme/history-head.git",
      { "docs/agents/issue-tracker.md": "github issues\n" },
    );
    await plat(backend.dir, ["init", "--yes"]);
    writeFileSync(
      join(backend.dir, "docs/agents/issue-tracker.md"),
      "<!-- plat tracker-doc 0.3.0 skills mattpocock/skills@deadbeef project 1 repo history-head -->\nold tracker\n",
    );
    gitOrThrow(backend.dir, ["add", "docs/agents/issue-tracker.md"]);
    gitOrThrow(backend.dir, ["commit", "-m", "platform tracker"]);
    const first = gitOrThrow(backend.dir, [
      "log",
      "--reverse",
      "--pretty=%h",
      "--",
      "docs/agents/issue-tracker.md",
    ]).split("\n")[0];

    const left = await plat(backend.dir, ["leave", "--yes"]);

    expect(left.stdout).toContain(
      `git checkout ${first} -- docs/agents/issue-tracker.md`,
    );
    gitOrThrow(backend.dir, [
      "checkout",
      first as string,
      "--",
      "docs/agents/issue-tracker.md",
    ]);
    expect(
      readFileSync(join(backend.dir, "docs/agents/issue-tracker.md"), "utf8"),
    ).toBe("github issues\n");
  });

  it("prints git rm when the tracked file has always been the platform's", async () => {
    const backend = await joinedCheckout("always");
    mkdirSync(join(backend.dir, "docs/agents"), { recursive: true });
    writeFileSync(
      join(backend.dir, "docs/agents/issue-tracker.md"),
      "<!-- plat tracker-doc 0.3.0 skills mattpocock/skills@deadbeef project 1 repo always -->\nold tracker\n",
    );
    gitOrThrow(backend.dir, ["add", "-f", "docs/agents/issue-tracker.md"]);
    gitOrThrow(backend.dir, ["commit", "-m", "platform tracker"]);

    const left = await plat(backend.dir, ["leave", "--yes"]);

    expect(left.stdout).toContain("git rm docs/agents/issue-tracker.md");
    expect(existsSync(join(backend.dir, "docs/agents/issue-tracker.md"))).toBe(
      true,
    );
  });

  it("strips exclude lines for other agent dirs and leaves those files byte for byte", async () => {
    const backend = await joinedCheckout("windsurf");
    mkdirSync(join(backend.dir, ".windsurf/skills/to-spec"), {
      recursive: true,
    });
    writeFileSync(
      join(backend.dir, ".windsurf/skills/to-spec/SKILL.md"),
      "windsurf to-spec\n",
    );
    const excludePath = join(backend.dir, ".git/info/exclude");
    writeFileSync(
      excludePath,
      `${readFileSync(excludePath, "utf8")}/.windsurf/skills/to-spec\n`,
    );

    const left = await plat(backend.dir, ["leave", "--yes"]);

    expect(left.code).toBe(0);
    expect(readFileSync(excludePath, "utf8")).not.toContain(
      "/.windsurf/skills/to-spec",
    );
    expect(
      readFileSync(
        join(backend.dir, ".windsurf/skills/to-spec/SKILL.md"),
        "utf8",
      ),
    ).toBe("windsurf to-spec\n");
  });
});

const updatedFrom = { AFK_PLAT_UPDATED_FROM: "0.2.0" };

describe("after plat leave, self-update and plat update do not write the files back", () => {
  it("skips the incidental sync when leave is the first command of a new plat, so no TTY and no --yes leave the worktree alone", async () => {
    const backend = await joinedCheckout("skip-sync");
    plantOldLayout(backend.dir, 1, "skip-sync");
    const tracker = join(backend.dir, "docs/agents/issue-tracker.md");
    const versionLine = readFileSync(tracker, "utf8").split("\n")[0];
    writeFileSync(tracker, `${versionLine}\nan older tracker doc\n`);
    const before = snapshot(backend.dir);

    const left = await plat(backend.dir, ["leave"], "nobody", {
      env: updatedFrom,
    });

    expect(left.code).toBe(0);
    expect(snapshot(backend.dir)).toEqual(before);
    expect(readFileSync(tracker, "utf8")).toBe(
      `${versionLine}\nan older tracker doc\n`,
    );
  });

  it("a newer plat running anything except sync, setup, or init writes nothing, even when a committed platform tracker remains", async () => {
    const backend = await joinedCheckout("no-writeback");
    mkdirSync(join(backend.dir, "docs/agents"), { recursive: true });
    writeFileSync(
      join(backend.dir, "docs/agents/issue-tracker.md"),
      "<!-- plat tracker-doc 0.3.0 skills mattpocock/skills@deadbeef project 1 repo no-writeback -->\nold tracker\n",
    );
    gitOrThrow(backend.dir, ["add", "-f", "docs/agents/issue-tracker.md"]);
    gitOrThrow(backend.dir, ["commit", "-m", "platform tracker"]);
    await plat(backend.dir, ["leave", "--yes"]);
    mkdirSync(join(backend.dir, ".agents/skills/to-spec"), {
      recursive: true,
    });
    writeFileSync(
      join(backend.dir, ".agents/skills/to-spec/SKILL.md"),
      "native to-spec\n",
    );
    const tracker = join(backend.dir, "docs/agents/issue-tracker.md");
    const versionLine = readFileSync(tracker, "utf8").split("\n")[0];
    writeFileSync(tracker, `${versionLine}\nchanged\n`);

    const blocked = await plat(backend.dir, ["blocked"], undefined, {
      env: updatedFrom,
    });
    const updated = await plat(backend.dir, ["update"]);

    expect(blocked.code).toBe(0);
    expect(updated.code).toBe(0);
    expect(
      readFileSync(
        join(backend.dir, ".agents/skills/to-spec/SKILL.md"),
        "utf8",
      ),
    ).toBe("native to-spec\n");
    expect(existsSync(join(backend.dir, ".agents/skills/afk-setup"))).toBe(
      false,
    );
    expect(readFileSync(tracker, "utf8")).toBe(`${versionLine}\nchanged\n`);
  });

  it("plat sync still writes after leave", async () => {
    const backend = await joinedCheckout("rejoin-sync");
    await plat(backend.dir, ["leave", "--yes"]);

    const synced = await plat(backend.dir, ["sync"]);

    expect(synced.code).toBe(0);
    expect(existsSync(join(backend.dir, ".agents/skills/afk-setup"))).toBe(
      true,
    );
  });
});

const SPEC_BODY =
  "## Problem Statement\n\nx\n\n## Solution\n\nx\n\n## User Stories\n\nx\n\n## Implementation Decisions\n\nx\n\n## Testing Decisions\n\nSeam: the HTTP API.\n\n## Out of Scope\n\nx\n\n## Further Notes\n\nx\n";

describe("plat leave reports origin leftovers and setup worktrees, and is safe to run twice", () => {
  it("removes a setup worktree without its own work and leaves a dirty one", async () => {
    const backend = await joinedCheckout("trees");
    const setups = join(ws.afkHome, "setup", "trees");
    mkdirSync(setups, { recursive: true });
    const clean = join(setups, "backend");
    const dirty = join(setups, "frontend");
    gitOrThrow(backend.dir, ["worktree", "add", "--detach", clean]);
    gitOrThrow(backend.dir, ["worktree", "add", "--detach", dirty]);
    writeFileSync(join(dirty, "scratch.txt"), "wip\n");

    const left = await plat(backend.dir, ["leave", "--yes"]);

    expect(left.code).toBe(0);
    expect(existsSync(clean)).toBe(false);
    expect(existsSync(dirty)).toBe(true);
    expect(readFileSync(join(dirty, "scratch.txt"), "utf8")).toBe("wip\n");
    expect(left.stdout).toContain(clean);
    expect(left.stdout).toContain(dirty);
  });

  it("lists unfinished specs and origin afk/setup, gates.yaml, and Running unattended without deleting them", async () => {
    const backend = ws.checkout(
      "reported",
      "https://github.com/acme/reported.git",
      {
        "README.md": "r\n",
        ".sandcastle/gates.yaml": "setup:\n  - typecheck\n",
        "AGENTS.md": "# Agents\n\n## Running unattended\n\nDo not ask.\n",
      },
    );
    const before = snapshot(backend.dir);
    await plat(backend.dir, ["init", "--yes"]);
    await plat(backend.dir, ["sync"]);
    gitOrThrow(backend.dir, ["push", "origin", "HEAD:refs/heads/afk/setup"]);
    writeFileSync(join(backend.dir, "spec.md"), SPEC_BODY);
    const created = await plat(backend.dir, [
      "spec",
      "create",
      "--project",
      "1",
      "--type",
      "feature",
      "--title",
      "Bulk ship",
      "--file",
      "spec.md",
    ]);
    expect(created.code).toBe(0);

    const left = await plat(backend.dir, ["leave", "--yes"]);

    expect(left.code).toBe(0);
    expect(left.stdout).toContain("S-1");
    expect(left.stdout).toMatch(/do not delete afk\/setup|不要删/);
    expect(left.stdout).toContain("git push origin --delete afk/setup");
    expect(left.stdout).toContain(".sandcastle/gates.yaml");
    expect(left.stdout).toMatch(/Running unattended/);
    expect(readFileSync(join(backend.dir, "AGENTS.md"), "utf8")).toContain(
      "Running unattended",
    );
    expect(
      readFileSync(join(backend.dir, ".sandcastle/gates.yaml"), "utf8"),
    ).toBe("setup:\n  - typecheck\n");
    expect(
      gitOrThrow(backend.origin.dir, ["rev-parse", "--verify", "afk/setup"]),
    ).toMatch(/./);
    expect(snapshot(backend.dir)).toEqual({
      ...before,
      "spec.md": SPEC_BODY,
    });
  });

  it("cleans the machine when the platform is unreachable and says 查不到", async () => {
    const backend = await joinedCheckout("offline");
    const left = await plat(backend.dir, ["leave", "--yes"], undefined, {
      env: { AFK_API_URL: "http://127.0.0.1:1" },
    });

    expect(left.code).toBe(0);
    expect(left.stdout).toContain("查不到");
    expect(existsSync(join(backend.dir, ".agents/skills/afk-setup"))).toBe(
      false,
    );
    expect((await fetch(`${ws.api.url}/projects/1`)).status).toBe(200);
  });

  it("says so and writes nothing when it is not a git checkout", async () => {
    const folder = join(ws.afkHome, "not-git");
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "keep.txt"), "keep\n");

    const left = await plat(folder, ["leave", "--yes"]);

    expect(left.code).toBe(0);
    expect(left.stdout).toMatch(/not a git checkout/);
    expect(readFileSync(join(folder, "keep.txt"), "utf8")).toBe("keep\n");
    expect(readdirSync(folder)).toEqual(["keep.txt"]);
  });

  it("does nothing the second time and still exits 0", async () => {
    const backend = await joinedCheckout("twice");
    const first = await plat(backend.dir, ["leave", "--yes"]);
    expect(first.code).toBe(0);
    const after = snapshot(backend.dir);

    const again = await plat(backend.dir, ["leave", "--yes"]);

    expect(again.code).toBe(0);
    expect(snapshot(backend.dir)).toEqual(after);
    expect(existsSync(join(backend.dir, ".agents"))).toBe(false);
  });
});
