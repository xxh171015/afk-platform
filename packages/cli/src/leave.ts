import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ApiClient } from "@afk/shared";
import { formatDisplayId, SETUP_BRANCH } from "@afk/shared";
import {
  applyOldLayout,
  type LayoutRemoval,
  OLD_COMMAND_RENAME,
  oldLayoutRemainder,
  planningRepoName,
  planOldLayout,
  removedStamp,
} from "./old-layout.ts";
import {
  git,
  hasOwnWork,
  removeSetupWorktree,
  setupsDir,
  setupWorktrees,
} from "./setup.ts";
import { readTrackerTarget } from "./tracker-doc.ts";

export interface LeaveReport {
  remove: string[];
  keep: { path: string; reason: string }[];
  restore: { path: string; command: string; section?: string }[];
  excludeLines: string[];
  worktreesRemoved: string[];
  worktreesKept: string[];
  unfinished: string[];
  unfinishedNote?: string;
  setupBranch?: string;
  gates?: string;
  runningUnattended?: string;
  removedTo?: string;
  project?: number;
  projects: number[];
  rejoin: string[];
  renamedCommands?: string;
}

function gitTop(cwd: string): string | undefined {
  const top = spawnSync("git", ["rev-parse", "--show-toplevel"], {
    cwd,
    encoding: "utf8",
  });
  return top.status === 0 ? top.stdout.trim() : undefined;
}

function defaultBranchOf(checkout: string): string {
  const head = git(checkout, ["rev-parse", "--abbrev-ref", "origin/HEAD"]);
  return head.ok && head.out.startsWith("origin/")
    ? head.out.slice("origin/".length)
    : "main";
}

function formatText(report: LeaveReport, notGit?: string): string {
  if (notGit) return notGit;
  const lines: string[] = [];
  if (report.renamedCommands) lines.push(report.renamedCommands);
  if (report.remove.length > 0) {
    lines.push("will remove:");
    lines.push(...report.remove.map((path) => `  ${path}`));
  }
  if (report.excludeLines.length > 0) {
    lines.push("will drop from .git/info/exclude:");
    lines.push(...report.excludeLines.map((line) => `  ${line}`));
  }
  if (report.keep.length > 0) {
    lines.push("leaving:");
    lines.push(...report.keep.map((item) => `  ${item.path} (${item.reason})`));
    if (report.keep.some((item) => item.path.includes("/skills/")))
      lines.push(
        "native copies that were overwritten without a backup cannot be restored; install them with: npx skills@latest add mattpocock/skills",
      );
  }
  if (report.restore.length > 0) {
    lines.push("tracked files were not changed; restore with:");
    for (const item of report.restore) {
      if (item.section)
        lines.push(`  ${item.path}:\n${item.section}\n  ${item.command}`);
      else lines.push(`  ${item.command}`);
    }
  }
  if (report.worktreesRemoved.length > 0)
    lines.push(
      `removed setup worktrees: ${report.worktreesRemoved.join(", ")}`,
    );
  if (report.worktreesKept.length > 0)
    lines.push(
      `setup worktrees with their own work left in place: ${report.worktreesKept.join(", ")}`,
    );
  if (report.unfinishedNote) lines.push(report.unfinishedNote);
  else if (report.unfinished.length > 0) {
    lines.push(
      `unfinished specs (leave does not stop them; do not delete ${SETUP_BRANCH}): ${report.unfinished.join(", ")}`,
    );
  }
  if (report.setupBranch) lines.push(report.setupBranch);
  if (report.gates) lines.push(report.gates);
  if (report.runningUnattended) lines.push(report.runningUnattended);
  if (report.removedTo) lines.push(`removed files are in ${report.removedTo}`);
  if (report.project !== undefined) {
    lines.push(`project ${report.project}`);
    lines.push(`to join again: ${report.rejoin.join(", ")}`);
  }
  if (lines.length === 0) lines.push("nothing to remove");
  return lines.join("\n");
}

async function unfinishedSpecs(
  api: ApiClient,
  projectId: number | undefined,
  projectName: string | undefined,
): Promise<{ ids: string[]; note?: string }> {
  if (projectId === undefined && !projectName) return { ids: [] };
  try {
    const ids: string[] = [];
    let cursor: string | undefined;
    for (;;) {
      const listed = await api.GET("/specs", {
        params: {
          query: {
            limit: 100,
            ...(cursor ? { cursor } : {}),
          },
        },
      });
      if (!listed.data)
        return {
          ids: [],
          note: `没结束的需求：查不到（平台连不上）。先不要删 origin 的 ${SETUP_BRANCH}`,
        };
      for (const spec of listed.data.specs) {
        if (spec.state === "merged" || spec.state === "cancelled") continue;
        if (projectName && spec.project !== projectName) continue;
        ids.push(spec.displayId ?? formatDisplayId("spec", spec.id));
      }
      if (!listed.data.nextCursor) break;
      cursor = listed.data.nextCursor;
    }
    return { ids };
  } catch {
    return {
      ids: [],
      note: `没结束的需求：查不到（平台连不上）。先不要删 origin 的 ${SETUP_BRANCH}`,
    };
  }
}

async function projectsForRepo(
  api: ApiClient,
  url: string | undefined,
): Promise<number[]> {
  if (!url) return [];
  try {
    const listed = await api.GET("/projects", {
      params: { query: { repoUrl: url } },
    });
    return listed.data?.projects.map((p) => p.id) ?? [];
  } catch {
    return [];
  }
}

function originReports(repo: string): {
  setupBranch?: string;
  gates?: string;
  runningUnattended?: string;
} {
  const branch = defaultBranchOf(repo);
  const out: {
    setupBranch?: string;
    gates?: string;
    runningUnattended?: string;
  } = {};
  if (
    git(repo, ["rev-parse", "--verify", "--quiet", `origin/${SETUP_BRANCH}`]).ok
  ) {
    out.setupBranch = `origin still has ${SETUP_BRANCH}; delete with: git push origin --delete ${SETUP_BRANCH}`;
  }
  if (
    git(repo, ["cat-file", "-e", `origin/${branch}:.sandcastle/gates.yaml`]).ok
  ) {
    out.gates = `origin/${branch} has .sandcastle/gates.yaml (leave does not remove it)`;
  }
  const agents = git(repo, ["show", `origin/${branch}:AGENTS.md`]);
  if (agents.ok && /running unattended|无人值守/i.test(agents.out)) {
    out.runningUnattended = `origin/${branch} AGENTS.md has Running unattended (leave does not remove it)`;
  }
  return out;
}

function cleanWorktrees(
  afkHome: string,
  planning: string,
  dryRun: boolean,
): { removed: string[]; kept: string[] } {
  const setups = setupsDir(afkHome, planning);
  const removed: string[] = [];
  const kept: string[] = [];
  for (const item of setupWorktrees(setups)) {
    const branch = defaultBranchOf(item.checkout);
    if (hasOwnWork(item.worktree, branch)) kept.push(item.worktree);
    else {
      if (!dryRun) removeSetupWorktree(item.checkout, item.worktree, setups);
      removed.push(item.worktree);
    }
  }
  return { removed, kept };
}

export async function runLeave(input: {
  io: { confirm?: (question: string) => Promise<boolean> };
  cwd: string;
  afkHome: string;
  yes: boolean;
  print: (value: unknown, text: string) => void;
  api: ApiClient;
}): Promise<void> {
  const repo = gitTop(input.cwd);
  if (!repo) {
    input.print(
      { error: "not a git checkout" },
      "this is not a git checkout; nothing was changed",
    );
    return;
  }

  const layout: LayoutRemoval = planOldLayout(repo);
  const planning = planningRepoName(repo);
  const origin = spawnSync("git", ["config", "--get", "remote.origin.url"], {
    cwd: repo,
    encoding: "utf8",
  });
  const originUrl = origin.status === 0 ? origin.stdout.trim() : undefined;
  const named = await readTrackerTarget(async (path) =>
    readFileSync(join(repo, path), "utf8"),
  );
  let project: number | undefined = named?.project;
  const registered = await projectsForRepo(input.api, originUrl);
  if (project === undefined && registered.length === 1) project = registered[0];
  const projects =
    registered.length > 0 ? registered : project !== undefined ? [project] : [];
  if (project === undefined && projects.length > 0) project = projects[0];

  let projectName: string | undefined;
  if (project !== undefined) {
    try {
      const loaded = await input.api.GET("/projects/{projectId}", {
        params: { path: { projectId: project } },
      });
      projectName = loaded.data?.name;
    } catch {
      projectName = undefined;
    }
  }
  const unfinished = await unfinishedSpecs(input.api, project, projectName);
  const originInfo = originReports(repo);
  const worktrees = cleanWorktrees(input.afkHome, planning, true);

  const rejoin =
    project === undefined
      ? []
      : projects.length > 1
        ? [`plat init --project ${project} --yes`]
        : ["plat sync", "plat setup"];

  const old = oldLayoutRemainder(repo);
  const inventory: LeaveReport = {
    remove: layout.remove,
    keep: layout.keep,
    restore: layout.restore,
    excludeLines: layout.excludeLines,
    worktreesRemoved: worktrees.removed,
    worktreesKept: worktrees.kept,
    unfinished: unfinished.ids,
    unfinishedNote: unfinished.note,
    ...originInfo,
    project,
    projects,
    rejoin,
    ...(old.removable.length > 0 || old.restore.length > 0
      ? { renamedCommands: OLD_COMMAND_RENAME }
      : {}),
  };

  const nothing =
    layout.remove.length === 0 &&
    layout.excludeLines.length === 0 &&
    worktrees.removed.length === 0;
  if (nothing) {
    input.print(inventory, formatText(inventory));
    return;
  }

  if (!input.yes) {
    if (!input.io.confirm) {
      input.print(inventory, formatText(inventory));
      return;
    }
    const ok = await input.io.confirm(
      "Remove the platform's files from this repo on this machine?",
    );
    if (!ok) {
      input.print({ cancelled: true }, "nothing done");
      return;
    }
  }

  const dest = join(input.afkHome, "removed", planning, removedStamp());
  mkdirSync(dest, { recursive: true });
  applyOldLayout(repo, layout, dest);
  cleanWorktrees(input.afkHome, planning, false);
  inventory.removedTo = dest;
  input.print(inventory, formatText(inventory));
}
