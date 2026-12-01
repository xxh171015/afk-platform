import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { SKILLS_PACKAGE } from "@afk/shared";
import { ATTACHED_SKILLS, skillFiles } from "@afk/shared/skills-lib";
import { excludeLocally, platformExcludePaths } from "./git-exclude.ts";
import {
  isHistoricalSkill,
  isOldSkillName,
  OLD_SKILL_NAMES,
  removedStamp,
} from "./old-layout.ts";
import { readSkillsPackage } from "./skills-package-text.ts";

// Where `plat sync` and `plat update` (and afk-setup through them) put afk-setup and the planning skills: in the
// planning repo only, on this machine only, written from the copy plat carries (skills-package-text.ts). Nothing is
// fetched from GitHub and nothing goes to the user's own skills directories. The layout is the one
// `npx skills add -a cursor -a claude-code` makes: the files under .agents/skills/<name> (Cursor reads it), and
// .claude/skills/<name> a link to it (Claude Code). The paths go to the repo's .git/info/exclude.

const FILES_DIR = ".agents/skills";
const LINK_DIRS = [".claude/skills", ".cursor/skills"];
/** The skills directories an agent reads in the planning repo (an older install may have put copies under .cursor). */
export const SKILLS_DIRS = [FILES_DIR, ...LINK_DIRS];
/** What brings the planning repo's skills to the platform's. */
export const SKILLS_FIX = "plat sync";

let carried: Record<string, string> | undefined;
const skillsPackage = () => {
  carried ??= readSkillsPackage();
  return carried;
};

/** The skills plat writes into the planning repo, afk-setup first. Old names stay in the package for leave. */
export function packageSkills(): string[] {
  const names = new Set(
    Object.keys(skillsPackage())
      .map((path) => path.split("/")[0] ?? "")
      .filter((name) => name.startsWith("afk-")),
  );
  names.delete("afk-setup");
  return ["afk-setup", ...[...names].sort()];
}

/** The files of one skill as the platform has it, by path inside the skill's folder. */
export function packageSkillFiles(skill: string): Record<string, string> {
  const files: Record<string, string> = {};
  for (const [path, text] of Object.entries(skillsPackage()))
    if (path.startsWith(`${skill}/`))
      files[path.slice(skill.length + 1)] = text;
  return files;
}

function git(cwd: string, args: string[]): { code: number; out: string } {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  return { code: result.status ?? -1, out: result.stdout ?? "" };
}

const isLink = (path: string) => {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
};
const isThere = (path: string) => isLink(path) || existsSync(path);

// The regular files under `dir`, by path inside it; undefined when `dir` is not a real directory.
function filesIn(dir: string): Record<string, string> | undefined {
  if (isLink(dir) || !existsSync(dir)) return undefined;
  const files: Record<string, string> = {};
  const walk = (at: string) => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      const full = join(at, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile())
        files[relative(dir, full)] = readFileSync(full, "utf8");
    }
  };
  walk(dir);
  return files;
}

const sameFiles = (
  a: Record<string, string> | undefined,
  b: Record<string, string>,
) =>
  a !== undefined &&
  Object.keys(a).length === Object.keys(b).length &&
  Object.entries(b).every(([path, text]) => a[path] === text);

const linkTarget = (skill: string) => `../../${FILES_DIR}/${skill}`;

/** Whether this repo has afk-setup: that is what counts as "installed here". */
export function afkSetupInstalled(repo: string): boolean {
  return copyIn(repo, "afk-setup") !== undefined;
}

// The files of a copy of `skill` in this repo, wherever an agent finds one (through links too).
function copyIn(
  repo: string,
  skill: string,
): Record<string, string> | undefined {
  for (const dir of SKILLS_DIRS) {
    const at = join(repo, dir, skill);
    if (!existsSync(at)) continue;
    try {
      return filesIn(realpathSync(at));
    } catch {}
  }
  return undefined;
}

// Whether `dir` is .agents/skills itself, through a link (a hand-made `.claude/skills -> ../.agents/skills`): a link
// written there would point at itself.
function isFilesDir(repo: string, dir: string): boolean {
  try {
    return (
      realpathSync(join(repo, dir)) === realpathSync(join(repo, FILES_DIR))
    );
  } catch {
    return false;
  }
}

function movePath(from: string, to: string): void {
  mkdirSync(dirname(to), { recursive: true });
  try {
    renameSync(from, to);
  } catch {
    cpSync(from, to, { recursive: true });
    rmSync(from, { recursive: true, force: true });
  }
}

function writeFiles(dir: string, wanted: Record<string, string>): void {
  rmSync(dir, { recursive: true, force: true });
  for (const [path, text] of Object.entries(wanted)) {
    const file = join(dir, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
}

function dirTracked(rel: string, trackedFiles: string[]): boolean {
  const re = new RegExp(
    `^${rel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:/|$)`,
  );
  return trackedFiles.some((file) => re.test(file));
}

/** Copies the seven agent-invoked skills into `.afk/skills/<name>/`, unchanged. Drops names the lib no longer takes. */
export function writeAttachedSkills(
  repo: string,
  trackedFiles?: string[],
): boolean {
  const tracked = trackedFiles ?? git(repo, ["ls-files", "-z"]).out.split("\0");
  const rootRel = ".afk/skills";
  const root = join(repo, rootRel);
  const wanted = new Set<string>(ATTACHED_SKILLS);
  let changed = false;
  if (existsSync(root) && !isLink(root)) {
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (wanted.has(entry.name)) continue;
      rmSync(join(root, entry.name), { recursive: true, force: true });
      changed = true;
    }
  }
  for (const name of ATTACHED_SKILLS) {
    const rel = `${rootRel}/${name}`;
    if (dirTracked(rel, tracked)) continue;
    const files = skillFiles(name);
    const dest = join(repo, rel);
    if (sameFiles(filesIn(dest), files)) continue;
    writeFiles(dest, files);
    changed = true;
  }
  return changed;
}

function copyFiles(path: string): Record<string, string> | undefined {
  if (isLink(path)) {
    try {
      return filesIn(realpathSync(path));
    } catch {
      return undefined;
    }
  }
  return filesIn(path);
}

function skipOldCopy(
  newLayout: boolean,
  skill: string,
  present: boolean,
  files: Record<string, string> | undefined,
): boolean {
  if (!newLayout || !isOldSkillName(skill)) return false;
  if (!present) return true;
  if (files === undefined) return false;
  return !isHistoricalSkill(skill, files);
}

function backupCopy(
  repo: string,
  rel: string,
  destRoot: string | undefined,
  lines: string[],
): void {
  const from = join(repo, rel);
  if (!destRoot) {
    rmSync(from, { recursive: true, force: true });
    return;
  }
  const to = join(destRoot, rel);
  movePath(from, to);
  lines.push(`backed up ${rel} to ${to}`);
}

// Writes one skill: its files under .agents/skills, a link from .claude/skills, and from .cursor/skills when an
// earlier install made one there. True when anything changed.
function writeSkill(
  repo: string,
  skill: string,
  newLayout: boolean,
  destRoot: string | undefined,
  lines: string[],
): boolean {
  const wanted = packageSkillFiles(skill);
  const filesDir = join(repo, FILES_DIR, skill);
  const filesRel = `${FILES_DIR}/${skill}`;
  let changed = false;
  const agentsPresent = isThere(filesDir);
  const agentsFiles = copyFiles(filesDir);
  if (!skipOldCopy(newLayout, skill, agentsPresent, agentsFiles)) {
    if (!sameFiles(filesIn(filesDir), wanted)) {
      if (
        agentsPresent &&
        isOldSkillName(skill) &&
        !isLink(filesDir) &&
        agentsFiles !== undefined &&
        !isHistoricalSkill(skill, agentsFiles)
      )
        backupCopy(repo, filesRel, destRoot, lines);
      writeFiles(filesDir, wanted);
      changed = true;
    }
  }
  for (const dir of LINK_DIRS) {
    const link = join(repo, dir, skill);
    const rel = `${dir}/${skill}`;
    if (dir !== ".claude/skills" && !isThere(link)) continue;
    if (isFilesDir(repo, dir)) continue;
    const present = isThere(link);
    const files = copyFiles(link);
    if (skipOldCopy(newLayout, skill, present, files)) continue;
    if (isLink(link) && readlinkSync(link) === linkTarget(skill)) continue;
    if (
      present &&
      !isLink(link) &&
      isOldSkillName(skill) &&
      files !== undefined &&
      !isHistoricalSkill(skill, files)
    )
      backupCopy(repo, rel, destRoot, lines);
    else rmSync(link, { recursive: true, force: true });
    mkdirSync(dirname(link), { recursive: true });
    symlinkSync(linkTarget(skill), link);
    changed = true;
  }
  return changed;
}

// Skills of the package's names in this repo's agent directories (.agents/skills, .claude/skills, .windsurf/skills,
// …) that git does not track, added to .git/info/exclude where missing; returns the lines added.
export function excludeProjectSkills(repo: string): string[] {
  const names = packageSkills().join("|");
  const skill = new RegExp(`^((?:\\.[^/]+/)+skills/(?:${names}))(?:/|$)`);
  const paths = new Set<string>();
  for (const file of git(repo, [
    "ls-files",
    "--others",
    "--exclude-standard",
    "-z",
  ])
    .out.split("\0")
    .filter(Boolean)) {
    const match = skill.exec(file);
    if (match?.[1]) paths.add(match[1]);
  }
  // sorted, so the lines come in the same order every time
  return excludeLocally(repo, [...paths].sort());
}

// Where the user's skills CLI lock says each skill came from: ~/.agents/.skill-lock.json, whose entries carry a
// `source` such as mattpocock/skills (seen on a real machine, #171).
function userLockSources(home: string): Record<string, string> {
  let lock: unknown;
  try {
    lock = JSON.parse(
      readFileSync(join(home, ".agents/.skill-lock.json"), "utf8"),
    );
  } catch {
    return {};
  }
  const skills = ((lock as { skills?: unknown })?.skills ?? lock) as Record<
    string,
    unknown
  > | null;
  const sources: Record<string, string> = {};
  for (const [name, entry] of Object.entries(skills ?? {})) {
    const source = (entry as { source?: unknown } | null)?.source;
    if (typeof source === "string") sources[name] = source;
  }
  return sources;
}

export interface SkillsInstall {
  home: string;
  afkHome?: string;
  repo: string | undefined; // the git checkout plat runs in, if any
  // Only bring up skills that are in this repo already (after plat replaced itself, whatever the command and the
  // repo); otherwise write them all (`plat sync`, `plat update`).
  onlyWhereInstalled?: boolean;
}

/** Writes afk-setup and the planning skills into the planning repo; the lines that say what it did. */
export function installSkills({
  home,
  afkHome,
  repo,
  onlyWhereInstalled = false,
}: SkillsInstall): string[] {
  const skills = packageSkills();
  const lines: string[] = [];
  if (repo === undefined) {
    lines.push(
      "skills: this is not a git checkout; run plat sync in the planning repo to put the skills there",
    );
  } else if (onlyWhereInstalled && !afkSetupInstalled(repo)) {
    lines.push("skills: none in this repo");
  } else {
    // A copy git tracks, in any agent's skills directory, is the repo's own: plat does not write over it.
    const trackedFiles = git(repo, ["ls-files", "-z"]).out.split("\0");
    const tracked = skills.filter((skill) => {
      const inSkills = new RegExp(`^(?:\\.[^/]+/)+skills/${skill}(?:/|$)`);
      return trackedFiles.some((file) => inSkills.test(file));
    });
    const replaced: string[] = [];
    let changed = false;
    const newLayout = existsSync(join(repo, FILES_DIR, "afk-to-spec"));
    const destRoot = afkHome
      ? join(afkHome, "removed", basename(repo), removedStamp())
      : undefined;
    for (const skill of skills) {
      if (tracked.includes(skill)) continue;
      const before = copyIn(repo, skill);
      if (!writeSkill(repo, skill, newLayout, destRoot, lines)) continue;
      changed = true;
      if (before !== undefined && !sameFiles(before, packageSkillFiles(skill)))
        replaced.push(skill);
    }
    if (writeAttachedSkills(repo, trackedFiles)) changed = true;
    excludeLocally(repo, platformExcludePaths(repo));
    excludeProjectSkills(repo);
    if (!changed) lines.push("skills: the platform's, up to date in this repo");
    else if (replaced.length === 0)
      lines.push(
        "skills: afk-setup and the planning skills written in this repo, on this machine only (in .git/info/exclude)",
      );
    else
      lines.push(
        `skills: replaced in this repo with the platform's: ${replaced.join(", ")}`,
      );
    if (tracked.length > 0)
      lines.push(
        `skills: git tracks ${tracked.join(", ")} in this repo, so plat left them as they are and the platform's are not there: take them out of git, then run plat sync`,
      );
  }

  // Claude Code loads user-level skills over the repo's: an older user-level afk-setup hides the new one, an older
  // user-level to-spec hides the native copy in the repo. Names are afk-setup plus the five old names.
  const sources = userLockSources(home);
  const lockNames = ["afk-setup", ...OLD_SKILL_NAMES];
  const forUser = lockNames.filter(
    (skill) => sources[skill]?.split("#")[0] === SKILLS_PACKAGE,
  );
  if (forUser.length > 0)
    lines.push(
      `skills: you still have the platform's ${forUser.join(", ")} for you from an older install; Claude Code 里用户级的会盖过仓库里的（旧的 afk-setup 盖过新的，旧的 to-spec 盖过仓库里原生的）. To remove them: npx skills@latest remove -g -y ${forUser.join(" ")}`,
    );
  return lines;
}
