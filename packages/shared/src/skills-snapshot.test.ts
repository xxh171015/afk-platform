import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  ADAPTED,
  ATTACHED_SKILLS,
  PLANNING_SKILLS,
  SANDBOX_SKILLS,
  skillFile,
  skillFiles,
  TEMPLATE_FILES,
  VENDORED_DIRS,
} from "./skills-lib.ts";
import { SKILLS_SHA } from "./skills-sha.ts";

const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));

const READ_FILES = [
  "to-spec/SKILL.md",
  "to-tickets/SKILL.md",
  "implement/SKILL.md",
  "tdd/SKILL.md",
  "code-review/SKILL.md",
  ...TEMPLATE_FILES,
];

const diskOf = (file: string): string => {
  const local = `${repoRoot}skills/local/${file}`;
  if (existsSync(local)) return readFileSync(local, "utf8");
  return readFileSync(`${repoRoot}skills/upstream/${file}`, "utf8");
};

const filesIn = (dir: string): Record<string, string> => {
  const files: Record<string, string> = {};
  const walk = (at: string) => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      const full = join(at, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile())
        files[full.slice(dir.length + 1)] = readFileSync(full, "utf8");
    }
  };
  walk(dir);
  return files;
};

describe("what is copied from mattpocock/skills", () => {
  // Guard: bumping SKILLS_SHA without matching VENDORED.md fails `pnpm check`.
  it.each(VENDORED_DIRS)("%s was copied at the pinned SHA", (dir) => {
    expect(readFileSync(`${repoRoot}${dir}/VENDORED.md`, "utf8")).toContain(
      SKILLS_SHA,
    );
  });

  // Guard: a copy edited by hand, or reformatted by an editor, fails here. Adaptations go in skills/local/.
  it.each(VENDORED_DIRS)("%s holds the files as copied", (dir) => {
    const note = readFileSync(`${repoRoot}${dir}/VENDORED.md`, "utf8");
    const listed = new Map(
      [...note.matchAll(/^([0-9a-f]{64}) {2}(.+)$/gm)].map(([, hash, path]) => [
        path as string,
        hash as string,
      ]),
    );
    expect(listed.size).toBeGreaterThan(0);
    const tops = new Set([...listed.keys()].map((path) => path.split("/")[0]));
    const onDisk = (
      readdirSync(`${repoRoot}${dir}`, { recursive: true }) as string[]
    )
      .filter((path) => tops.has(path.split("/")[0] as string))
      .filter((path) => statSync(`${repoRoot}${dir}/${path}`).isFile());
    expect(onDisk.sort()).toEqual([...listed.keys()].sort());
    const edited = onDisk.filter(
      (path) =>
        createHash("sha256")
          .update(readFileSync(`${repoRoot}${dir}/${path}`))
          .digest("hex") !== listed.get(path),
    );
    expect(edited, "changed since it was copied").toEqual([]);
  });

  it.each([
    ...Object.keys(PLANNING_SKILLS).map((name) => `skills/upstream/${name}`),
    ...Object.keys(SANDBOX_SKILLS).map(
      (name) => `packages/pipeline/skills/${name}`,
    ),
  ])("%s is a whole skill, with the upstream license", (dir) => {
    const name = dir.split("/").at(-1);
    const skill = readFileSync(`${repoRoot}${dir}/SKILL.md`, "utf8");
    expect(skill).toMatch(new RegExp(`^---\\n(?:\\n)?name: ${name}\\n`));
    expect(readFileSync(`${repoRoot}${dir}/LICENSE`, "utf8")).toContain(
      "MIT License",
    );
  });

  it.each(READ_FILES)("%s is read from where it is kept", (file) => {
    expect(skillFile(file)).toBe(diskOf(file));
  });

  it("gives back the file as written in the skills repo", () => {
    const toSpec = skillFile("to-spec/SKILL.md");
    expect(toSpec.startsWith("---\nname: to-spec\n")).toBe(true);
    expect(toSpec).toContain("## Problem Statement");
  });
});

describe("the pinned SHA", () => {
  it("is written down in one place: the constant", () => {
    const tracked = execFileSync("git", ["grep", "-l", SKILLS_SHA], {
      cwd: repoRoot,
      encoding: "utf8",
    })
      .trim()
      .split("\n")
      // the notes on the copies (held to it above), the overlay, which says which skills it was written for (a test
      // in the pipeline package holds that SHA to the constant), the tracker-doc templates (a test in the cli
      // package does the same), and the generated tracker doc in this repo
      .filter(
        (file) =>
          !VENDORED_DIRS.some((dir) => file === `${dir}/VENDORED.md`) &&
          !file.startsWith("packages/cli/templates/") &&
          file !== "packages/pipeline/prompts/overlay.md" &&
          file !== "docs/agents/issue-tracker.md",
      );
    expect(tracked).toEqual(["packages/shared/src/skills-sha.ts"]);
  });
});

describe("adaptations", () => {
  const localRoot = `${repoRoot}skills/local`;
  const localFiles = existsSync(localRoot)
    ? (readdirSync(localRoot, { recursive: true }) as string[]).filter((path) =>
        statSync(`${localRoot}/${path}`).isFile(),
      )
    : [];

  it("registers each file under skills/local, and nothing else", () => {
    expect([...localFiles].sort()).toEqual(Object.keys(ADAPTED).sort());
  });

  it("has an upstream file at the same path as every adaptation", () => {
    for (const path of Object.keys(ADAPTED)) {
      expect(existsSync(`${repoRoot}skills/upstream/${path}`), path).toBe(true);
    }
  });

  it("does not keep an adaptation that is identical to upstream", () => {
    const same = Object.keys(ADAPTED).filter(
      (path) =>
        readFileSync(`${repoRoot}skills/local/${path}`, "utf8") ===
        readFileSync(`${repoRoot}skills/upstream/${path}`, "utf8"),
    );
    expect(same).toEqual([]);
  });

  it("has no unresolved conflict markers", () => {
    const marked = localFiles.filter((path) =>
      /^(<<<<<<< |=======|>>>>>>> )/m.test(
        readFileSync(`${localRoot}/${path}`, "utf8"),
      ),
    );
    expect(marked).toEqual([]);
  });

  it("prefers the local file over upstream", () => {
    expect(skillFile("to-spec/SKILL.md")).toContain("/afk-setup");
    expect(skillFile("to-spec/SKILL.md")).not.toMatch(
      /\/setup-matt-pocock-skills/,
    );
    expect(skillFile("to-tickets/SKILL.md")).toContain("/afk-setup");
    expect(
      readFileSync(`${repoRoot}skills/upstream/to-spec/SKILL.md`, "utf8"),
    ).toContain("/setup-matt-pocock-skills");
    expect(
      readFileSync(`${repoRoot}skills/upstream/to-tickets/SKILL.md`, "utf8"),
    ).toContain("/setup-matt-pocock-skills");
  });
});

describe("the sandbox copy", () => {
  it.each(Object.keys(SANDBOX_SKILLS))(
    "packages/pipeline/skills/%s equals the resolved lib byte for byte",
    (name) => {
      expect(skillFiles(name)).toEqual(
        filesIn(`${repoRoot}packages/pipeline/skills/${name}`),
      );
    },
  );
});

describe("attached skills taken for later .afk/skills", () => {
  it.each(ATTACHED_SKILLS.filter((name) => !(name in PLANNING_SKILLS)))(
    "upstream/%s is present and is not a planning skill plat installs",
    (name) => {
      expect(skillFile(`${name}/SKILL.md`)).toMatch(
        new RegExp(`^---\\n(?:\\n)?name: ${name}\\n`),
      );
      expect(name in PLANNING_SKILLS).toBe(false);
    },
  );
});
