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
    expect(Object.keys(pkg).sort()).toEqual([...listed].sort());
    for (const path of listed)
      expect(pkg[path], path).toBe(git("show", `${BEFORE}:skills/${path}`));
  });
});
