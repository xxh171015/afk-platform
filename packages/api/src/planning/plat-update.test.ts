import { execFile, spawnSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { gitOrThrow } from "@afk/pipeline";
import { ATTACHED_SKILLS, skillFiles } from "@afk/shared/skills-lib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readSkillsPackage } from "../../../cli/src/skills-package-text.ts";
import {
  type Checkout,
  type PlatWorkspace,
  platWorkspace,
} from "../test/plat-workspace.ts";

// `plat update` and `plat sync` write afk-setup and the planning skills into the planning repo from the copy plat
// carries: no skills CLI, nothing from GitHub, nothing for the user. They stay on this machine (.git/info/exclude).

let ws: PlatWorkspace;
let home: string;

beforeEach(async () => {
  ws = await platWorkspace();
  home = mkdtempSync(join(tmpdir(), "afk-user-"));
});
afterEach(async () => {
  await ws.close();
  rmSync(home, { recursive: true, force: true });
});

function packageFiles(): Record<string, string> {
  return readSkillsPackage();
}
const ALL = [
  "afk-grill-with-docs",
  "afk-plat",
  "afk-setup",
  "afk-to-spec",
  "afk-to-tickets",
];

function skill(root: string, name: string, text = `${name} as installed\n`) {
  mkdirSync(join(root, ".agents/skills", name), { recursive: true });
  writeFileSync(join(root, ".agents/skills", name, "SKILL.md"), text);
}

// What plat wrote must be the package byte for byte, laid out as the skills CLI lays it out.
function expectThePackageIn(dir: string) {
  for (const [path, text] of Object.entries(packageFiles())) {
    if (!path.split("/")[0]?.startsWith("afk-")) continue;
    expect(readFileSync(join(dir, ".agents/skills", path), "utf8")).toBe(text);
  }
  for (const name of ALL) {
    const link = join(dir, ".claude/skills", name);
    expect(lstatSync(link).isSymbolicLink()).toBe(true);
    expect(readlinkSync(link)).toBe(`../../.agents/skills/${name}`);
  }
}

const platIn = (dir: string, args: string[], env = {}) =>
  ws.plat(dir, args, undefined, {
    env: { HOME: home, ...env },
    platPath: "",
  });
const update = (checkout: Checkout) => platIn(checkout.dir, ["update"]);

const exclude = (checkout: Checkout) =>
  readFileSync(join(checkout.dir, ".git/info/exclude"), "utf8");

describe("plat update at project level", () => {
  it("installs the whole package at the platform's commit in this repo, kept out of git on this machine only", async () => {
    const backend = ws.checkout(
      "backend",
      "https://github.com/acme/backend.git",
    );
    skill(backend.dir, "afk-setup");

    const updated = await update(backend);

    expect(updated.code).toBe(0);
    expectThePackageIn(backend.dir);
    expect(existsSync(join(backend.dir, "skills-lock.json"))).toBe(false);
    expect(gitOrThrow(backend.dir, ["status", "--porcelain"])).toBe("");
    const lines = exclude(backend).split("\n");
    expect(lines).toContain("/.agents/skills/afk-*");
    expect(lines).toContain("/.claude/skills/afk-*");

    const again = await update(backend);
    expect(again.stdout).toContain(
      "skills: the platform's, up to date in this repo",
    );
    expect(exclude(backend)).toBe(lines.join("\n"));
  });

  it("backs up a same-named skill that is not in the historical table before overwrite", async () => {
    const backend = ws.checkout(
      "backend",
      "https://github.com/acme/backup-update.git",
    );
    skill(backend.dir, "afk-setup");
    skill(backend.dir, "to-spec", "a hand-edited to-spec\n");

    const updated = await update(backend);

    expect(updated.code).toBe(0);
    expect(updated.stdout).not.toContain(join(ws.afkHome, "removed"));
    expectThePackageIn(backend.dir);
    expect(
      readFileSync(
        join(backend.dir, ".agents/skills/to-spec/SKILL.md"),
        "utf8",
      ),
    ).toBe("a hand-edited to-spec\n");
  });

  it("does not add or overwrite the five old names on plat update when afk-to-spec is already there", async () => {
    const backend = ws.checkout(
      "backend",
      "https://github.com/acme/update-new-layout.git",
    );
    skill(backend.dir, "afk-setup");
    mkdirSync(join(backend.dir, ".agents/skills/afk-to-spec"), {
      recursive: true,
    });
    writeFileSync(
      join(backend.dir, ".agents/skills/afk-to-spec/SKILL.md"),
      "new layout\n",
    );
    skill(backend.dir, "to-spec", "native to-spec\n");

    const updated = await update(backend);

    expect(updated.code).toBe(0);
    expect(
      readFileSync(
        join(backend.dir, ".agents/skills/to-spec/SKILL.md"),
        "utf8",
      ),
    ).toBe("native to-spec\n");
    expect(existsSync(join(backend.dir, ".agents/skills/grilling"))).toBe(
      false,
    );
  });
});

describe("plat sync on an old-layout repo", () => {
  it("does not delete old-layout files, and asks a person to run plat leave then plat sync then plat setup", async () => {
    const backend = ws.checkout(
      "backend",
      "https://github.com/acme/old-sync.git",
    );
    expect((await platIn(backend.dir, ["init", "--yes"])).code).toBe(0);
    mkdirSync(join(backend.dir, "docs/agents"), { recursive: true });
    const oldTracker = `<!-- plat tracker-doc 0.3.0 skills mattpocock/skills@deadbeef project 1 repo old-sync -->\nold tracker\n`;
    writeFileSync(
      join(backend.dir, "docs/agents/issue-tracker.md"),
      oldTracker,
    );
    mkdirSync(join(backend.dir, ".agents/skills/to-spec"), { recursive: true });
    writeFileSync(
      join(backend.dir, ".agents/skills/to-spec/SKILL.md"),
      "native to-spec\n",
    );
    writeFileSync(
      join(backend.dir, "CLAUDE.local.md"),
      "## Planning on this machine\n\n- older rules\n",
    );

    const synced = await platIn(backend.dir, ["sync"]);

    expect(synced.code).toBe(0);
    expect(
      readFileSync(join(backend.dir, "docs/agents/issue-tracker.md"), "utf8"),
    ).toBe(oldTracker);
    expect(
      readFileSync(
        join(backend.dir, ".agents/skills/to-spec/SKILL.md"),
        "utf8",
      ),
    ).toBe("native to-spec\n");
    expect(readFileSync(join(backend.dir, "CLAUDE.local.md"), "utf8")).toBe(
      "## Planning on this machine\n\n- older rules\n",
    );
    expect(synced.stdout).toContain("plat leave");
    expect(synced.stdout).toContain("plat sync");
    expect(synced.stdout).toContain("plat setup");
    expect(synced.stdout).toContain("请人");
    expect(synced.stdout).toContain("agent 不要自己跑");
  });
});

describe("plat sync puts the platform's skills in the planning repo", () => {
  it("writes them from the plat the platform hands out, with no skills CLI and nothing but the platform to reach", async () => {
    const backend = ws.checkout(
      "backend",
      "https://github.com/acme/backend.git",
    );
    // the bundle runs from a folder of its own, far from the platform's skills/ folder
    const bin = mkdtempSync(join(tmpdir(), "afk-bin-"));
    const plat = join(bin, "plat");
    writeFileSync(
      plat,
      await (await fetch(`${ws.api.url}/cli/plat.mjs`)).text(),
    );

    // async: the API answering plat runs in this process
    const synced = await promisify(execFile)(process.execPath, [plat, "sync"], {
      cwd: backend.dir,
      encoding: "utf8",
      // no npx on PATH: only node and git
      env: {
        HOME: home,
        PATH: [process.execPath, spawnSync("which", ["git"]).stdout.toString()]
          .map((file) => file.trim().replace(/\/[^/]+$/, ""))
          .join(":"),
        AFK_API_URL: ws.api.url,
        AFK_HOME: ws.afkHome,
      },
    });
    rmSync(bin, { recursive: true, force: true });

    expect(synced.stderr).toBe("");
    expect(synced.stdout).toContain(
      "skills: afk-setup and the planning skills written in this repo, on this machine only (in .git/info/exclude)",
    );
    expectThePackageIn(backend.dir);
    expect(gitOrThrow(backend.dir, ["status", "--porcelain"])).toBe("");
  }, 60_000);

  it("writes afk-* planning skills and .afk/skills/ next to the old names", async () => {
    const backend = ws.checkout(
      "backend",
      "https://github.com/acme/afk-skills.git",
    );

    const synced = await platIn(backend.dir, ["sync"]);

    expect(synced.code).toBe(0);
    for (const name of [
      "afk-setup",
      "afk-grill-with-docs",
      "afk-to-spec",
      "afk-to-tickets",
      "afk-plat",
    ]) {
      expect(
        existsSync(join(backend.dir, ".agents/skills", name, "SKILL.md")),
        name,
      ).toBe(true);
      const link = join(backend.dir, ".claude/skills", name);
      expect(lstatSync(link).isSymbolicLink(), name).toBe(true);
      expect(readlinkSync(link)).toBe(`../../.agents/skills/${name}`);
    }
    expect(existsSync(join(backend.dir, ".agents/skills/to-spec"))).toBe(false);
    expect(
      existsSync(join(backend.dir, ".agents/skills/grill-with-docs")),
    ).toBe(false);
    expect(
      readFileSync(
        join(backend.dir, ".agents/skills/afk-to-spec/SKILL.md"),
        "utf8",
      ),
    ).toBe(packageFiles()["afk-to-spec/SKILL.md"]);
    for (const name of ATTACHED_SKILLS) {
      expect(
        readFileSync(
          join(backend.dir, ".afk/skills", name, "SKILL.md"),
          "utf8",
        ),
      ).toBe(skillFiles(name)["SKILL.md"]);
    }
    mkdirSync(join(backend.dir, ".afk/skills/gone"), { recursive: true });
    writeFileSync(
      join(backend.dir, ".afk/skills/gone/SKILL.md"),
      "removed upstream\n",
    );
    writeFileSync(
      join(backend.dir, ".agents/skills/afk-to-spec/extra.md"),
      "removed upstream\n",
    );
    const again = await platIn(backend.dir, ["sync"]);
    expect(again.code).toBe(0);
    expect(existsSync(join(backend.dir, ".afk/skills/gone"))).toBe(false);
    expect(
      existsSync(join(backend.dir, ".agents/skills/afk-to-spec/extra.md")),
    ).toBe(false);
    expect(gitOrThrow(backend.dir, ["status", "--porcelain"])).toBe("");
  });

  it("does not write over a skill git tracks in this repo, and plat doctor says why the skills fail", async () => {
    const backend = ws.checkout(
      "backend",
      "https://github.com/acme/backend.git",
      { ".claude/skills/to-spec/SKILL.md": "the repo's own to-spec\n" },
    );

    const synced = await platIn(backend.dir, ["sync"]);

    expect(synced.code).toBe(0);
    expect(synced.stdout).not.toContain("git tracks to-spec");
    expect(
      readFileSync(
        join(backend.dir, ".claude/skills/to-spec/SKILL.md"),
        "utf8",
      ),
    ).toBe("the repo's own to-spec\n");
    expect(existsSync(join(backend.dir, ".agents/skills/to-spec"))).toBe(false);
    expect(gitOrThrow(backend.dir, ["status", "--porcelain"])).toBe("");

    const doctor = await platIn(backend.dir, ["doctor", "--json"]);
    const skills = JSON.parse(doctor.stdout).items.find(
      (item: { id: string }) => item.id === "skills",
    );
    expect(skills.status).toBe("ok");
    expect(skills.detail ?? "").not.toContain("to-spec");
  });

  it("does not write over a tracked afk-* skill path", async () => {
    const backend = ws.checkout(
      "backend",
      "https://github.com/acme/tracked-afk.git",
      {
        ".agents/skills/afk-to-spec/SKILL.md": "the repo's own afk-to-spec\n",
      },
    );

    const synced = await platIn(backend.dir, ["sync"]);

    expect(synced.code).toBe(0);
    expect(synced.stdout).toContain(
      "skills: git tracks afk-to-spec in this repo, so plat left them as they are",
    );
    expect(
      readFileSync(
        join(backend.dir, ".agents/skills/afk-to-spec/SKILL.md"),
        "utf8",
      ),
    ).toBe("the repo's own afk-to-spec\n");
    expect(
      existsSync(join(backend.dir, ".agents/skills/afk-grill-with-docs")),
    ).toBe(true);
    expect(gitOrThrow(backend.dir, ["status", "--porcelain"])).toBe("");
  });

  it("leaves the user's own skills alone, and names the platform's copies an older install put there", async () => {
    const backend = ws.checkout(
      "backend",
      "https://github.com/acme/backend.git",
    );
    skill(home, "to-spec", "Matt's to-spec\n");
    skill(home, "afk-setup", "an older afk-setup\n");
    writeFileSync(
      join(home, ".agents/.skill-lock.json"),
      JSON.stringify({
        skills: {
          "to-spec": { source: "mattpocock/skills" },
          "afk-setup": { source: "xxh171015/afk-platform" },
        },
      }),
    );

    const synced = await platIn(backend.dir, ["sync"]);

    expect(synced.stdout).toContain(
      "you still have the platform's afk-setup for you from an older install",
    );
    expect(synced.stdout).toContain(
      "Claude Code 里用户级的会盖过仓库里的（旧的 afk-setup 盖过新的，旧的 to-spec 盖过仓库里原生的）",
    );
    expect(synced.stdout).toContain("npx skills@latest remove -g -y afk-setup");
    expect(
      readFileSync(join(home, ".agents/skills/to-spec/SKILL.md"), "utf8"),
    ).toBe("Matt's to-spec\n");
    expect(
      readFileSync(join(home, ".agents/skills/afk-setup/SKILL.md"), "utf8"),
    ).toBe("an older afk-setup\n");
    expect(readdirSync(join(home, ".agents/skills")).sort()).toEqual([
      "afk-setup",
      "to-spec",
    ]);
    expectThePackageIn(backend.dir);
  });

  it("writes no link over the files when the repo's .claude/skills is itself a link to .agents/skills", async () => {
    const backend = ws.checkout(
      "backend",
      "https://github.com/acme/backend.git",
    );
    mkdirSync(join(backend.dir, ".agents/skills"), { recursive: true });
    mkdirSync(join(backend.dir, ".claude"), { recursive: true });
    symlinkSync("../.agents/skills", join(backend.dir, ".claude/skills"));

    await platIn(backend.dir, ["sync"]);
    const again = await platIn(backend.dir, ["sync"]);

    for (const [path, text] of Object.entries(packageFiles())) {
      if (!path.split("/")[0]?.startsWith("afk-")) continue;
      expect(
        readFileSync(join(backend.dir, ".agents/skills", path), "utf8"),
      ).toBe(text);
    }
    expect(
      lstatSync(join(backend.dir, ".agents/skills/afk-to-spec")).isDirectory(),
    ).toBe(true);
    expect(again.stdout).toContain(
      "skills: the platform's, up to date in this repo",
    );
  });

  function removedCopies(name: string): string[] {
    const root = join(ws.afkHome, "removed");
    if (!existsSync(root)) return [];
    const found: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (full.endsWith(`/${name}/SKILL.md`))
          found.push(readFileSync(full, "utf8"));
      }
    };
    walk(root);
    return found;
  }

  it("backs up a same-named skill that is not in the historical table before overwrite, and updates an in-table old version in place", async () => {
    const backend = ws.checkout(
      "backend",
      "https://github.com/acme/backup-sync.git",
    );
    await platIn(backend.dir, ["sync"]);
    mkdirSync(join(backend.dir, ".agents/skills/to-spec"), {
      recursive: true,
    });
    writeFileSync(
      join(backend.dir, ".agents/skills/to-spec/SKILL.md"),
      "a hand-edited to-spec\n",
    );

    const synced = await platIn(backend.dir, ["sync"]);

    expect(synced.stdout).not.toContain(join(ws.afkHome, "removed"));
    expect(
      readFileSync(
        join(backend.dir, ".agents/skills/to-spec/SKILL.md"),
        "utf8",
      ),
    ).toBe("a hand-edited to-spec\n");

    const repoRoot = fileURLToPath(new URL("../../../../", import.meta.url));
    rmSync(join(backend.dir, ".agents/skills/grilling"), {
      recursive: true,
      force: true,
    });
    mkdirSync(join(backend.dir, ".agents/skills/grilling"), {
      recursive: true,
    });
    for (const path of spawnSync(
      "git",
      [
        "ls-tree",
        "-r",
        "--name-only",
        "868aff8c5b7eb9636a289d7b898dd0b3f87a0219",
        "--",
        "skills/grilling",
      ],
      { cwd: repoRoot, encoding: "utf8" },
    )
      .stdout.split("\n")
      .filter(Boolean)) {
      const rel = path.slice("skills/grilling/".length);
      const full = join(backend.dir, ".agents/skills/grilling", rel);
      mkdirSync(join(full, ".."), { recursive: true });
      writeFileSync(
        full,
        spawnSync(
          "git",
          ["show", `868aff8c5b7eb9636a289d7b898dd0b3f87a0219:${path}`],
          {
            cwd: repoRoot,
            encoding: "utf8",
          },
        ).stdout,
      );
    }
    const historical = readFileSync(
      join(backend.dir, ".agents/skills/grilling/SKILL.md"),
      "utf8",
    );
    const beforeBackup = removedCopies("grilling");
    await platIn(backend.dir, ["sync"]);
    expect(removedCopies("grilling")).toEqual(beforeBackup);
    expect(
      readFileSync(
        join(backend.dir, ".agents/skills/grilling/SKILL.md"),
        "utf8",
      ),
    ).toBe(historical);
  });

  it("backs up a real .claude skill directory per path when .agents is already the platform's", async () => {
    const backend = ws.checkout(
      "backend",
      "https://github.com/acme/per-path.git",
    );
    await platIn(backend.dir, ["sync"]);
    rmSync(join(backend.dir, ".claude/skills/to-spec"), {
      recursive: true,
      force: true,
    });
    mkdirSync(join(backend.dir, ".claude/skills/to-spec"), {
      recursive: true,
    });
    writeFileSync(
      join(backend.dir, ".claude/skills/to-spec/SKILL.md"),
      "edited claude to-spec\n",
    );

    const synced = await platIn(backend.dir, ["sync"]);

    expect(removedCopies("to-spec")).not.toContain("edited claude to-spec\n");
    expect(
      readFileSync(
        join(backend.dir, ".claude/skills/to-spec/SKILL.md"),
        "utf8",
      ),
    ).toBe("edited claude to-spec\n");
    expect(
      lstatSync(join(backend.dir, ".claude/skills/to-spec")).isDirectory(),
    ).toBe(true);
    expect(synced.stdout).toContain(
      "skills: the platform's, up to date in this repo",
    );
  });

  it("does not add or overwrite the five old names when .agents/skills/afk-to-spec is already there", async () => {
    const backend = ws.checkout(
      "backend",
      "https://github.com/acme/new-layout.git",
    );
    await platIn(backend.dir, ["sync"]);
    mkdirSync(join(backend.dir, ".agents/skills/afk-to-spec"), {
      recursive: true,
    });
    writeFileSync(
      join(backend.dir, ".agents/skills/afk-to-spec/SKILL.md"),
      "new layout\n",
    );
    mkdirSync(join(backend.dir, ".agents/skills/to-spec"), {
      recursive: true,
    });
    writeFileSync(
      join(backend.dir, ".agents/skills/to-spec/SKILL.md"),
      "native to-spec\n",
    );
    rmSync(join(backend.dir, ".agents/skills/grilling"), {
      recursive: true,
      force: true,
    });

    const synced = await platIn(backend.dir, ["sync"]);

    expect(
      readFileSync(
        join(backend.dir, ".agents/skills/to-spec/SKILL.md"),
        "utf8",
      ),
    ).toBe("native to-spec\n");
    expect(existsSync(join(backend.dir, ".agents/skills/grilling"))).toBe(
      false,
    );
    expect(synced.stdout).not.toContain(
      "replaced in this repo with the platform's: to-spec",
    );
  });

  it("names a copy as replaced when only a file beside its SKILL.md differs", async () => {
    const backend = ws.checkout(
      "backend",
      "https://github.com/acme/backend.git",
    );
    await platIn(backend.dir, ["sync"]);
    writeFileSync(
      join(backend.dir, ".agents/skills/afk-setup/gates.md"),
      "mine\n",
    );

    const synced = await platIn(backend.dir, ["sync"]);

    expect(synced.stdout).toContain(
      "skills: replaced in this repo with the platform's: afk-setup",
    );
    expectThePackageIn(backend.dir);
  });

  it("says to run it in the planning repo when it is not in a git checkout, and writes nothing", async () => {
    const folder = mkdtempSync(join(tmpdir(), "afk-not-a-repo-"));

    const synced = await platIn(folder, ["sync"]);

    expect(synced.stdout).toContain(
      "skills: this is not a git checkout; run plat sync in the planning repo",
    );
    expect(readdirSync(folder)).toEqual([]);
    rmSync(folder, { recursive: true, force: true });
  });

  it("brings up after a self-update only a repo that has the skills already", async () => {
    const backend = ws.checkout(
      "backend",
      "https://github.com/acme/backend.git",
    );
    const other = ws.checkout("other", "https://github.com/acme/other.git");
    skill(backend.dir, "afk-setup", "an older afk-setup\n");
    const updated = { AFK_PLAT_UPDATED_FROM: "0.2.0" };

    await platIn(backend.dir, ["blocked"], updated);
    await platIn(other.dir, ["blocked"], updated);

    expectThePackageIn(backend.dir);
    expect(existsSync(join(other.dir, ".agents"))).toBe(false);
    expect(existsSync(join(other.dir, ".claude"))).toBe(false);
  });
});
