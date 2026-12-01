import { describe, expect, it } from "vitest";
import {
  acceptancePackText,
  blockedText,
  specText,
  ticketText,
} from "./format.ts";

const view = (runs: Parameters<typeof ticketText>[0]["runs"]) => ({
  ticket: {
    displayId: "T-3",
    specDisplayId: "S-1",
    title: "Export button",
    state: "running",
    blockedReason: null,
    repo: "frontend",
    refs: [],
    environment: [],
    appended: false,
    brief: null,
    body: "## Acceptance criteria\n\n- [ ] a\n",
    allowedProtectedPaths: [],
    fixCounts: {},
    contentVersion: 1,
  },
  versions: [],
  upstream: [],
  downstream: [],
  runs,
  findings: [],
});

describe("finding resolutions", () => {
  it("prints Chinese phrases in ticket findings, not the stored English codes", () => {
    const text = ticketText({
      ...view([]),
      findings: [
        { kind: "must-fix", body: "null check", resolution: "unhandled" },
        { kind: "must-fix", body: "fixed already", resolution: "fixed" },
        {
          kind: "suggestion",
          body: "rename x",
          resolution: "acceptance-pack",
        },
        {
          kind: "suggestion",
          body: "extract helper",
          resolution: "refactored",
        },
        {
          kind: "must-fix",
          body: "let this Recheck stand",
          resolution: "approved",
        },
      ],
    });
    expect(text).toContain("[未处理] must-fix: null check");
    expect(text).toContain("[已交给 fix 处理] must-fix: fixed already");
    expect(text).toContain("[进验收包，留给你看] suggestion: rename x");
    expect(text).toContain("[已由 Tidy 整理] suggestion: extract helper");
    expect(text).toContain("[人已批准] must-fix: let this Recheck stand");
    expect(text).not.toContain("[unhandled]");
    expect(text).not.toContain("[fixed]");
    expect(text).not.toContain("[acceptance-pack]");
    expect(text).not.toContain("[refactored]");
    expect(text).not.toContain("[approved]");
  });

  it("prints Chinese phrases in acceptance-pack findings, not the stored English codes", () => {
    const text = acceptancePackText({
      mergeOrder: { ordered: ["backend"], after: {}, unordered: [] },
      orderBroken: [],
      repos: [
        {
          repo: "backend",
          pullRequest: null,
          gate: null,
          tickets: [],
          findings: [
            {
              ticket: "T-1",
              run: "R-2",
              stage: "review",
              kind: "must-fix",
              body: "null check",
              resolution: "unhandled",
            },
            {
              ticket: "T-1",
              run: "R-3",
              stage: "review",
              kind: "must-fix",
              body: "fixed already",
              resolution: "fixed",
            },
            {
              ticket: "T-1",
              run: "R-3",
              stage: "review",
              kind: "suggestion",
              body: "rename x",
              resolution: "acceptance-pack",
              axis: "standards",
            },
            {
              ticket: null,
              run: "R-9",
              stage: "final-review",
              kind: "suggestion",
              body: "extract helper",
              resolution: "refactored",
            },
            {
              ticket: "T-1",
              run: "R-8",
              stage: "recheck",
              kind: "must-fix",
              body: "let this Recheck stand",
              resolution: "approved",
            },
          ],
          scopeCreep: [],
          decisions: [],
          protectedPathApprovals: [],
        },
      ],
      cancelledTickets: [],
    } as never);
    expect(text).toContain("[未处理] T-1 review must-fix: null check");
    expect(text).toContain(
      "[已交给 fix 处理] T-1 review must-fix: fixed already",
    );
    expect(text).toContain(
      "[进验收包，留给你看] T-1 review (standards) suggestion: rename x",
    );
    expect(text).toContain(
      "[已由 Tidy 整理] spec final-review suggestion: extract helper",
    );
    expect(text).toContain(
      "[人已批准] T-1 recheck must-fix: let this Recheck stand",
    );
    expect(text).not.toContain("[unhandled]");
    expect(text).not.toContain("[fixed]");
    expect(text).not.toContain("[acceptance-pack]");
    expect(text).not.toContain("[refactored]");
    expect(text).not.toContain("[approved]");
  });
});

describe("ticketText current stage", () => {
  it("prints 门禁 + 审查 from the ticket view's currentStage", () => {
    const text = ticketText({
      ...view([]),
      ticket: { ...view([]).ticket, currentStage: "门禁 + 审查" },
    });
    expect(text).toContain("T-3  running  门禁 + 审查  Export button");
  });
});

describe("ticketText runs", () => {
  it("ends a run line with the skills, contract and ref SHAs it used, and with nothing else when it used none", () => {
    const text = ticketText(
      view([
        {
          displayId: "R-1",
          stage: "implement",
          attempt: 1,
          result: "done",
          durationMs: 5000,
          skillsSha: "5beb35b0123456789abcdef0123456789abcdef0",
          contractShas: { backend: "0123456789abcdef" },
          refShas: { backend: "fedcba9876543210", payments: "aaaaaaaabbbb" },
        },
        {
          displayId: "R-2",
          stage: "gate",
          attempt: 1,
          result: "passed",
          durationMs: 1000,
          skillsSha: null,
          contractShas: null,
          refShas: null,
        },
      ]),
    );
    expect(text).toContain(
      "  R-1  implement #1  done  5s  skills 5beb35b0  contracts backend@01234567  refs backend@fedcba98, payments@aaaaaaaa\n",
    );
    expect(text).toMatch(/ {2}R-2 {2}gate #1 {2}passed {2}1s$/m);
  });

  it("shows the part after + on a skills SHA that records a sandbox adaptation", () => {
    const text = ticketText(
      view([
        {
          displayId: "R-1",
          stage: "implement",
          attempt: 1,
          result: "done",
          durationMs: 5000,
          skillsSha: "5beb35b0123456789abcdef0123456789abcdef0+1a2b3c4d",
          contractShas: null,
          refShas: null,
        },
      ]),
    );
    expect(text).toContain(
      "  R-1  implement #1  done  5s  skills 5beb35b0+1a2b3c4d",
    );
  });
});

describe("an integration ticket", () => {
  const attempts = [
    {
      e2e: {
        displayId: "R-5",
        result: "failed",
        testsTotal: 3,
        testsFailed: 1,
        envUpMs: 4200,
        refShas: { backend: "0123456789abcdef" },
      },
      diagnosis: {
        failingRepo: "backend",
        evidence: "GET /orders/1/export answers 404\nmore",
        failingTests: ["downloads the export"],
      },
      fixTicket: { displayId: "T-7", state: "done", repo: "backend" },
    },
    {
      e2e: {
        displayId: "R-9",
        result: "passed",
        testsTotal: 3,
        testsFailed: 0,
        envUpMs: null,
        refShas: null,
      },
      diagnosis: null,
      fixTicket: null,
    },
  ];

  it("shows its rounds, and in the brief every e2e with its diagnosis and fix ticket", () => {
    const brief = {
      run: { displayId: "R-9" },
      stage: "e2e",
      result: "failed",
      output: { reasons: ["1 of 3 e2e tests failed"] },
      attempts,
    };
    const text = ticketText({
      ...view([]),
      ticket: { ...view([]).ticket, brief },
      integration: { rounds: 1 },
    });
    expect(text).toContain("integration: 1 of 2 fix rounds used");
    expect(text).toContain(
      "e2e 1: failed in R-5, 1 of 3 tests failed, environment up in 4.2 s, built from backend@01234567",
    );
    expect(text).toContain(
      "diagnosis: backend: GET /orders/1/export answers 404",
    );
    expect(text).toContain("failing: downloads the export");
    expect(text).toContain("fix ticket: T-7 (done, backend)");
    expect(text).toContain("e2e 2: passed in R-9, 0 of 3 tests failed");
  });
});

const emptyQueue = {
  tickets: [],
  finalizations: [],
  pullRequests: [],
  cleanups: [],
  readyFailures: [],
  planning: [],
  specs: [],
};

const stuckTicket = (over: Record<string, unknown> = {}) => ({
  id: 1,
  displayId: "T-12",
  specDisplayId: "S-19",
  title: "Export",
  state: "blocked",
  blockedReason: "gate-failed",
  repo: "backend",
  refs: [] as string[],
  environment: [] as string[],
  appended: false,
  brief: {
    run: { displayId: "R-7" },
    stage: "gate",
    result: "failed",
    output: { failureLog: "still boom" },
  },
  structuredBrief: {
    reason: "gate-failed",
    step: "gate",
    summary: "门禁失败",
    evidence: { lastLogLines: "still boom" },
    recommendedAction: "看失败的测试，修好后带说明重试，保留已有提交",
    commands: [
      {
        label: "带说明继续",
        command: 'plat ticket retry T-12 --mode continue --note "…"',
      },
    ],
  },
  ...over,
});

describe("plat blocked of a pull request that could not be turned draft", () => {
  it("says it is still ready and to turn it draft, not that it is still a draft", () => {
    const text = blockedText({
      ...emptyQueue,
      readyFailures: [
        {
          specDisplayId: "S-1",
          repo: "backend",
          number: 1,
          error: "GitHub answered 403",
          jobType: "pr-draft",
        },
      ],
    } as never);
    expect(text).toContain(
      "S-1  backend #1 could not be turned draft: GitHub answered 403",
    );
    expect(text).toContain("it is still ready; turn it draft on the code host");
    expect(text).not.toContain("could not be turned ready");
    expect(text).not.toContain("it is still a draft");
  });
});

describe("plat blocked of a stuck ticket", () => {
  it("prints the ticket view's currentStage next to the state", () => {
    const text = blockedText({
      ...emptyQueue,
      tickets: [stuckTicket({ currentStage: "门禁已通过，等审查" })],
    } as never);
    expect(text).toContain(
      "T-12  S-19  blocked (gate-failed)  门禁已通过，等审查  Export",
    );
  });

  it("prints the structured brief's summary, recommended action and commands, not only the raw stage result", () => {
    const text = blockedText({
      ...emptyQueue,
      tickets: [stuckTicket()],
    } as never);
    expect(text).toContain("门禁失败");
    expect(text).toContain("看失败的测试，修好后带说明重试，保留已有提交");
    expect(text).toContain("plat ticket retry T-12 --mode continue");
    expect(text).toContain('plat ticket retry T-12 --mode continue --note "…"');
  });

  it("prints the same-reason repeat line and takeover instead of retry", () => {
    const text = blockedText({
      ...emptyQueue,
      tickets: [
        stuckTicket({
          structuredBrief: {
            reason: "gate-failed",
            step: "gate",
            summary: "门禁失败",
            evidence: { lastLogLines: "still boom" },
            recommendedAction: "接手自己改，或改票后再试",
            sameReasonRepeatMinutes: 15,
            commands: [
              { label: "接手", command: "plat ticket takeover T-12" },
              { label: "改票", command: "plat ticket edit T-12 --file …" },
            ],
          },
        }),
      ],
    } as never);
    expect(text).toContain("上次重试后同一原因再次发生（间隔 15 分钟）");
    expect(text).toContain("plat ticket takeover T-12");
    expect(text).not.toContain("plat ticket retry T-12");
  });

  it("prints approve-protected and the following retry for protected-path-changed", () => {
    const text = blockedText({
      ...emptyQueue,
      tickets: [
        stuckTicket({
          blockedReason: "protected-path-changed",
          structuredBrief: {
            reason: "protected-path-changed",
            step: "gate",
            summary: "改了受保护路径",
            evidence: { lastLogLines: ".github/ci.yml" },
            recommendedAction: "确认这些路径可以改，或改允许名单后重试",
            commands: [
              {
                label: "批准保护路径",
                command: "plat ticket approve-protected T-12",
              },
              {
                label: "再重试",
                command: "plat ticket retry T-12 --mode continue",
              },
            ],
          },
        }),
      ],
    } as never);
    expect(text).toContain("plat ticket approve-protected T-12");
    expect(text).toContain("plat ticket retry T-12 --mode continue");
  });

  it("prints approve-recheck for recheck-failed", () => {
    const text = blockedText({
      ...emptyQueue,
      tickets: [
        stuckTicket({
          blockedReason: "recheck-failed",
          structuredBrief: {
            reason: "recheck-failed",
            step: "recheck",
            summary: "Recheck 不是 pass",
            evidence: {},
            recommendedAction: "确认这次改动可以留下，批准后从合并接着跑",
            commands: [
              {
                label: "批准这次改动",
                command: "plat ticket approve-recheck T-12",
              },
            ],
          },
        }),
      ],
    } as never);
    expect(text).toContain("plat ticket approve-recheck T-12");
  });

  it("prints approve-removed-tests for tests-removed", () => {
    const text = blockedText({
      ...emptyQueue,
      tickets: [
        stuckTicket({
          blockedReason: "tests-removed",
          structuredBrief: {
            reason: "tests-removed",
            step: "gate",
            summary: "删了测试",
            evidence: { lastLogLines: "removed tests: suite gone" },
            recommendedAction: "确认这些测试可以去掉，批准后从门禁接着跑",
            commands: [
              {
                label: "批准删掉的测试",
                command: "plat ticket approve-removed-tests T-12",
              },
            ],
          },
        }),
      ],
    } as never);
    expect(text).toContain("plat ticket approve-removed-tests T-12");
  });

  it("prints continue-baseline for a spec paused by baseline-gate-failed", () => {
    const text = blockedText({
      ...emptyQueue,
      specs: [
        {
          displayId: "S-1",
          title: "Order export",
          reason: "baseline-gate-failed",
          baselineFailures: [
            {
              repo: "backend",
              reasons: ["test failed (exit 1)"],
              failingTests: ["orders exports"],
              run: { id: 7, displayId: "R-7" },
            },
          ],
        },
      ],
    } as never);
    expect(text).toContain("基线门禁失败");
    expect(text).toContain("backend: test failed (exit 1)");
    expect(text).toContain("failing tests: orders exports");
    expect(text).toContain("plat run logs R-7");
    expect(text).toContain("plat spec recheck-baseline S-1");
    expect(text).toContain("plat spec continue-baseline S-1");
  });

  it("prints recheck-baseline before continue-baseline for baseline-gate-failed", () => {
    const text = blockedText({
      ...emptyQueue,
      specs: [
        {
          displayId: "S-1",
          title: "Order export",
          reason: "baseline-gate-failed",
          baselineFailures: [],
        },
      ],
    } as never);
    const recut = text.indexOf("plat spec recheck-baseline S-1");
    const anyway = text.indexOf("plat spec continue-baseline S-1");
    expect(recut).toBeGreaterThan(-1);
    expect(anyway).toBeGreaterThan(recut);
  });

  it("prints the append import command for contract-change-needed", () => {
    const text = blockedText({
      ...emptyQueue,
      tickets: [
        stuckTicket({
          blockedReason: "contract-change-needed",
          structuredBrief: {
            reason: "contract-change-needed",
            step: "implement",
            summary: "需要改契约",
            evidence: { lastLogLines: "needs a new field on Order" },
            recommendedAction: "先改提供方契约票，再继续",
            commands: [
              {
                label: "追加契约票",
                command:
                  "plat tickets import S-19 ~/.afk/planning/S-19/append/ --append",
              },
            ],
            ticketDraft: `---
title: 改契约以继续 T-12
repo: backend
type: contract
blocks: [T-12]
---

## What to build

needs a new field on Order
`,
          },
        }),
      ],
    } as never);
    expect(text).toContain(
      "plat tickets import S-19 ~/.afk/planning/S-19/append/ --append",
    );
    expect(text).toContain("title: 改契约以继续 T-12");
    expect(text).toContain("type: contract");
    expect(text).toContain("blocks: [T-12]");
    expect(text).toContain("needs a new field on Order");
  });

  it("prints a wrap-up step's structured brief the same way", () => {
    const text = blockedText({
      ...emptyQueue,
      finalizations: [
        {
          specDisplayId: "S-19",
          repo: "backend",
          step: "final-review",
          state: "blocked",
          blockedReason: "job-failed",
          brief: null,
          structuredBrief: {
            reason: "job-failed",
            step: "",
            summary: "作业失败",
            evidence: {},
            recommendedAction: "看作业失败原因，环境好了再重试",
            commands: [
              { label: "再跑收尾", command: "plat spec retry-final S-19" },
            ],
          },
        },
      ],
    } as never);
    expect(text).toContain("作业失败");
    expect(text).toContain("看作业失败原因，环境好了再重试");
    expect(text).toContain("plat spec retry-final S-19");
  });
});

describe("the e2e before the pull requests", () => {
  it("is a blocked step with the two ways forward", () => {
    const text = blockedText({
      tickets: [],
      finalizations: [
        {
          specDisplayId: "S-1",
          repo: "(integration)",
          step: "final-e2e",
          state: "blocked",
          blockedReason: "final-e2e-failed",
          brief: null,
        },
      ],
      pullRequests: [],
      cleanups: [],
      readyFailures: [],
      planning: [],
      specs: [],
    } as never);
    expect(text).toContain("S-1  e2e before the pull requests");
    expect(text).toContain("plat spec retry-final S-1");
    expect(text).toContain("plat spec waive-final S-1");
  });

  it("is the first thing in an acceptance pack whose pull requests were opened after it failed", () => {
    const pack = {
      mergeOrder: { ordered: [], after: {}, unordered: [] },
      orderBroken: [],
      repos: [],
      cancelledTickets: [],
      integration: {
        failedBeforePullRequest: {
          tickets: [
            {
              displayId: "T-2",
              title: "Export e2e",
              e2e: { displayId: "R-9", result: "failed" },
              diagnosis: {
                failingRepo: "backend",
                evidence: "GET /orders/export answers 404",
                failingTests: ["exports"],
              },
            },
          ],
        },
        tickets: [
          {
            displayId: "T-2",
            title: "Export e2e",
            repo: "frontend",
            appended: false,
            result: "failed",
            runDisplayId: "R-9",
            testsTotal: 3,
            testsFailed: 1,
            envUpMs: 4000,
            refShas: { backend: "0123456789abcdef" },
            headSha: "fedcba9876543210",
            criteria: [
              {
                text: "it downloads",
                tests: ["exports"],
                status: "unverified",
                reason: "failed: exports",
              },
            ],
          },
        ],
      },
    };
    const lines = acceptancePackText(pack as never).split("\n");
    expect(lines[0]).toBe("acceptance pack:");
    expect(lines[1]).toContain("the e2e before the pull requests failed");
    expect(lines.join("\n")).toContain(
      "diagnosis: backend: GET /orders/export answers 404",
    );
    expect(lines.join("\n")).toContain(
      "T-2  Export e2e  [frontend]  e2e failed in R-9, 1 of 3 tests failed, environment up in 4.0 s",
    );
    expect(lines.join("\n")).toContain(
      "environment: backend@01234567, frontend@fedcba98",
    );
    expect(lines.join("\n")).toContain("[unverified] it downloads");
  });

  it("names files left behind at confirm in the planning-docs line", () => {
    const text = acceptancePackText({
      mergeOrder: { ordered: [], after: {}, unordered: [] },
      orderBroken: [],
      repos: [],
      cancelledTickets: [],
      planningDocs: {
        repo: "backend",
        state: "waived",
        leftOut: ["docs/design.md", "GLOSSARY.md"],
      },
    } as never);
    expect(text).toContain("规划改动未带上：docs/design.md、GLOSSARY.md");
    expect(text).not.toContain("did not apply");
  });

  it("puts 合并前要你定的 first in the pack", () => {
    const text = acceptancePackText({
      mergeOrder: { ordered: [], after: {}, unordered: [] },
      orderBroken: [],
      repos: [],
      cancelledTickets: [],
      needsDecision: [
        {
          kind: "needs-human",
          id: "R-1#0",
          source: "T-1 implement",
          text: "reload skips the filter",
        },
        {
          kind: "deferred",
          id: "R-1#1",
          source: "T-1 implement",
          text: "openapi extra field",
          ref: "new",
        },
      ],
    } as never);
    const lines = text.split("\n");
    expect(lines[0]).toBe("acceptance pack:");
    expect(lines[1]).toBe("  合并前要你定的:");
    expect(text).toContain(
      "[needs-human] R-1#0 T-1 implement: reload skips the filter",
    );
    expect(text).toContain(
      "[deferred] R-1#1 T-1 implement: openapi extra field (new)",
    );
  });

  it("lists unstable tests that passed on rerun, apart from findings", () => {
    const text = acceptancePackText({
      mergeOrder: { ordered: ["backend"], after: {}, unordered: [] },
      orderBroken: [],
      repos: [
        {
          repo: "backend",
          pullRequest: null,
          gate: {
            commitSha: "abcdef12",
            testsTotal: 3,
            testsSkipped: 0,
            durationMs: 1000,
            steps: [],
          },
          flakyTests: [{ name: "flakes then passes", classname: "orders" }],
          tickets: [],
          findings: [],
          scopeCreep: [],
          decisions: [
            {
              source: "T-1 implement",
              run: "R-2",
              kind: "conflict",
              text: "ticket vs User Story 6; picked the story",
            },
            {
              source: "T-1 implement",
              run: "R-2",
              kind: "choice",
              text: "named it export",
            },
          ],
          protectedPathApprovals: [],
          standardsSources: [],
        },
      ],
      cancelledTickets: [],
    } as never);
    expect(text).toContain("unstable tests (passed on rerun):");
    expect(text).toContain("orders flakes then passes");
    expect(text).not.toMatch(/findings:[\s\S]*flakes then passes/);
    expect(text).toContain("decisions:");
    expect(text).toContain(
      "[conflict] T-1 implement R-2: ticket vs User Story 6; picked the story",
    );
    expect(text).toContain("choice: 1, workaround: 0");
    expect(text).not.toContain("named it export");
    expect(text).not.toContain("uncertainties:");
    expect(text).not.toContain("审查拿不准的");
  });

  it("lists review uncertainties as 审查拿不准的 with the axis, and omits the group when there are none", () => {
    const text = acceptancePackText({
      mergeOrder: { ordered: ["backend"], after: {}, unordered: [] },
      orderBroken: [],
      repos: [
        {
          repo: "backend",
          pullRequest: null,
          gate: null,
          tickets: [],
          findings: [],
          scopeCreep: [],
          reviewUncertainties: [
            {
              ticket: "T-1",
              run: "R-2",
              stage: "review",
              body: "the ticket does not say the date format",
              axis: "spec",
            },
          ],
          decisions: [],
          protectedPathApprovals: [],
          standardsSources: [],
        },
      ],
      cancelledTickets: [],
    } as never);
    expect(text).toContain("审查拿不准的:");
    expect(text).toContain(
      "Spec 轴 T-1 review R-2: the ticket does not say the date format",
    );
  });

  it("folds resolved review uncertainties as 已解决的疑点 and leaves open ones in 审查拿不准的", () => {
    const text = acceptancePackText({
      mergeOrder: { ordered: ["backend"], after: {}, unordered: [] },
      orderBroken: [],
      repos: [
        {
          repo: "backend",
          pullRequest: null,
          gate: null,
          tickets: [],
          findings: [],
          scopeCreep: [],
          reviewUncertainties: [
            {
              ticket: "T-1",
              run: "R-2",
              stage: "review",
              body: "still open",
              axis: "spec",
            },
          ],
          resolvedUncertainties: [
            {
              ticket: "T-1",
              run: "R-3",
              stage: "review",
              body: "already fixed later",
              axis: "spec",
            },
          ],
          decisions: [],
          protectedPathApprovals: [],
          standardsSources: [],
        },
      ],
      cancelledTickets: [],
    } as never);
    expect(text).toContain("审查拿不准的:");
    expect(text).toContain("Spec 轴 T-1 review R-2: still open");
    expect(text).toContain("已解决的疑点（1 条）:");
    expect(text).toContain("Spec 轴 T-1 review R-3: already fixed later");
    const open = text.slice(
      text.indexOf("审查拿不准的:"),
      text.indexOf("已解决的疑点"),
    );
    expect(open).not.toContain("already fixed later");
  });
});

const specShow = (
  autoMerge: {
    policy: string;
    willMerge: boolean;
    mergeAt: string | null;
    reason: string | null;
    event: { type: string; reason: string | null } | null;
  },
  state = "awaiting-review",
) =>
  specText({
    spec: {
      displayId: "S-1",
      title: "Export",
      state,
      pauseReason: null,
      warnings: [],
    },
    tickets: [],
    finalizations: [],
    edges: [],
    autoMerge,
  } as never);

describe("plat spec show review comments", () => {
  it("prints live comment counts and the latest change request", () => {
    expect(
      specText({
        spec: {
          displayId: "S-1",
          title: "Export",
          state: "awaiting-review",
          pauseReason: null,
          warnings: [],
        },
        tickets: [],
        finalizations: [],
        edges: [],
        reviewComments: { submitted: 1, addressed: 1, declined: 1 },
        latestChangeRequest: { number: 2, state: "done" },
      } as never),
    ).toContain(
      "人审意见 3 条（待处理 1 / 已处理 1 / 没处理 1），最近一次修改要求 #2 已完成",
    );
  });
});

describe("plat spec show reworking", () => {
  it("prints 返工中 instead of the English state code", () => {
    expect(
      specText({
        spec: {
          displayId: "S-1",
          title: "Export",
          state: "reworking",
          pauseReason: null,
          warnings: [],
        },
        tickets: [],
        finalizations: [],
        edges: [],
      } as never),
    ).toContain("S-1  返工中  Export");
  });
});

describe("plat spec show auto-merge", () => {
  it("prints the same auto-merge line as the delivery page", async () => {
    expect(
      specShow({
        policy: "auto-improvement",
        willMerge: true,
        mergeAt: "2026-01-01T00:30:00.000Z",
        reason: null,
        event: null,
      }),
    ).toContain("将于 08:30 自动合并，在 PR 上写评论即可阻止");
    expect(
      specShow({
        policy: "auto-improvement",
        willMerge: false,
        mergeAt: null,
        reason: "PR 上有人写过评论",
        event: null,
      }),
    ).toContain("不会自动合并：PR 上有人写过评论");
    expect(
      specShow(
        {
          policy: "auto-improvement",
          willMerge: false,
          mergeAt: null,
          reason: "已经有过 auto-merge 作业",
          event: { type: "auto-merged", reason: null },
        },
        "merged",
      ),
    ).toContain("平台已自动合并");
    expect(
      specShow({
        policy: "auto-improvement",
        willMerge: false,
        mergeAt: null,
        reason: "已经有过 auto-merge 作业",
        event: { type: "auto-merge-failed", reason: "GitHub answered 403" },
      }),
    ).toContain("自动合并失败：GitHub answered 403");
    expect(
      specShow({
        policy: "manual",
        willMerge: false,
        mergeAt: null,
        reason: "项目合并策略不是 auto-improvement",
        event: null,
      }),
    ).not.toContain("自动合并");
  });
});
