import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { hostname } from "node:os";
import { isAbsolute, join } from "node:path";
import {
  type DoctorItem,
  type DoctorReport,
  hostKindOfUrl,
  SETUP_BRANCH,
} from "@afk/shared";
import { PLATFORM_VERSION } from "@afk/shared/platform-version";
import { oldLayoutRemainder } from "./old-layout.ts";
import {
  skillsWarnings,
  trackerDocWarnings,
  versionWarnings,
} from "./planning-checks.ts";
import { SKILLS_FIX } from "./skills-install.ts";
import { readTrackerTarget, type TrackerDocProject } from "./tracker-doc.ts";

const GATES_PATH = ".sandcastle/gates.yaml";
const AGENTS_MD = "AGENTS.md";
const SETUP = "/afk-setup";
const NODE_MAJOR_MIN = 20;

export interface DoctorInput {
  cwd: string;
  readFile: (path: string) => Promise<string>;
  loadVersion: () => Promise<{ platformVersion: string } | undefined>;
  loadProject: (id: number) => Promise<TrackerDocProject>;
  projectId?: number;
  now?: Date;
  machine?: string;
}

function git(cwd: string, args: string[]): { ok: boolean; out: string } {
  const result = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    timeout: 15_000,
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: "0",
      GIT_SSH_COMMAND: "ssh -o BatchMode=yes -o ConnectTimeout=5",
    },
  });
  return { ok: result.status === 0, out: (result.stdout ?? "").trim() };
}

function stripWarning(line: string): string {
  return line.replace(/^warning: /, "");
}

function item(
  id: string,
  title: string,
  warnings: string[],
  command: string | undefined,
): DoctorItem {
  if (warnings.length === 0) return { id, title, status: "ok" };
  return {
    id,
    title,
    status: "fail",
    detail: warnings.map(stripWarning).join("; "),
    command,
  };
}

function fileOnDefaultOrSetup(cwd: string, path: string): boolean {
  const refs: string[] = [];
  const head = git(cwd, ["rev-parse", "--abbrev-ref", "origin/HEAD"]);
  if (head.ok && head.out) refs.push(head.out);
  if (
    git(cwd, ["rev-parse", "--verify", "--quiet", `origin/${SETUP_BRANCH}`]).ok
  )
    refs.push(`origin/${SETUP_BRANCH}`);
  if (refs.length === 0) return existsSync(join(cwd, path));
  return refs.some((ref) => git(cwd, ["cat-file", "-e", `${ref}:${path}`]).ok);
}

async function trackerDocProjectIdOf(
  input: DoctorInput,
  read: (path: string) => Promise<string>,
): Promise<number | undefined> {
  if (input.projectId !== undefined) return input.projectId;
  return (await readTrackerTarget(read))?.project;
}

export async function collectDoctorReport(
  input: DoctorInput,
): Promise<DoctorReport & { projectId: number | undefined }> {
  const cwd = input.cwd;
  const read = (path: string) =>
    input.readFile(isAbsolute(path) ? path : join(cwd, path));
  const projectId = await trackerDocProjectIdOf(input, read);
  const items: DoctorItem[] = [];

  const nodeMajor = Number(process.version.slice(1).split(".")[0]);
  items.push(
    nodeMajor >= NODE_MAJOR_MIN
      ? { id: "node", title: "Node", status: "ok" }
      : {
          id: "node",
          title: "Node",
          status: "fail",
          detail: `this Node is ${process.version}; the platform wants ${NODE_MAJOR_MIN}+`,
          command: "brew install node",
        },
  );

  const gitVersion = spawnSync("git", ["--version"], { encoding: "utf8" });
  items.push(
    gitVersion.status === 0
      ? { id: "git", title: "git", status: "ok" }
      : {
          id: "git",
          title: "git",
          status: "fail",
          detail: "git is not on PATH",
          command: "xcode-select --install",
        },
  );

  const version = await input.loadVersion();
  items.push(
    version
      ? { id: "platform", title: "platform", status: "ok" }
      : {
          id: "platform",
          title: "platform",
          status: "fail",
          detail: "the platform did not answer GET /version",
          command: "plat connect <address>",
        },
  );

  if (version) {
    items.push(
      item(
        "plat",
        "plat",
        await versionWarnings(async () => version),
        "plat update",
      ),
    );
  } else {
    items.push({
      id: "plat",
      title: "plat",
      status: "fail",
      detail: `this plat is from platform ${PLATFORM_VERSION}; the platform did not answer`,
      command: "plat update",
    });
  }

  items.push(
    item("skills", "skills", await skillsWarnings(read, "."), SKILLS_FIX),
  );

  const tracker =
    projectId === undefined
      ? await trackerDocWarnings(read, input.loadProject, undefined)
      : await trackerDocWarnings(read, input.loadProject, projectId);
  items.push(item("tracker-doc", "Tracker doc", tracker, SETUP));

  const remainder = oldLayoutRemainder(cwd);
  const oldPaths = [
    ...remainder.removable,
    ...remainder.restore.map((r) => r.path),
  ];
  if (oldPaths.length === 0) {
    items.push({ id: "old-layout", title: "old layout", status: "ok" });
  } else if (remainder.removable.length > 0) {
    items.push({
      id: "old-layout",
      title: "old layout",
      status: "warn",
      detail: `still present: ${oldPaths.join(", ")}`,
      command: "plat leave, then plat sync, then plat setup",
    });
  } else {
    items.push({
      id: "old-layout",
      title: "old layout",
      status: "warn",
      detail: remainder.restore
        .map((r) => `${r.path}: ${r.command}`)
        .join("; "),
    });
  }

  const inGit = git(cwd, ["rev-parse", "--show-toplevel"]).ok;
  if (inGit) {
    items.push(
      fileOnDefaultOrSetup(cwd, AGENTS_MD)
        ? { id: "agents-md", title: "AGENTS.md", status: "ok" }
        : {
            id: "agents-md",
            title: "AGENTS.md",
            status: "fail",
            detail: `${AGENTS_MD} is not on the default branch or origin/${SETUP_BRANCH}`,
            command: SETUP,
          },
    );
    items.push(
      fileOnDefaultOrSetup(cwd, GATES_PATH)
        ? { id: "gates", title: "gates.yaml", status: "ok" }
        : {
            id: "gates",
            title: "gates.yaml",
            status: "fail",
            detail: `${GATES_PATH} is not on the default branch or origin/${SETUP_BRANCH}`,
            command: SETUP,
          },
    );
    const origin = git(cwd, ["config", "--get", "remote.origin.url"]).out;
    if (origin && hostKindOfUrl(origin) === "github") {
      const gh = spawnSync("gh", ["auth", "status"], {
        encoding: "utf8",
        timeout: 10_000,
      });
      items.push(
        gh.status === 0
          ? { id: "gh", title: "gh", status: "ok" }
          : {
              id: "gh",
              title: "gh",
              status: "fail",
              detail: "gh is missing or not logged in (this origin is GitHub)",
              command: "gh auth login",
            },
      );
    }
  } else {
    items.push({
      id: "agents-md",
      title: "AGENTS.md",
      status: "fail",
      detail: "this directory is not a git checkout",
      command: SETUP,
    });
    items.push({
      id: "gates",
      title: "gates.yaml",
      status: "fail",
      detail: "this directory is not a git checkout",
      command: SETUP,
    });
  }

  return {
    machine: input.machine ?? hostname(),
    projectId,
    checkedAt: (input.now ?? new Date()).toISOString(),
    items,
  };
}

export function formatDoctorText(
  report: DoctorReport & { projectId?: number },
): string {
  const lines = [`${report.machine}  ${report.checkedAt}`];
  for (const entry of report.items) {
    const detail = entry.detail ? `  ${entry.detail}` : "";
    lines.push(`${entry.title.padEnd(14)} ${entry.status}${detail}`);
    if (entry.command) lines.push(`${"".padEnd(14)} ${entry.command}`);
  }
  return lines.join("\n");
}
