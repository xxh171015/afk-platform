import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// T6: last commit that still wrote old-layout skill directories. The historical
// table is frozen here; later adapted packageSkillFiles(old names) must not join it.
export const LAST_OLD_LAYOUT = "6ad661c";

const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));

const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: repoRoot, encoding: "utf8" });

/** Skill files plat last wrote under the five old names, local overlaying upstream. */
export function lastWrittenOldSkillFiles(name: string): Record<string, string> {
  const files: Record<string, string> = {};
  for (const tree of ["upstream", "local"] as const) {
    const prefix = `skills/${tree}/${name}/`;
    const listed = git("ls-tree", "-r", "--name-only", LAST_OLD_LAYOUT, prefix);
    for (const path of listed.trim().split("\n").filter(Boolean)) {
      files[path.slice(prefix.length)] = git(
        "show",
        `${LAST_OLD_LAYOUT}:${path}`,
      );
    }
  }
  return files;
}

/** Seed plat last wrote at `docs/agents/domain.md`. */
export function lastWrittenDomainSeed(): string {
  return git(
    "show",
    `${LAST_OLD_LAYOUT}:skills/upstream/setup-matt-pocock-skills/domain.md`,
  );
}
