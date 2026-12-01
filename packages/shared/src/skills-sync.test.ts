import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { TAKEN_SKILLS } from "./skills-lib.ts";
import { SKILLS_SHA } from "./skills-sha.ts";

const execFileAsync = promisify(execFile);

const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
const skillsSync = join(repoRoot, "scripts/skills-sync.ts");
const liveUpstream = join(repoRoot, "skills/upstream");

let trash: string[] = [];
afterEach(() => {
  for (const path of trash) rmSync(path, { recursive: true, force: true });
  trash = [];
});

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  trash.push(dir);
  return dir;
}

function git(cwd: string, args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8" });
}

function commit(cwd: string, message: string): string {
  git(cwd, ["add", "-A"]);
  git(cwd, [
    "-c",
    "user.email=a@b.c",
    "-c",
    "user.name=t",
    "commit",
    "-m",
    message,
  ]);
  return git(cwd, ["rev-parse", "HEAD"]).trim();
}

function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  const walk = (at: string) => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      const full = join(at, entry.name);
      if (entry.isDirectory()) walk(full);
      else out.push(full);
    }
  };
  walk(dir);
  return out.sort();
}

function digest(platform: string): string {
  const hash = createHash("sha256");
  for (const file of [
    ...filesUnder(join(platform, "skills")),
    join(platform, "packages/shared/src/skills-sha.ts"),
    join(platform, "packages/pipeline/prompts/overlay.md"),
    join(platform, "packages/cli/templates/platform.md"),
  ]) {
    if (!existsSync(file)) continue;
    hash.update(relative(platform, file));
    hash.update(readFileSync(file));
  }
  return hash.digest("hex");
}

function replaceSha(file: string, from: string, to: string) {
  writeFileSync(file, readFileSync(file, "utf8").replaceAll(from, to));
}

function seedUpstream(): { dir: string; sha: string } {
  const dir = tempDir("afk-skills-upstream-");
  git(dir, ["init", "-b", "main"]);
  writeFileSync(
    join(dir, "LICENSE"),
    readFileSync(join(liveUpstream, "LICENSE")),
  );
  for (const [name, dest] of Object.entries(TAKEN_SKILLS)) {
    const src = join(liveUpstream, name);
    if (!existsSync(src)) continue;
    cpSync(src, join(dir, dest), { recursive: true });
  }
  return { dir, sha: commit(dir, "pin") };
}

function seedPlatform(fromSha: string): string {
  const platform = tempDir("afk-skills-platform-");
  cpSync(join(repoRoot, "skills"), join(platform, "skills"), {
    recursive: true,
  });
  mkdirSync(join(platform, "packages/shared/src"), { recursive: true });
  writeFileSync(
    join(platform, "packages/shared/src/skills-sha.ts"),
    readFileSync(join(repoRoot, "packages/shared/src/skills-sha.ts")),
  );
  replaceSha(
    join(platform, "packages/shared/src/skills-sha.ts"),
    SKILLS_SHA,
    fromSha,
  );
  replaceSha(
    join(platform, "skills/upstream/VENDORED.md"),
    SKILLS_SHA,
    fromSha,
  );
  mkdirSync(join(platform, "packages/pipeline/prompts"), { recursive: true });
  mkdirSync(join(platform, "packages/cli/templates"), { recursive: true });
  writeFileSync(
    join(platform, "packages/pipeline/prompts/overlay.md"),
    readFileSync(join(repoRoot, "packages/pipeline/prompts/overlay.md")),
  );
  writeFileSync(
    join(platform, "packages/cli/templates/platform.md"),
    readFileSync(join(repoRoot, "packages/cli/templates/platform.md")),
  );
  return platform;
}

async function runSync(
  platform: string,
  args: string[],
  env: Record<string, string> = {},
): Promise<{ status: number | null; stdout: string; stderr: string }> {
  try {
    const result = await execFileAsync(
      process.execPath,
      [skillsSync, ...args],
      {
        encoding: "utf8",
        timeout: 30_000,
        cwd: platform,
        env: {
          PATH: process.env.PATH,
          HOME: process.env.HOME,
          TMPDIR: process.env.TMPDIR,
          ...env,
        },
      },
    );
    return { status: 0, stdout: result.stdout, stderr: result.stderr };
  } catch (error) {
    const failure = error as {
      code?: number | string;
      stdout?: string;
      stderr?: string;
    };
    return {
      status: typeof failure.code === "number" ? failure.code : null,
      stdout: failure.stdout ?? "",
      stderr: failure.stderr ?? "",
    };
  }
}

function outputOf(result: { stdout: string; stderr: string }): string {
  return `${result.stdout}\n${result.stderr}`;
}

function divergeToSpecSetupLine(upstreamDir: string): string {
  const path = join(upstreamDir, "skills/engineering/to-spec/SKILL.md");
  writeFileSync(
    path,
    readFileSync(path, "utf8").replace(
      "/setup-matt-pocock-skills",
      "/setup-matt-pocock-skills-now",
    ),
  );
  return commit(upstreamDir, "diverge to-spec setup skill name");
}

describe("scripts/skills-sync.ts", { timeout: 40_000 }, () => {
  it("stops and writes nothing when upstream files were edited by hand", async () => {
    const upstream = seedUpstream();
    const platform = seedPlatform(upstream.sha);
    writeFileSync(
      join(platform, "skills/upstream/tdd/SKILL.md"),
      `${readFileSync(join(platform, "skills/upstream/tdd/SKILL.md"), "utf8")}\n// hand edit\n`,
    );
    const before = digest(platform);

    const result = await runSync(platform, [
      "--checkout",
      upstream.dir,
      "--to",
      upstream.sha,
    ]);

    expect(result.status).not.toBe(0);
    expect(outputOf(result)).toMatch(/hand-?edit|sha256|VENDORED/i);
    expect(digest(platform)).toBe(before);
  });

  it("stops and writes nothing when local has unresolved conflict markers", async () => {
    const upstream = seedUpstream();
    const platform = seedPlatform(upstream.sha);
    const local = join(platform, "skills/local/to-spec/SKILL.md");
    writeFileSync(
      local,
      `<<<<<<< ours\nlocal side\n=======\nupstream side\n>>>>>>> theirs\n${readFileSync(local, "utf8")}`,
    );
    const before = digest(platform);

    const result = await runSync(platform, [
      "--checkout",
      upstream.dir,
      "--to",
      upstream.sha,
    ]);

    expect(result.status).not.toBe(0);
    expect(outputOf(result)).toMatch(/conflict marker/i);
    expect(digest(platform)).toBe(before);
  });

  it("reports which adaptations would conflict on --check and writes nothing", async () => {
    const upstream = seedUpstream();
    const platform = seedPlatform(upstream.sha);
    const toSha = divergeToSpecSetupLine(upstream.dir);
    const before = digest(platform);

    const result = await runSync(platform, [
      "--checkout",
      upstream.dir,
      "--to",
      toSha,
      "--check",
    ]);

    expect(result.status).not.toBe(0);
    expect(outputOf(result)).toMatch(/to-spec\/SKILL\.md/);
    expect(outputOf(result)).toMatch(/conflict/i);
    expect(digest(platform)).toBe(before);
  });

  it("writes a clean three-way merge back to local and rewrites upstream", async () => {
    const upstream = seedUpstream();
    const platform = seedPlatform(upstream.sha);
    const marker = "A unique upstream sentence for skills-sync tests.";
    const path = join(upstream.dir, "skills/engineering/to-spec/SKILL.md");
    writeFileSync(path, `${readFileSync(path, "utf8")}\n${marker}\n`);
    const toSha = commit(upstream.dir, "add unique sentence to to-spec");
    const overlayBefore = readFileSync(
      join(platform, "packages/pipeline/prompts/overlay.md"),
      "utf8",
    );
    const templateBefore = readFileSync(
      join(platform, "packages/cli/templates/platform.md"),
      "utf8",
    );

    const result = await runSync(platform, [
      "--checkout",
      upstream.dir,
      "--to",
      toSha,
    ]);

    expect(result.status).toBe(0);
    const local = readFileSync(
      join(platform, "skills/local/to-spec/SKILL.md"),
      "utf8",
    );
    expect(local).toContain("/afk-setup");
    expect(local).toContain(marker);
    const copied = readFileSync(
      join(platform, "skills/upstream/to-spec/SKILL.md"),
      "utf8",
    );
    expect(copied).toContain(marker);
    expect(copied).toContain("/setup-matt-pocock-skills");
    expect(copied).not.toContain("/afk-setup");
    expect(
      readFileSync(join(platform, "packages/shared/src/skills-sha.ts"), "utf8"),
    ).toContain(toSha);
    expect(
      readFileSync(join(platform, "skills/upstream/VENDORED.md"), "utf8"),
    ).toContain(toSha);
    expect(
      readFileSync(
        join(platform, "packages/pipeline/prompts/overlay.md"),
        "utf8",
      ),
    ).toBe(overlayBefore);
    expect(
      readFileSync(
        join(platform, "packages/cli/templates/platform.md"),
        "utf8",
      ),
    ).toBe(templateBefore);
    expect(outputOf(result)).toMatch(/git diff skills\//);
    expect(outputOf(result)).toMatch(/pnpm check/);
  });

  it("deletes a local file whose merge equals the new upstream and hints to drop ADAPTED", async () => {
    const upstream = seedUpstream();
    const platform = seedPlatform(upstream.sha);
    writeFileSync(
      join(upstream.dir, "skills/engineering/to-spec/SKILL.md"),
      readFileSync(join(platform, "skills/local/to-spec/SKILL.md")),
    );
    const toSha = commit(upstream.dir, "upstream absorbed to-spec adaptation");

    const result = await runSync(platform, [
      "--checkout",
      upstream.dir,
      "--to",
      toSha,
    ]);

    expect(result.status).toBe(0);
    expect(existsSync(join(platform, "skills/local/to-spec/SKILL.md"))).toBe(
      false,
    );
    expect(existsSync(join(platform, "skills/local/to-tickets/SKILL.md"))).toBe(
      true,
    );
    expect(outputOf(result)).toMatch(/ADAPTED/);
    expect(outputOf(result)).toMatch(/to-spec\/SKILL\.md/);
  });

  it("writes conflict markers, lists the file, and exits 1", async () => {
    const upstream = seedUpstream();
    const platform = seedPlatform(upstream.sha);
    const toSha = divergeToSpecSetupLine(upstream.dir);

    const result = await runSync(platform, [
      "--checkout",
      upstream.dir,
      "--to",
      toSha,
    ]);

    expect(result.status).toBe(1);
    expect(outputOf(result)).toMatch(/to-spec\/SKILL\.md/);
    expect(
      readFileSync(join(platform, "skills/local/to-spec/SKILL.md"), "utf8"),
    ).toMatch(/^<<<<<<< /m);
    expect(
      readFileSync(join(platform, "packages/shared/src/skills-sha.ts"), "utf8"),
    ).toContain(toSha);
  });

  it("leaves local untouched, lists the file, and exits 1 when upstream deletes an adapted file", async () => {
    const upstream = seedUpstream();
    const platform = seedPlatform(upstream.sha);
    const localPath = join(platform, "skills/local/to-spec/SKILL.md");
    const before = readFileSync(localPath, "utf8");
    rmSync(join(upstream.dir, "skills/engineering/to-spec/SKILL.md"));
    const toSha = commit(upstream.dir, "delete to-spec skill");

    const result = await runSync(platform, [
      "--checkout",
      upstream.dir,
      "--to",
      toSha,
    ]);

    expect(result.status).toBe(1);
    expect(outputOf(result)).toMatch(/to-spec\/SKILL\.md/);
    expect(outputOf(result)).toMatch(/deleted|renamed/i);
    expect(readFileSync(localPath, "utf8")).toBe(before);
    expect(existsSync(join(platform, "skills/upstream/to-spec/SKILL.md"))).toBe(
      false,
    );
  });

  it("exits 1 on --check when a model-invocable skill is unregistered, and writes nothing", async () => {
    const upstream = seedUpstream();
    const platform = seedPlatform(upstream.sha);
    mkdirSync(join(upstream.dir, "skills/engineering/brand-new"), {
      recursive: true,
    });
    writeFileSync(
      join(upstream.dir, "skills/engineering/brand-new/SKILL.md"),
      "---\nname: brand-new\ndescription: A new invocable skill.\n---\n\nDo a thing.\n",
    );
    const toSha = commit(upstream.dir, "add unregistered invocable skill");
    const before = digest(platform);

    const result = await runSync(platform, [
      "--checkout",
      upstream.dir,
      "--to",
      toSha,
      "--check",
    ]);

    expect(result.status).not.toBe(0);
    expect(outputOf(result)).toMatch(/brand-new/);
    expect(digest(platform)).toBe(before);
  });

  it("exits 1 when an upstream quote the platform depends on no longer matches, including on --check, and --check writes nothing", async () => {
    const upstream = seedUpstream();
    const platform = seedPlatform(upstream.sha);
    const implement = join(
      upstream.dir,
      "skills/engineering/implement/SKILL.md",
    );
    writeFileSync(
      implement,
      readFileSync(implement, "utf8").replace(
        "If the reference is ambiguous, ask.",
        "If the reference is unclear, ask.",
      ),
    );
    const toSha = commit(upstream.dir, "change implement quote");
    const before = digest(platform);

    const check = await runSync(platform, [
      "--checkout",
      upstream.dir,
      "--to",
      toSha,
      "--check",
    ]);
    expect(check.status).not.toBe(0);
    expect(outputOf(check)).toMatch(/If the reference is ambiguous, ask/);
    expect(outputOf(check)).toMatch(/overlay\.md/);
    expect(digest(platform)).toBe(before);

    const written = await runSync(platform, [
      "--checkout",
      upstream.dir,
      "--to",
      toSha,
    ]);
    expect(written.status).not.toBe(0);
    expect(outputOf(written)).toMatch(/If the reference is ambiguous, ask/);
    expect(
      readFileSync(
        join(platform, "skills/upstream/implement/SKILL.md"),
        "utf8",
      ),
    ).toContain("If the reference is unclear, ask.");
  });

  it("does not report an unchanged quote whose upstream neighbors moved", async () => {
    const upstream = seedUpstream();
    const platform = seedPlatform(upstream.sha);
    const implement = join(
      upstream.dir,
      "skills/engineering/implement/SKILL.md",
    );
    writeFileSync(
      implement,
      readFileSync(implement, "utf8").replace(
        "If the reference is ambiguous, ask.",
        "If the reference is ambiguous, ask.\nA neighbor line moved in.",
      ),
    );
    const toSha = commit(upstream.dir, "move a neighbor of an implement quote");

    const result = await runSync(platform, [
      "--checkout",
      upstream.dir,
      "--to",
      toSha,
      "--check",
    ]);

    expect(result.status).toBe(0);
    expect(outputOf(result)).not.toMatch(/If the reference is ambiguous, ask/);
  });

  it("lists commits between the two SHAs that touch files we take", async () => {
    const upstream = seedUpstream();
    const platform = seedPlatform(upstream.sha);
    writeFileSync(
      join(upstream.dir, "skills/engineering/tdd/SKILL.md"),
      `${readFileSync(join(upstream.dir, "skills/engineering/tdd/SKILL.md"), "utf8")}\nTaken file commit.\n`,
    );
    commit(upstream.dir, "touch a taken tdd file");
    mkdirSync(join(upstream.dir, "skills/engineering/pr"), { recursive: true });
    writeFileSync(
      join(upstream.dir, "skills/engineering/pr/SKILL.md"),
      "---\nname: pr\ndescription: Write a PR.\ndisable-model-invocation: true\n---\n",
    );
    const toSha = commit(upstream.dir, "touch a skill we do not take");

    const result = await runSync(platform, [
      "--checkout",
      upstream.dir,
      "--to",
      toSha,
      "--check",
    ]);

    expect(result.status).toBe(0);
    expect(outputOf(result)).toMatch(/touch a taken tdd file/);
    expect(outputOf(result)).not.toMatch(/touch a skill we do not take/);
  });

  it("clones upstream when --checkout is omitted and defaults --to to main", async () => {
    const upstream = seedUpstream();
    writeFileSync(
      join(upstream.dir, "skills/engineering/tdd/SKILL.md"),
      `${readFileSync(join(upstream.dir, "skills/engineering/tdd/SKILL.md"), "utf8")}\nMain tip sentence.\n`,
    );
    const tip = commit(upstream.dir, "main tip change");
    const platform = seedPlatform(upstream.sha);

    const result = await runSync(platform, [], {
      AFK_SKILLS_UPSTREAM: `file://${upstream.dir}`,
    });

    expect(result.status).toBe(0);
    expect(
      readFileSync(join(platform, "packages/shared/src/skills-sha.ts"), "utf8"),
    ).toContain(tip);
    expect(
      readFileSync(join(platform, "skills/upstream/tdd/SKILL.md"), "utf8"),
    ).toContain("Main tip sentence.");
  });

  it("warns when the new upstream references a skill we did not take", async () => {
    const upstream = seedUpstream();
    const platform = seedPlatform(upstream.sha);
    const implement = join(
      upstream.dir,
      "skills/engineering/implement/SKILL.md",
    );
    writeFileSync(
      implement,
      `${readFileSync(implement, "utf8")}\nCall the Skill tool with "wayfinder".\n`,
    );
    const toSha = commit(upstream.dir, "reference a skill we did not take");

    const result = await runSync(platform, [
      "--checkout",
      upstream.dir,
      "--to",
      toSha,
    ]);

    expect(result.status).toBe(0);
    expect(outputOf(result)).toMatch(/wayfinder/);
    expect(outputOf(result)).toMatch(/warn/i);
  });
});

describe("skills-sync is a human-run script", () => {
  it("documents skills-sync as the operations-manual §9 usage", () => {
    const text = readFileSync(
      join(repoRoot, "docs/operations-manual.md"),
      "utf8",
    );
    const section = text.slice(text.indexOf("## 9."));
    expect(section).toContain("node scripts/skills-sync.ts");
    expect(section).toContain("--checkout");
    expect(section).toContain("--check");
    expect(section).not.toMatch(/落地之前，不要同步上游/);
  });

  it("is not registered in the root package.json scripts", () => {
    const pkg = JSON.parse(
      readFileSync(join(repoRoot, "package.json"), "utf8"),
    ) as { scripts: Record<string, string> };
    expect(JSON.stringify(pkg.scripts)).not.toMatch(/skills-sync/);
  });
});
