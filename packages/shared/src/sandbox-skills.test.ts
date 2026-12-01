import { createHash } from "node:crypto";
import {
  lstatSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { prepareSandboxSkills } from "./sandbox-skills.ts";
import { SANDBOX_SKILLS, skillFiles } from "./skills-lib.ts";
import { SKILLS_SHA } from "./skills-sha.ts";

const upstreamRoot = fileURLToPath(
  new URL("../../../skills/upstream/", import.meta.url),
);

const filesIn = (dir: string): Record<string, string> => {
  const files: Record<string, string> = {};
  const walk = (at: string) => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      const full = join(at, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile())
        files[full.slice(dir.length + (dir.endsWith("/") ? 0 : 1))] =
          readFileSync(full, "utf8");
    }
  };
  walk(dir);
  return files;
};

const contentHash = (files: Record<string, string>): string => {
  const listing = `${Object.keys(files)
    .sort()
    .map((path) => {
      const text = files[path];
      if (text === undefined) throw new Error(`missing ${path}`);
      return `${createHash("sha256").update(text).digest("hex")}  ${path}`;
    })
    .join("\n")}\n`;
  return createHash("sha256").update(listing).digest("hex");
};

const homes: string[] = [];
afterEach(() => {
  for (const home of homes.splice(0))
    rmSync(home, { recursive: true, force: true });
});

const homeDir = () => {
  const home = mkdtempSync(join(tmpdir(), "afk-home-"));
  homes.push(home);
  return home;
};

const upstreamSandboxFiles = (): Record<string, string> => {
  const files: Record<string, string> = {};
  for (const name of Object.keys(SANDBOX_SKILLS)) {
    for (const [rel, text] of Object.entries(
      filesIn(join(upstreamRoot, name)),
    )) {
      files[`${name}/${rel}`] = text;
    }
  }
  return files;
};

describe("prepareSandboxSkills", () => {
  it("writes the four sandbox skills under AFK_HOME/skills/<content-hash>, matching upstream", () => {
    const home = homeDir();
    const { dir, hash, skillsSha } = prepareSandboxSkills(home);

    const upstream = upstreamSandboxFiles();
    expect(contentHash(upstream)).toBe(hash);
    expect(dir).toBe(join(home, "skills", hash.slice(0, 16)));
    expect(readdirSync(dir).sort()).toEqual(Object.keys(SANDBOX_SKILLS).sort());
    expect(filesIn(dir)).toEqual(upstream);
    expect(skillsSha).toBe(SKILLS_SHA);
    expect(lstatSync(join(dir, "implement/SKILL.md")).isSymbolicLink()).toBe(
      false,
    );
    expect(statSync(join(dir, "implement/SKILL.md")).ino).not.toBe(
      statSync(join(upstreamRoot, "implement/SKILL.md")).ino,
    );
  });

  it("reuses a generated directory whose contents still match the hash", () => {
    const home = homeDir();
    const first = prepareSandboxSkills(home);
    const ino = statSync(first.dir).ino;
    const again = prepareSandboxSkills(home);
    expect(again.dir).toBe(first.dir);
    expect(statSync(again.dir).ino).toBe(ino);
  });

  it("rewrites a generated directory whose contents no longer match the hash", () => {
    const home = homeDir();
    const { dir } = prepareSandboxSkills(home);
    const original = readFileSync(join(dir, "implement/SKILL.md"), "utf8");
    writeFileSync(join(dir, "implement/SKILL.md"), "corrupted\n");
    const again = prepareSandboxSkills(home);
    expect(again.dir).toBe(dir);
    expect(readFileSync(join(dir, "implement/SKILL.md"), "utf8")).toBe(
      original,
    );
  });

  it("records SKILLS_SHA plus the content hash when a sandbox skill has a local overlay", () => {
    const home = homeDir();
    const plain = prepareSandboxSkills(home);
    const adapted = `${skillFiles("tdd")["SKILL.md"] as string}\n# sandbox overlay\n`;
    const withLocal = prepareSandboxSkills(home, {
      local: { "tdd/SKILL.md": adapted },
    });
    expect(withLocal.hash).not.toBe(plain.hash);
    expect(withLocal.dir).toBe(
      join(home, "skills", withLocal.hash.slice(0, 16)),
    );
    expect(withLocal.dir).not.toBe(plain.dir);
    expect(readFileSync(join(plain.dir, "tdd/SKILL.md"), "utf8")).toBe(
      skillFiles("tdd")["SKILL.md"],
    );
    expect(readFileSync(join(withLocal.dir, "tdd/SKILL.md"), "utf8")).toBe(
      adapted,
    );
    expect(withLocal.skillsSha).toBe(
      `${SKILLS_SHA}+${withLocal.hash.slice(0, 8)}`,
    );
  });
});
