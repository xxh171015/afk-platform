// Platform rules that target a sentence in an upstream skill. If upstream changes that sentence, these tests fail
// and the rule has to be checked. `quote` is matched in the resolved skill file (local overlay applied);
// `rule.text` is matched in the platform file. Matching is exact except for whitespace and newlines.

export type UpstreamQuote = {
  file: string;
  quote: string;
  rule: { path: string; text: string };
};

const overlay = "packages/pipeline/prompts/overlay.md";
const implement = "packages/pipeline/prompts/implement.md";
const reviewSpec = "packages/pipeline/prompts/review-spec.md";
const reviewStandards = "packages/pipeline/prompts/review-standards.md";
const reviewFix = "packages/pipeline/prompts/review-fix.md";
const gateFix = "packages/pipeline/prompts/gate-fix.md";
const finalReviewSpec = "packages/pipeline/prompts/final-review-spec.md";
const finalReviewStandards =
  "packages/pipeline/prompts/final-review-standards.md";
const finalFix = "packages/pipeline/prompts/final-fix.md";
const finalTidy = "packages/pipeline/prompts/final-tidy.md";
const rework = "packages/pipeline/prompts/rework.md";
const ticketFiles = "packages/shared/src/ticket-files.ts";
const specTemplate = "packages/shared/src/spec-template.ts";
const trackerPlatform = "packages/cli/templates/platform.md";

export const UPSTREAM_QUOTES: UpstreamQuote[] = [
  {
    file: "implement/SKILL.md",
    quote: "If the reference is ambiguous, ask.",
    rule: {
      path: overlay,
      text: 'implement 的"reference 不明确就问"：票就是 `/context/ticket.md`，不会有别的引用。',
    },
  },
  {
    file: "implement/SKILL.md",
    quote:
      "Run typechecking regularly, single test files regularly, and the full test suite once at the end.",
    rule: {
      path: overlay,
      text: 'implement 的"经常跑类型检查和单个测试文件"：单个测试文件怎么跑看仓库的 `AGENTS.md`。',
    },
  },
  {
    file: "tdd/SKILL.md",
    quote:
      "Before writing any test, write down the seams under test and confirm them with the user.",
    rule: {
      path: overlay,
      text: 'tdd 的"写测试前和用户确认 seams"：`/context/spec.md` 的 Testing Decisions 里的 seams 已经确认过，不要再确认；没有写 seams 时，在已有测试的最高一层写，并把你选的 seam 写进 `decisions`（`kind` 是 `choice`）。',
    },
  },
  {
    file: "code-review/SKILL.md",
    quote: "If they didn't specify one, ask for it.",
    rule: {
      path: overlay,
      text: 'code-review 的"向用户要固定点"：固定点是 `/context/run.json` 的 `baseSha`，按 skill 原文用三点 diff：`git diff <baseSha>...HEAD`。recheck 除外：范围是 `/context/recheck.json` 的 `fromSha` 到 `toSha`、`paths` 里的文件，用 `git diff <fromSha> <toSha> --` 加上那些路径，不要用 `git diff <baseSha>...HEAD`。',
    },
  },
  {
    file: "code-review/SKILL.md",
    quote: "If nothing is found, ask the user where the spec is.",
    rule: {
      path: overlay,
      text: 'code-review 的"问 spec 在哪"：由这个阶段的 prompt 给出。',
    },
  },
  {
    file: "implement/SKILL.md",
    quote: "Once done, commit your work to the current branch.",
    rule: {
      path: implement,
      text: "**提交照做**",
    },
  },
  {
    file: "implement/SKILL.md",
    quote:
      'Then call the Skill tool with "code-review" to review the work. Commit any fixes on top.',
    rule: {
      path: implement,
      text: "**跳过调用 code-review 和随后的修复提交**",
    },
  },
  {
    file: "tdd/SKILL.md",
    quote: "Refactoring is not part of the loop.",
    rule: {
      path: implement,
      text: "但**只做红 → 绿**",
    },
  },
  {
    file: "code-review/SKILL.md",
    quote: "If they didn't specify one, ask for it.",
    rule: {
      path: reviewSpec,
      text: "它的第 1–3 步已经替你做完了",
    },
  },
  {
    file: "code-review/SKILL.md",
    quote:
      'The brief: "Report: (a) requirements the spec asked for that are missing or partial;',
    rule: {
      path: reviewSpec,
      text: "**你就是第 4 步里 Spec 轴的子 agent**",
    },
  },
  {
    file: "code-review/SKILL.md",
    quote: "If they didn't specify one, ask for it.",
    rule: {
      path: reviewStandards,
      text: "第 1 步已经替你做完了",
    },
  },
  {
    file: "code-review/SKILL.md",
    quote:
      "Search the repo for every file that documents how code should be written.",
    rule: {
      path: reviewStandards,
      text: "第 3 步不要跳过",
    },
  },
  {
    file: "code-review/SKILL.md",
    quote:
      'The brief: "Report, per file/hunk where relevant, (a) every place the diff violates a documented standard:',
    rule: {
      path: reviewStandards,
      text: "**你就是第 4 步里 Standards 轴的子 agent**",
    },
  },
  {
    file: "tdd/SKILL.md",
    quote: "Write the failing test first, then only enough code to pass it.",
    rule: {
      path: reviewFix,
      text: "只做红 → 绿，不重构",
    },
  },
  {
    file: "diagnosing-bugs/SKILL.md",
    quote:
      "A discipline for hard bugs. Skip phases only when explicitly justified.",
    rule: {
      path: reviewFix,
      text: "不要读 `diagnosing-bugs`",
    },
  },
  {
    file: "tdd/SKILL.md",
    quote: "Write the failing test first, then only enough code to pass it.",
    rule: {
      path: gateFix,
      text: "只做红 → 绿，不重构",
    },
  },
  {
    file: "diagnosing-bugs/SKILL.md",
    quote:
      "A discipline for hard bugs. Skip phases only when explicitly justified.",
    rule: {
      path: gateFix,
      text: "不要读 `diagnosing-bugs`",
    },
  },
  {
    file: "code-review/SKILL.md",
    quote: "If they didn't specify one, ask for it.",
    rule: {
      path: finalReviewSpec,
      text: "它的第 1–3 步已经替你做完了",
    },
  },
  {
    file: "code-review/SKILL.md",
    quote:
      'The brief: "Report: (a) requirements the spec asked for that are missing or partial;',
    rule: {
      path: finalReviewSpec,
      text: "**你就是第 4 步里 Spec 轴的子 agent**",
    },
  },
  {
    file: "code-review/SKILL.md",
    quote: "If they didn't specify one, ask for it.",
    rule: {
      path: finalReviewStandards,
      text: "第 1 步已经替你做完了",
    },
  },
  {
    file: "code-review/SKILL.md",
    quote:
      "Search the repo for every file that documents how code should be written.",
    rule: {
      path: finalReviewStandards,
      text: "第 3 步不要跳过",
    },
  },
  {
    file: "tdd/SKILL.md",
    quote: "Write the failing test first, then only enough code to pass it.",
    rule: {
      path: finalFix,
      text: "只做红 → 绿，不重构",
    },
  },
  {
    file: "diagnosing-bugs/SKILL.md",
    quote:
      "A discipline for hard bugs. Skip phases only when explicitly justified.",
    rule: {
      path: finalFix,
      text: "不要读 `diagnosing-bugs`",
    },
  },
  {
    file: "tdd/SKILL.md",
    quote: "TDD is the red → green loop.",
    rule: {
      path: finalTidy,
      text: "不读 tdd（行为不变，没有新测试）",
    },
  },
  {
    file: "tdd/SKILL.md",
    quote: "Write the failing test first, then only enough code to pass it.",
    rule: {
      path: rework,
      text: "只做红 → 绿，不重构",
    },
  },
  {
    file: "diagnosing-bugs/SKILL.md",
    quote:
      "A discipline for hard bugs. Skip phases only when explicitly justified.",
    rule: {
      path: rework,
      text: "不要读 `diagnosing-bugs`",
    },
  },
  {
    file: "to-tickets/SKILL.md",
    quote: "## Parent",
    rule: {
      path: ticketFiles,
      text: "parent: named(/^parent$/i),",
    },
  },
  {
    file: "to-tickets/SKILL.md",
    quote: "## Acceptance criteria",
    rule: {
      path: ticketFiles,
      text: "acceptance: named(/^acceptance criteria$/i),",
    },
  },
  {
    file: "to-tickets/SKILL.md",
    quote: "## Blocked by",
    rule: {
      path: ticketFiles,
      text: "blockedBy: named(/^blocked by$/i),",
    },
  },
  {
    file: "to-spec/SKILL.md",
    quote: "## Problem Statement",
    rule: {
      path: specTemplate,
      text: "as to-spec's template names it",
    },
  },
  {
    file: "to-spec/SKILL.md",
    quote: "## Solution",
    rule: {
      path: specTemplate,
      text: "as to-spec's template names it",
    },
  },
  {
    file: "to-spec/SKILL.md",
    quote: "## User Stories",
    rule: {
      path: specTemplate,
      text: "as to-spec's template names it",
    },
  },
  {
    file: "to-spec/SKILL.md",
    quote: "## Implementation Decisions",
    rule: {
      path: specTemplate,
      text: "as to-spec's template names it",
    },
  },
  {
    file: "to-spec/SKILL.md",
    quote: "## Testing Decisions",
    rule: {
      path: specTemplate,
      text: "as to-spec's template names it",
    },
  },
  {
    file: "to-spec/SKILL.md",
    quote: "## Out of Scope",
    rule: {
      path: specTemplate,
      text: "as to-spec's template names it",
    },
  },
  {
    file: "to-spec/SKILL.md",
    quote: "## Further Notes",
    rule: {
      path: specTemplate,
      text: "as to-spec's template names it",
    },
  },
  {
    file: "to-spec/SKILL.md",
    quote: "Apply the `ready-for-agent` triage label",
    rule: {
      path: trackerPlatform,
      text: "A draft spec is what a skill means by `ready-for-agent`: apply no label.",
    },
  },
  {
    file: "to-spec/SKILL.md",
    quote: "then publish it to the project issue tracker",
    rule: {
      path: trackerPlatform,
      text: '(what a skill means by "publish to the issue tracker" for a spec)',
    },
  },
  {
    file: "to-tickets/SKILL.md",
    quote: "fetch it and read its full body and comments",
    rule: {
      path: trackerPlatform,
      text: '(what a skill means by "fetch the issue and read its body and comments")',
    },
  },
  {
    file: "to-tickets/SKILL.md",
    quote: "Do NOT close or modify any parent issue.",
    rule: {
      path: trackerPlatform,
      text: 'it is **not** what a skill means by "modify a parent issue"',
    },
  },
  {
    file: "implement/SKILL.md",
    quote:
      "If the user passes a ticket reference, fetch it from the issue tracker",
    rule: {
      path: trackerPlatform,
      text: '(a skill\'s "fetch the relevant ticket")',
    },
  },
  {
    file: "prototype/SKILL.md",
    quote: "Locate the prototype code close to where it will actually be used",
    rule: {
      path: "packages/cli/src/agent-docs.ts",
      text: "原型和调研放临时 worktree，不要写在这个 checkout 里；派子 agent 去做时，把临时 worktree、不提交这几条写进给它的任务",
    },
  },
  {
    file: "research/SKILL.md",
    quote: "Save it where the repo already keeps such notes",
    rule: {
      path: "packages/cli/src/agent-docs.ts",
      text: "原型和调研放临时 worktree，不要写在这个 checkout 里；派子 agent 去做时，把临时 worktree、不提交这几条写进给它的任务",
    },
  },
  {
    file: "prototype/SKILL.md",
    quote: "leave a context pointer to that branch on the implementation issue",
    rule: {
      path: "packages/cli/src/agent-docs.ts",
      text: "prototype 要在 issue 上留的指针，改成写进 spec 或票正文",
    },
  },
  {
    file: "wizard/SKILL.md",
    quote:
      "Commit it only when the user wants a repeatable setup path that should live in the repo",
    rule: {
      path: "packages/cli/src/agent-docs.ts",
      text: "wizard 写出的脚本按规划改的文件处理，不提交",
    },
  },
];
