import { describe, expect, it } from "vitest";
import { PLANNING_SKILLS, skillFile, skillFiles } from "./skills-lib.ts";

describe("skillFiles", () => {
  it("returns every file of a planning skill, with local overlaying upstream", () => {
    const files = skillFiles("to-spec");
    expect(files["SKILL.md"]).toBe(skillFile("to-spec/SKILL.md"));
    expect(files["SKILL.md"]).toContain("/afk-setup");
    expect(files.LICENSE).toContain("MIT License");
    expect(Object.keys(files).sort()).toEqual(
      ["LICENSE", "SKILL.md", "agents/openai.yaml"].sort(),
    );
  });

  it("returns the platform-owned afk-setup skill", () => {
    const files = skillFiles("afk-setup");
    expect(files["SKILL.md"]).toContain("# AFK setup");
    expect(files["gates.md"]).toMatch(/not Node must change every `run:`/);
  });

  it("does not treat attached extras as planning skills", () => {
    for (const name of ["prototype", "research", "diagnosing-bugs", "wizard"]) {
      expect(name in PLANNING_SKILLS).toBe(false);
      expect(Object.keys(skillFiles(name)).length).toBeGreaterThan(0);
    }
  });
});
