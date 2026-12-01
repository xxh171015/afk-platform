import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

// The three trees under skills/, every file by its path inside that tree (e.g. "to-spec/SKILL.md").
// A module of its own so the plat the platform hands out (packages/api/src/cli/cli-bundle.ts) can carry the files
// inside it instead of reading the disk.

const root = fileURLToPath(new URL("../../../skills", import.meta.url));

function filesUnder(dir: string): Record<string, string> {
  const files: Record<string, string> = {};
  if (!existsSync(dir)) return files;
  const walk = (current: string) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else {
        const path = relative(dir, full);
        if (path.includes("/")) files[path] = readFileSync(full, "utf8");
      }
    }
  };
  walk(dir);
  return files;
}

export type SkillsTree = {
  upstream: Record<string, string>;
  local: Record<string, string>;
  own: Record<string, string>;
};

export const readSkillsTree = (): SkillsTree => ({
  upstream: filesUnder(join(root, "upstream")),
  local: filesUnder(join(root, "local")),
  own: filesUnder(join(root, "own")),
});
