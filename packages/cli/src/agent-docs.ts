import { join } from "node:path";
import { ATTACHED_SKILLS, skillFiles } from "@afk/shared/skills-lib";

// Planning conventions for `.afk/planning.md`. Local rule files and `## Agent skills` are no longer written.

export const DOMAIN_PATH = "docs/agents/domain.md";
export const CLAUDE_RULES_PATH = "CLAUDE.local.md";
export const CURSOR_RULES_PATH = ".cursor/rules/afk-platform.mdc";
export const AFK_PLANNING_PATH = ".afk/planning.md";
export const AFK_DOMAIN_PATH = ".afk/domain.md";

// Planning starts from the platform's plat, skills and files (`plat sync`, self-update.ts); research and prototypes
// leave nothing in the person's checkout (GLOSSARY「Scratch files」); files grilling / to-spec / to-tickets change
// wait for `plat spec confirm`, and the person picks which (ADR 0005, ADR 0013).
function planningSection(afkHome: string): string {
  const worktrees = join(afkHome, "planning");
  return [
    "## Planning on this machine",
    "",
    "- Before you start grill-with-docs, to-spec or to-tickets, run `plat sync`: it brings plat, the planning skills and these files up to the platform's. When its output says something was updated, tell the person in one line what changed, then go on; nothing needs them to act.",
    `- Do research and prototypes in a temporary git worktree under \`${worktrees}\` (for example \`${join(worktrees, "research-<name>")}\`), never in this checkout: do not write files here for them or switch this checkout's branch.`,
    "- Push what they found to a `research/<name>` or `prototype/<name>` branch and keep that branch: the decision it informs links to it. Then remove the temporary worktree (`git worktree remove`).",
    "- Keep no notes of them on this machine.",
    "- grilling、to-spec、to-tickets 在这个仓库里改的文件都不提交、不推送。",
    "- `plat spec confirm` 列出本地改动要你选时，把清单给人看，问哪些是这次规划改的，再用 `--send` / `--keep-local` 重跑；不要自己猜。",
    "",
  ].join("\n");
}

function skillDescription(skillMd: string): string {
  const match = skillMd.match(/^description:\s*(.+)$/m);
  if (!match) throw new Error("no description");
  const raw = match[1].trim();
  if (
    (raw.startsWith('"') && raw.endsWith('"')) ||
    (raw.startsWith("'") && raw.endsWith("'"))
  )
    return raw.slice(1, -1);
  return raw;
}

function attachedSkillsTable(): string {
  const rows = ATTACHED_SKILLS.map((name) => {
    const description = skillDescription(
      skillFiles(name)["SKILL.md"] as string,
    );
    return `| ${description} | \`.afk/skills/${name}/SKILL.md\` |`;
  });
  return [
    "## 什么时候读哪个 skill",
    "",
    '情况符合 description 时，读这个文件照做。附件里写 `Skill tool with "x"` 且 `.afk/skills/x/` 在时，按路径读它。机器上另装了原生的同名 skill 时，用 `.afk/skills/` 这份。',
    "",
    "| description | path |",
    "| --- | --- |",
    ...rows,
    "",
  ].join("\n");
}

function platformWinsSection(): string {
  return [
    "## 和上游冲突时以这份为准",
    "",
    "- 原型和调研放临时 worktree，不要写在这个 checkout 里；派子 agent 去做时，把临时 worktree、不提交这几条写进给它的任务",
    "- prototype 要在 issue 上留的指针，改成写进 spec 或票正文",
    "- wizard 写出的脚本按规划改的文件处理，不提交",
    "",
  ].join("\n");
}

/** `.afk/planning.md`: the planning conventions plus this command sequence and where domain docs live. */
export function afkPlanningMarkdown(afkHome: string): string {
  return [
    planningSection(afkHome).trimEnd(),
    "- 这一套命令的顺序：`/afk-grill-with-docs` → `/afk-to-spec` → `/afk-to-tickets`，不要接到不带前缀的同名命令上。",
    "- 术语和已定决策看 `docs/agents/domain.md`，没有就看 `.afk/domain.md`。",
    "",
    attachedSkillsTable().trimEnd(),
    "",
    platformWinsSection().trimEnd(),
    "",
  ].join("\n");
}

// `section` (its first line is its `## ` heading) replaces the section of that heading up to the next level-two
// heading, or is appended.
const isHeading = (heading: string) => (line: string) =>
  line.trimEnd() === heading;

/** The text without the section of `heading`, up to the next level-two heading. */
export function withoutSection(text: string, heading: string): string {
  const lines = text.split("\n");
  const start = lines.findIndex(isHeading(heading));
  if (start === -1) return text;
  let end = lines.findIndex((line, i) => i > start && /^## /.test(line));
  if (end === -1) end = lines.length;
  return [...lines.slice(0, start), ...lines.slice(end)].join("\n");
}

/** The section of `heading` up to the next level-two heading, or undefined. */
export function sectionOf(text: string, heading: string): string | undefined {
  const lines = text.split("\n");
  const start = lines.findIndex(isHeading(heading));
  if (start === -1) return undefined;
  let end = lines.findIndex((line, i) => i > start && /^## /.test(line));
  if (end === -1) end = lines.length;
  return lines.slice(start, end).join("\n");
}
