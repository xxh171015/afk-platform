import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ADAPTED, skillFile, skillFiles } from "@afk/shared/skills-lib";
import { describe, expect, it } from "vitest";
import { AFK_PREFIX_SKILLS, generateAfkSkills } from "./afk-skills.ts";
import { readSkillsPackage } from "./skills-package-text.ts";

const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));

const flatten = (names: readonly string[]): Record<string, string> => {
  const files: Record<string, string> = {};
  for (const name of names) {
    for (const [rel, text] of Object.entries(skillFiles(name)))
      files[`${name}/${rel}`] = text;
  }
  return files;
};

describe("generateAfkSkills", () => {
  it("prefixes name and description, rewrites the three commands, and keeps LICENSE as the upstream text", () => {
    const generated = generateAfkSkills({
      "to-spec/SKILL.md": `---
name: to-spec
description: "Turn the current conversation into a spec"
disable-model-invocation: true
---

Start with /grill-with-docs, then /to-spec, then /to-tickets.
`,
      "to-spec/LICENSE": "MIT License\n",
      "to-spec/agents/openai.yaml": `interface:
  display_name: "To Spec"
  short_description: "Turn a conversation into a spec"
policy:
  allow_implicit_invocation: false
`,
    });

    expect(generated["afk-to-spec/SKILL.md"]).toBe(`---
name: afk-to-spec
description: "[AFK] Turn the current conversation into a spec"
disable-model-invocation: true
---

Start with /afk-grill-with-docs, then /afk-to-spec, then /afk-to-tickets.
`);
    expect(generated["afk-to-spec/LICENSE"]).toBe("MIT License\n");
    expect(generated["afk-to-spec/agents/openai.yaml"]).toBe(`interface:
  display_name: "AFK To Spec"
  short_description: "Turn a conversation into a spec"
policy:
  allow_implicit_invocation: false
`);
  });

  it("for files without extra adaptations, equals upstream plus the three transforms", () => {
    const generated = generateAfkSkills(flatten(AFK_PREFIX_SKILLS));
    expect(generated["afk-to-spec/LICENSE"]).toBe(
      readFileSync(`${repoRoot}skills/upstream/to-spec/LICENSE`, "utf8"),
    );
    expect(generated["afk-grill-with-docs/LICENSE"]).toBe(
      readFileSync(
        `${repoRoot}skills/upstream/grill-with-docs/LICENSE`,
        "utf8",
      ),
    );
    expect(generated["afk-to-tickets/LICENSE"]).toBe(
      readFileSync(`${repoRoot}skills/upstream/to-tickets/LICENSE`, "utf8"),
    );
    expect(generated["afk-grill-with-docs/agents/openai.yaml"]).toBe(
      `interface:
  display_name: "AFK Grill with Docs"
  short_description: "Grill a design and write its docs"
policy:
  allow_implicit_invocation: false
`,
    );
    expect(generated["afk-to-spec/agents/openai.yaml"]).toBe(
      `interface:
  display_name: "AFK To Spec"
  short_description: "Turn a conversation into a spec"
policy:
  allow_implicit_invocation: false
`,
    );
    expect(generated["afk-to-tickets/agents/openai.yaml"]).toBe(
      `interface:
  display_name: "AFK To Tickets"
  short_description: "Split a plan into tracer-bullet tickets"
policy:
  allow_implicit_invocation: false
`,
    );
    const checked = new Set([
      "afk-to-spec/LICENSE",
      "afk-grill-with-docs/LICENSE",
      "afk-to-tickets/LICENSE",
      "afk-grill-with-docs/agents/openai.yaml",
      "afk-to-spec/agents/openai.yaml",
      "afk-to-tickets/agents/openai.yaml",
    ]);
    for (const path of Object.keys(generated)) {
      const source = path.replace(/^afk-/, "");
      if (source in ADAPTED) continue;
      if (checked.has(path)) continue;
      throw new Error(
        `unadapted generated file has no identity check: ${path}`,
      );
    }
  });

  it("generated bodies and afk-setup contain no setup-matt-pocock-skills and no unprefixed planning commands", () => {
    const generated = generateAfkSkills(flatten(AFK_PREFIX_SKILLS));
    const bodies = [
      ...Object.values(generated),
      ...Object.values(skillFiles("afk-setup")),
      ...Object.values(skillFiles("afk-plat")),
    ];
    expect(bodies.length).toBeGreaterThan(0);
    const hits: string[] = [];
    for (const text of bodies) {
      if (/\/setup-matt-pocock-skills/.test(text))
        hits.push("/setup-matt-pocock-skills");
      if (/\/grill-with-docs/.test(text.replaceAll("/afk-grill-with-docs", "")))
        hits.push("/grill-with-docs");
      if (/\/to-spec/.test(text.replaceAll("/afk-to-spec", "")))
        hits.push("/to-spec");
      if (/\/to-tickets/.test(text.replaceAll("/afk-to-tickets", "")))
        hits.push("/to-tickets");
    }
    expect(hits).toEqual([]);
  });
});

describe("the five afk-* skills", () => {
  const packaged = readSkillsPackage();
  const names = [
    "afk-setup",
    "afk-plat",
    "afk-grill-with-docs",
    "afk-to-spec",
    "afk-to-tickets",
  ];

  it("disable model invocation and prefix the description with [AFK]", () => {
    for (const name of names) {
      const skill = packaged[`${name}/SKILL.md`] as string;
      expect(skill, name).toMatch(/^---\nname: /);
      expect(skill, name).toMatch(new RegExp(`^name: ${name}$`, "m"));
      expect(skill, name).toMatch(/^description: "?\[AFK] /m);
      expect(skill, name).toContain("disable-model-invocation: true");
      const yaml = packaged[`${name}/agents/openai.yaml`] as string;
      expect(yaml, name).toContain("allow_implicit_invocation: false");
    }
  });

  it("tells the four .afk readers to re-read after compact, and afk-grill-with-docs to read grilling and domain-modeling by path", () => {
    const reread =
      "Whenever the contents of these files are no longer in your context, for example after the conversation was compacted";
    expect(skillFile("grill-with-docs/SKILL.md")).toContain(reread);
    expect(skillFile("grill-with-docs/SKILL.md")).toContain(
      ".afk/skills/grilling/SKILL.md",
    );
    expect(skillFile("grill-with-docs/SKILL.md")).toContain(
      ".afk/skills/domain-modeling/SKILL.md",
    );
    expect(skillFile("to-spec/SKILL.md")).toContain(
      "Before anything else, read `.afk/planning.md` and `.afk/issue-tracker.md`",
    );
    expect(skillFile("to-spec/SKILL.md")).toContain(reread);
    expect(skillFile("to-tickets/SKILL.md")).toContain(
      "Before anything else, read `.afk/planning.md` and `.afk/issue-tracker.md`",
    );
    expect(skillFile("to-tickets/SKILL.md")).toContain(reread);
    expect(skillFiles("afk-plat")["SKILL.md"]).toContain(reread);
    expect(skillFiles("afk-plat")["SKILL.md"]).toContain("/implement");
    expect(skillFiles("afk-plat")["SKILL.md"]).toContain("/code-review");
  });
});

describe("agent-facing setup phrases", () => {
  it("leaves no remaining 'run the afk-setup skill' in source or templates", () => {
    let out = "";
    try {
      out = execFileSync(
        "git",
        [
          "grep",
          "-n",
          "run the afk-setup skill",
          "--",
          "packages",
          "skills",
          ":!*.test.ts",
        ],
        { cwd: repoRoot, encoding: "utf8" },
      );
    } catch (error) {
      const status = (error as { status?: number }).status;
      if (status !== 1) throw error;
    }
    expect(out).toBe("");
  });
});
