import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join } from "node:path";

// Files plat writes into a checkout for this machine only: kept out of git through the repo's .git/info/exclude,
// which is never committed or pushed. Entries are `/<path>`, from the repo's top.

function git(cwd: string, args: string[]): { code: number; out: string } {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  return { code: result.status ?? -1, out: result.stdout ?? "" };
}

/** Whether git tracks `path` (from the repo's top) in this checkout. */
export const isTracked = (repo: string, path: string): boolean =>
  git(repo, ["ls-files", "--error-unmatch", "--", path]).code === 0;

function excludeFile(repo: string): string {
  const where = git(repo, [
    "rev-parse",
    "--git-path",
    "info/exclude",
  ]).out.trim();
  return isAbsolute(where) ? where : join(repo, where);
}

const entry = (path: string) => `/${path.replace(/^\/+/, "")}`;

/** Exclude lines plat always maintains for `.afk/` and `afk-*` skills. Fourth line only when `.cursor/skills` is in use. */
export function platformExcludePaths(repo: string): string[] {
  const paths = [".afk/", ".agents/skills/afk-*", ".claude/skills/afk-*"];
  if (existsSync(join(repo, ".cursor/skills")))
    paths.push(".cursor/skills/afk-*");
  return paths;
}

/** The entries for `paths` that the repo's .git/info/exclude lacks. */
export function missingExcludes(repo: string, paths: string[]): string[] {
  const file = excludeFile(repo);
  const have = new Set(
    existsSync(file) ? readFileSync(file, "utf8").split("\n") : [],
  );
  return [...new Set(paths.map(entry))].filter((line) => !have.has(line));
}

/** Adds the entries for `paths` the repo's .git/info/exclude lacks; returns the lines added. */
export function excludeLocally(repo: string, paths: string[]): string[] {
  const missing = missingExcludes(repo, paths);
  if (missing.length === 0) return [];
  const file = excludeFile(repo);
  const text = existsSync(file) ? readFileSync(file, "utf8") : "";
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(
    file,
    `${text && !text.endsWith("\n") ? "\n" : ""}${missing.join("\n")}\n`,
  );
  return missing;
}

/** Drops exclude lines for which `drop` is true; returns the lines removed. */
export function dropExcludeLines(
  repo: string,
  drop: (line: string) => boolean,
): string[] {
  const file = excludeFile(repo);
  if (!existsSync(file)) return [];
  const text = readFileSync(file, "utf8");
  const body = text.endsWith("\n")
    ? text.slice(0, -1).split("\n")
    : text.split("\n");
  const kept: string[] = [];
  const removed: string[] = [];
  for (const line of body) {
    if (drop(line)) removed.push(line);
    else kept.push(line);
  }
  if (removed.length === 0) return [];
  writeFileSync(file, kept.length === 0 ? "" : `${kept.join("\n")}\n`);
  return removed;
}
