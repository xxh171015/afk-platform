import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { skillFile } from "@afk/shared/skills-lib";
import {
  AFK_DOMAIN_PATH,
  AFK_PLANNING_PATH,
  afkPlanningMarkdown,
  DOMAIN_PATH,
  planAgentDocs,
} from "./agent-docs.ts";
import {
  excludeLocally,
  isTracked,
  missingExcludes,
  platformExcludePaths,
} from "./git-exclude.ts";
import { OLD_TRACKER_DOC_PATH, TRACKER_DOC_PATH } from "./init.ts";
import { writeAttachedSkills } from "./skills-install.ts";
import {
  renderTrackerDoc,
  type TrackerDocProject,
  trackerDocTarget,
} from "./tracker-doc.ts";

// The files plat writes into the planning repo for the planning skills: the tracker doc and the agent docs
// (agent-docs.ts). `plat init` writes them when it sets a repo up, `plat sync` whenever the platform's change. What the
// repo does not track stays on this machine (ADR 0007). T5 also writes `.afk/` (platform-only tracker, planning
// conventions, domain seed) without stopping the old layout.

export type FileState = "new" | "updated" | "unchanged";

export interface PlanningFilesWritten {
  trackerDoc: FileState;
  docs: Record<string, FileState>; // the agent docs, by path
  localPaths: string[]; // in .git/info/exclude
  tracked: string[]; // changed files the repo tracks: the person commits them
}

export interface WritePlanningFilesOptions {
  // init/setup write the old-path full tracker even when it has no plat version line. sync only updates it when
  // that file already has one, so a committed GitHub tracker stays byte-identical.
  writeLegacyTracker?: boolean;
}

interface PlannedFile {
  path: string;
  before: string | null;
  after: string;
  tracked: boolean;
  skipWrite: boolean;
}

const stateOf = (before: string | null, after: string): FileState =>
  before === null ? "new" : before === after ? "unchanged" : "updated";

const read = (path: string): string | null => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
};

const isAfkPath = (path: string) => path === ".afk" || path.startsWith(".afk/");

function planWrites(
  dir: string,
  afkHome: string,
  project: TrackerDocProject,
  repoName: string,
  options?: WritePlanningFilesOptions,
): { files: PlannedFile[]; localPaths: string[] } {
  const agentDocs = planAgentDocs(dir, afkHome);
  const platformDoc = renderTrackerDoc(project, repoName, {
    platformOnly: true,
  });
  const fullDoc = renderTrackerDoc(project, repoName);
  const oldText = read(join(dir, OLD_TRACKER_DOC_PATH));
  const writeOld =
    options?.writeLegacyTracker === true ||
    (oldText !== null && trackerDocTarget(oldText) !== null);

  const files: PlannedFile[] = [
    {
      path: TRACKER_DOC_PATH,
      before: read(join(dir, TRACKER_DOC_PATH)),
      after: platformDoc,
      tracked: isTracked(dir, TRACKER_DOC_PATH),
      skipWrite: false,
    },
    {
      path: AFK_PLANNING_PATH,
      before: read(join(dir, AFK_PLANNING_PATH)),
      after: afkPlanningMarkdown(afkHome),
      tracked: isTracked(dir, AFK_PLANNING_PATH),
      skipWrite: false,
    },
  ];
  if (!existsSync(join(dir, DOMAIN_PATH))) {
    files.push({
      path: AFK_DOMAIN_PATH,
      before: read(join(dir, AFK_DOMAIN_PATH)),
      after: skillFile("setup-matt-pocock-skills/domain.md"),
      tracked: isTracked(dir, AFK_DOMAIN_PATH),
      skipWrite: false,
    });
  }
  for (const file of files) {
    if (file.tracked && isAfkPath(file.path)) file.skipWrite = true;
  }
  if (writeOld) {
    files.push({
      path: OLD_TRACKER_DOC_PATH,
      before: oldText,
      after: fullDoc,
      tracked: isTracked(dir, OLD_TRACKER_DOC_PATH),
      skipWrite: false,
    });
  }
  for (const agentDoc of agentDocs) {
    files.push({
      path: agentDoc.path,
      before: agentDoc.before,
      after: agentDoc.after,
      tracked: agentDoc.tracked,
      skipWrite: false,
    });
  }

  const oldTracked = isTracked(dir, OLD_TRACKER_DOC_PATH);
  const localPaths = [
    ...platformExcludePaths(dir),
    ...(writeOld && !oldTracked ? [OLD_TRACKER_DOC_PATH] : []),
    ...agentDocs.filter((d) => !d.tracked).map((d) => d.path),
  ];
  return { files, localPaths };
}

export function planningFilesWouldChange(
  dir: string,
  afkHome: string,
  project: TrackerDocProject,
  repoName: string,
  options?: WritePlanningFilesOptions,
): { change: boolean; localPaths: string[] } {
  const { files, localPaths } = planWrites(
    dir,
    afkHome,
    project,
    repoName,
    options,
  );
  const change =
    files.some(
      (file) =>
        !file.skipWrite && stateOf(file.before, file.after) !== "unchanged",
    ) || missingExcludes(dir, localPaths).length > 0;
  return { change, localPaths };
}

export function writePlanningFiles(
  dir: string,
  afkHome: string,
  project: TrackerDocProject,
  repoName: string,
  options?: WritePlanningFilesOptions,
): PlanningFilesWritten {
  const { files, localPaths } = planWrites(
    dir,
    afkHome,
    project,
    repoName,
    options,
  );
  const tracked: string[] = [];
  const write = (path: string, text: string, fileTracked: boolean) => {
    const target = join(dir, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, text);
    if (fileTracked) tracked.push(path);
  };

  const docs: Record<string, FileState> = {};
  let trackerDoc: FileState = "unchanged";
  for (const file of files) {
    const state = file.skipWrite
      ? "unchanged"
      : stateOf(file.before, file.after);
    if (file.path === TRACKER_DOC_PATH) trackerDoc = state;
    else docs[file.path] = state;
    if (state === "unchanged") continue;
    write(file.path, file.after, file.tracked && !isAfkPath(file.path));
  }
  const attachedBefore = existsSync(join(dir, ".afk/skills"));
  const attachedChanged = writeAttachedSkills(dir);
  docs[".afk/skills"] = attachedChanged
    ? attachedBefore
      ? "updated"
      : "new"
    : "unchanged";
  excludeLocally(dir, localPaths);
  return { trackerDoc, docs, localPaths, tracked };
}
