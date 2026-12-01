import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  PLANNING_SKILLS,
  SANDBOX_SKILLS,
  skillFile,
  skillFiles,
} from "@afk/shared/skills-lib";
import { describe, expect, it } from "vitest";
import { readAfkSetupSkill } from "./afk-setup-text.ts";

// The afk-setup skill is what `/afk-setup` follows. GitLab-only projects must not be stopped for gh at step 1.

const section = (skill: string, heading: string, next: string): string => {
  const start = skill.indexOf(heading);
  const end = skill.indexOf(next);
  return skill.slice(start, end);
};

describe("the afk-setup skill", () => {
  it("does not stop at the first step when gh is missing on a GitLab-only project", () => {
    // the machine check is plat setup's, which asks for gh only when a repo is on GitHub (plat-setup.test.ts)
    const plat = readFileSync(
      fileURLToPath(new URL("./index.ts", import.meta.url)),
      "utf8",
    );
    expect(plat).toMatch(
      /hostKindOfUrl\(url\) === "github"\)\)[\s\S]{0,80}"gh", \["auth", "status"\]/,
    );
    const prepare = section(readAfkSetupSkill(), "## 1. Prepare", "## 2.");
    expect(prepare).toContain("plat setup --json");
    expect(prepare).not.toMatch(/\bgh\b/);
  });

  it("stops a GitHub project that is not logged into gh, and names the login command", () => {
    // plat setup's machine check names `gh auth login` for a repo on GitHub; the skill passes each problem on and stops
    const plat = readFileSync(
      fileURLToPath(new URL("./index.ts", import.meta.url)),
      "utf8",
    );
    expect(plat).toContain(
      "gh is not logged in, and a repo is on GitHub: gh auth login",
    );
    const prepare = section(readAfkSetupSkill(), "## 1. Prepare", "## 2.");
    expect(prepare).toMatch(
      /"error": "not-ready"[\s\S]*?each line of `problems`[\s\S]*?stop/,
    );
    expect(prepare).toContain("Do not install anything or log in for them");
  });

  it("runs plat doctor before the report", () => {
    // plat setup --finish ends with plat doctor
    const skill = readAfkSetupSkill();
    const finish = skill.indexOf("plat setup --finish --json");
    const report = skill.indexOf("## 4. Report");
    expect(finish).toBeGreaterThan(0);
    expect(finish).toBeLessThan(report);
    expect(skill.slice(report)).toMatch(/plat doctor/);
  });

  it("does not tell the agent to write Running unattended, and still fills the rest of AGENTS.md from the code", () => {
    const write = section(
      readAfkSetupSkill(),
      "## 2. Write what each worktree lacks",
      "## 3.",
    );
    expect(write).not.toMatch(/Running unattended/);
    expect(write).not.toMatch(/无人值守/);
    expect(write).not.toContain("AGENTS.md#Running unattended");
    expect(write).toMatch(/how to run the tests/);
    expect(write).toMatch(/single test file/);
    expect(write).toMatch(/CONTRIBUTING\.md/);
    expect(write).toMatch(/CODING_STANDARDS\.md/);
  });

  it("points the person at the prefixed planning commands", () => {
    const intro = readAfkSetupSkill().split("## 1. Prepare")[0] ?? "";
    expect(intro).toContain("/afk-grill-with-docs");
    expect(intro).toContain("/afk-to-spec");
    expect(intro).toContain("/afk-to-tickets");
    const unprefixed = intro
      .replaceAll("/afk-grill-with-docs", "")
      .replaceAll("/afk-to-spec", "")
      .replaceAll("/afk-to-tickets", "");
    expect(unprefixed).not.toMatch(/\bgrill-with-docs\b/);
    expect(unprefixed).not.toMatch(/\bto-spec\b/);
    expect(unprefixed).not.toMatch(/\bto-tickets\b/);
  });

  it("tells planning skills to run /afk-setup when there is no tracker, not /setup-matt-pocock-skills", () => {
    for (const name of ["to-spec", "to-tickets"]) {
      const text = skillFile(`${name}/SKILL.md`);
      expect(text).toContain("/afk-setup");
      expect(text).not.toMatch(/\/setup-matt-pocock-skills/);
    }
  });

  it("tells a non-Node repo to change every run: in the gates example", () => {
    const gates = skillFiles("afk-setup")["gates.md"] as string;
    expect(gates).toMatch(/commands the repo already runs/);
    expect(gates).toMatch(/not Node must change every `run:`/);
    expect(gates).toMatch(/command not found/);
  });

  it("no longer creates triage labels, and no skill still depends on those GitHub labels", () => {
    expect(readAfkSetupSkill()).not.toMatch(/gh label/);
    const names = [
      ...Object.keys(PLANNING_SKILLS),
      ...Object.keys(SANDBOX_SKILLS),
      "afk-setup",
    ];
    expect(names.length).toBeGreaterThan(0);
    const hits: string[] = [];
    for (const name of names) {
      const text = skillFiles(name)["SKILL.md"];
      if (text !== undefined && /gh label/.test(text)) hits.push(name);
    }
    expect(hits).toEqual([]);
  });
});
