import { ATTACHED_SKILLS, skillFiles } from "@afk/shared/skills-lib";
import { describe, expect, it } from "vitest";
import { UPSTREAM_QUOTES } from "../../shared/src/upstream-quotes.ts";
import { afkPlanningMarkdown } from "./agent-docs.ts";

const descriptionOf = (skillMd: string): string => {
  const match = skillMd.match(/^description:\s*(.+)$/m);
  if (!match) throw new Error("no description");
  const raw = match[1].trim();
  if (
    (raw.startsWith('"') && raw.endsWith('"')) ||
    (raw.startsWith("'") && raw.endsWith("'"))
  )
    return raw.slice(1, -1);
  return raw;
};

const sectionAfter = (md: string, heading: string): string => {
  const start = md.indexOf(heading);
  if (start === -1) return "";
  const end = md.indexOf("\n## ", start + heading.length);
  return md.slice(start, end === -1 ? undefined : end);
};

describe(".afk/planning.md", () => {
  const md = afkPlanningMarkdown("/tmp/afk-home");

  it("has a trigger table 1:1 with .afk/skills/, description verbatim plus path", () => {
    const rows = [
      ...md.matchAll(
        /^\| (?!description |---)(.+) \| `(\.afk\/skills\/[^`]+)` \|$/gm,
      ),
    ].map((m) => ({ description: m[1], path: m[2] }));
    expect(rows.map((r) => r.path)).toEqual(
      ATTACHED_SKILLS.map((name) => `.afk/skills/${name}/SKILL.md`),
    );
    for (const name of ATTACHED_SKILLS) {
      const description = descriptionOf(skillFiles(name)["SKILL.md"] as string);
      const row = rows.find((r) => r.path === `.afk/skills/${name}/SKILL.md`);
      expect(row?.description, name).toBe(description);
    }
  });

  it("names the glossary files instead of 领域文档", () => {
    expect(md).toContain(
      "术语和已定决策看 `docs/agents/domain.md`，没有就看 `.afk/domain.md`。",
    );
    expect(md).not.toContain("领域文档");
  });

  it("registers every 以平台为准 bullet in UPSTREAM_QUOTES", () => {
    const bullets = [
      ...sectionAfter(md, "## 和上游冲突时以这份为准").matchAll(/^- (.+)$/gm),
    ].map((m) => m[1] as string);
    expect(bullets.length).toBeGreaterThan(0);
    const quoted = UPSTREAM_QUOTES.filter(
      (q) => q.rule.path === "packages/cli/src/agent-docs.ts",
    ).map((q) => q.rule.text.replace(/\s+/g, " ").trim());
    const missing = bullets.filter(
      (bullet) => !quoted.includes(bullet.replace(/\s+/g, " ").trim()),
    );
    expect(missing, "unregistered planning.md 以平台为准 bullet").toEqual([]);
  });
});
