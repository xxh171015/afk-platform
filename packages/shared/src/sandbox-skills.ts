import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { SANDBOX_SKILLS, skillFiles } from "./skills-lib.ts";
import { readSkillsTree } from "./skills-lib-text.ts";
import { SKILLS_SHA } from "./skills-sha.ts";

export type SandboxSkills = {
  dir: string;
  hash: string;
  skillsSha: string;
};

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
  const listing = `${Object.entries(files)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(
      ([path, text]) =>
        `${createHash("sha256").update(text).digest("hex")}  ${path}`,
    )
    .join("\n")}\n`;
  return createHash("sha256").update(listing).digest("hex");
};

const sandboxFiles = (
  extraLocal?: Record<string, string>,
): Record<string, string> => {
  const files: Record<string, string> = {};
  for (const name of Object.keys(SANDBOX_SKILLS)) {
    for (const [rel, text] of Object.entries(skillFiles(name))) {
      const path = `${name}/${rel}`;
      files[path] = extraLocal?.[path] ?? text;
    }
  }
  return files;
};

const sandboxAdapted = (extraLocal?: Record<string, string>): boolean => {
  const local = { ...readSkillsTree().local, ...extraLocal };
  return Object.keys(SANDBOX_SKILLS).some((name) =>
    Object.keys(local).some((path) => path.startsWith(`${name}/`)),
  );
};

const writeDir = (dest: string, files: Record<string, string>) => {
  const parent = dirname(dest);
  mkdirSync(parent, { recursive: true });
  const tmp = mkdtempSync(join(parent, ".tmp-"));
  try {
    for (const [path, text] of Object.entries(files)) {
      const file = join(tmp, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text);
    }
    try {
      renameSync(tmp, dest);
    } catch (error) {
      if (existsSync(dest) && contentHash(filesIn(dest)) === contentHash(files))
        return;
      if (existsSync(dest)) rmSync(dest, { recursive: true, force: true });
      try {
        renameSync(tmp, dest);
      } catch {
        throw error;
      }
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
};

/** Resolve implement, tdd, code-review, codebase-design and write them under `<home>/skills/<content sha256 first 16>/`. */
export function prepareSandboxSkills(
  home: string,
  options?: { local?: Record<string, string> },
): SandboxSkills {
  const files = sandboxFiles(options?.local);
  const hash = contentHash(files);
  const dir = join(home, "skills", hash.slice(0, 16));
  if (!(existsSync(dir) && contentHash(filesIn(dir)) === hash))
    writeDir(dir, files);
  return {
    dir,
    hash,
    skillsSha: sandboxAdapted(options?.local)
      ? `${SKILLS_SHA}+${hash.slice(0, 8)}`
      : SKILLS_SHA,
  };
}
