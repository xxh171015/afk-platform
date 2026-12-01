import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { readSkillsPackage } from "./skills-package-text.ts";

const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
// spec/393-afk-skills-coexistence including ADR 0014 (#394): the skills/ layout this ticket moves.
const BEFORE = "30ef6dae391e5c8cc55008642d27d72d8732bfb7";

const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: repoRoot, encoding: "utf8" });

describe("the skills package plat writes", () => {
  it("is byte-identical to the planning files packaged before the upstream/local/own layout", () => {
    const listed = git("ls-tree", "-r", "--name-only", BEFORE, "skills/")
      .trim()
      .split("\n")
      .filter((path) => path.includes("/") && !path.endsWith("VENDORED.md"))
      .map((path) => path.slice("skills/".length));
    const pkg = readSkillsPackage();
    for (const path of listed) {
      if (path.startsWith("afk-setup/")) continue;
      if (
        path === "grill-with-docs/SKILL.md" ||
        path === "to-spec/SKILL.md" ||
        path === "to-tickets/SKILL.md" ||
        path === "domain-modeling/ADR-FORMAT.md" ||
        path === "domain-modeling/GLOSSARY-FORMAT.md"
      )
        continue;
      expect(pkg[path], path).toBe(git("show", `${BEFORE}:skills/${path}`));
    }
    const extra = Object.keys(pkg).filter((path) => !listed.includes(path));
    expect(extra.length).toBeGreaterThan(0);
    expect(extra.every((path) => path.startsWith("afk-"))).toBe(true);
  });
});
