import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { skillFile } from "./skills-lib.ts";
import { UPSTREAM_QUOTES } from "./upstream-quotes.ts";

const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));

const fold = (text: string): string => text.replace(/\s+/g, " ").trim();

const containsFolded = (haystack: string, needle: string): boolean =>
  fold(haystack).includes(fold(needle));

const overlayBullets = (): string[] => {
  const overlay = readFileSync(
    `${repoRoot}packages/pipeline/prompts/overlay.md`,
    "utf8",
  );
  const start = overlay.indexOf("## skill 里的提问点");
  const end = overlay.indexOf("\n## ", start + 1);
  const section = overlay.slice(start, end === -1 ? undefined : end);
  return [...section.matchAll(/^- (.+)$/gm)].map((m) => m[1] as string);
};

describe("upstream quotes the platform depends on", () => {
  it.each(
    UPSTREAM_QUOTES.map((q, i) => ({
      i,
      file: q.file,
      rulePath: q.rule.path,
      q,
    })),
  )("quote $i: $file ↔ $rulePath", ({ q }) => {
    expect(
      containsFolded(skillFile(q.file), q.quote),
      `${q.rule.path}: ${q.rule.text} (quote not in resolved ${q.file})`,
    ).toBe(true);
    expect(
      containsFolded(
        readFileSync(`${repoRoot}${q.rule.path}`, "utf8"),
        q.rule.text,
      ),
      `${q.rule.path}: ${q.rule.text} (rule text not in that file)`,
    ).toBe(true);
  });

  it("registers every overlay 提问点 bullet except the final catch-all", () => {
    const bullets = overlayBullets();
    expect(bullets.length).toBeGreaterThan(1);
    const catchAll = bullets.at(-1) as string;
    expect(catchAll).toMatch(/其他没有列到的提问/);
    const overlayRules = UPSTREAM_QUOTES.filter(
      (q) => q.rule.path === "packages/pipeline/prompts/overlay.md",
    ).map((q) => fold(q.rule.text));
    const missing = bullets
      .slice(0, -1)
      .filter((bullet) => !overlayRules.includes(fold(bullet)));
    expect(missing, "unregistered overlay 提问点").toEqual([]);
  });

  it("covers ticket-pipeline and finalize prompts that skip or do a skill step", () => {
    const paths = new Set(UPSTREAM_QUOTES.map((q) => q.rule.path));
    for (const path of [
      "packages/pipeline/prompts/implement.md",
      "packages/pipeline/prompts/review-spec.md",
      "packages/pipeline/prompts/review-standards.md",
      "packages/pipeline/prompts/review-fix.md",
      "packages/pipeline/prompts/gate-fix.md",
      "packages/pipeline/prompts/final-review-spec.md",
      "packages/pipeline/prompts/final-review-standards.md",
      "packages/pipeline/prompts/final-fix.md",
      "packages/pipeline/prompts/final-tidy.md",
      "packages/pipeline/prompts/rework.md",
    ]) {
      expect(paths.has(path), path).toBe(true);
    }
  });
});
