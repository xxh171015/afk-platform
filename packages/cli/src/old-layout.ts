import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import {
  CLAUDE_RULES_PATH,
  CURSOR_RULES_PATH,
  sectionOf,
  withoutSection,
} from "./agent-docs.ts";
import { dropExcludeLines, isTracked } from "./git-exclude.ts";
import { OLD_TRACKER_DOC_PATH, TRACKER_DOC_PATH } from "./init.ts";
import { trackerDocTarget } from "./tracker-doc.ts";

// Historical content of the five old-layout planning skills and the two seed files plat has written.
// Hashes are sha256 of the skill directory (path\0content\0, paths sorted; LICENSE included) or of the seed
// file bytes, generated from git history of the five old skill dirs and the two seed files.

export const OLD_SKILL_NAMES = [
  "grill-with-docs",
  "grilling",
  "domain-modeling",
  "to-spec",
  "to-tickets",
] as const;

export type OldSkillName = (typeof OLD_SKILL_NAMES)[number];

export const OLD_SEED_PATHS = [
  "docs/agents/domain.md",
  "docs/agents/triage-labels.md",
] as const;

const FILES_DIR = ".agents/skills";
const LINK_DIRS = [".claude/skills", ".cursor/skills"] as const;
const PLANNING_EXCLUDE = new Set([
  `/${OLD_TRACKER_DOC_PATH}`,
  `/${TRACKER_DOC_PATH}`,
  "/docs/agents/domain.md",
  "/docs/agents/triage-labels.md",
  `/${CLAUDE_RULES_PATH}`,
  `/${CURSOR_RULES_PATH}`,
  "/.afk/",
  "/.afk",
  "/.agents/skills/afk-*",
  "/.claude/skills/afk-*",
  "/.cursor/skills/afk-*",
]);

const HISTORICAL_SKILLS: Record<OldSkillName, readonly string[]> = {
  "grill-with-docs": [
    "185ec7d02d9cf70b671e13063ccc28d6cb5d386a4c50cc9eba90d1428c433e66",
    "9c4ca2b7fd7d6180dec914eb15d430dba35000d83da208e3e80e4c08189fd20c",
    "dd669a4b612b55040069df259c276736c791a4c159bf411501d195bdff8a8e48",
  ],
  grilling: [
    "0defb04508d58e6c87e4dc8c1720c62578bf45dbb86d2fa5a9baab8a6f68996d",
    "2d5ebb9eff93e3a46af18e72e06e8223afdba568e6a5b49261de712ff3376deb",
    "714b8c4d1544298615f0647b237e7ea13c6940c302417c51571ca77ba5161dad",
    "8f3838074b39b2d259a343814b6bf7fc3f6781577974d1cf5714d37b45d3f9bc",
  ],
  "domain-modeling": [
    "45bcb33893d56d32d760599a706a731e9281e595092740179755608127efdef6",
    "304899cd033139453bac3fea354d4d0ea0996c265848fb4a0adf93abf9966de2",
  ],
  "to-spec": [
    "145c5be109e8c39fbfc4b2cfdb1a35664ab77840a7f7651e2204f6fd83640ab7",
    "b60416e81bc9aef0fb34df744bd92e9c571181d08d8983b89b319f578225a4c8",
    "b74838ca226279d7c1ed98f7869e6a0288f5a1c952b25bebe386135b8bfc0afc",
    "c926024c7048ddb698fff5afe2b32b31835361089c13e54901bcdd6592b5f3b3",
  ],
  "to-tickets": [
    "0432d578a8dd6a2b4d8097c2119ab726ef8d28172dc3adde021cfc2087bac529",
    "3e746a78407f7a7c276c94fdf502d81c3d430a40638de0d094abb51c50d6c694",
    "5de58b330b0de63aa7becbbaf963db0341ca87635ddb7fabe540d871d4a4815b",
    "9cb8f3568e500350043cf29a6d7d4fac3b825f281dd94804dede2bbc5e46a5e2",
    "cf5dc9cdc4a873e9b436dbeb5d54026e86fd6f234414d1064b9ea73f8b9580b5",
  ],
};

const HISTORICAL_SEEDS: Record<
  (typeof OLD_SEED_PATHS)[number],
  readonly string[]
> = {
  "docs/agents/domain.md": [
    "593a7042218689f1d24df89df14eaf0a20e19e0d0a7d479a01947ac78f0784b9",
    "e03e7869db08b60057d79675fd5eb481d537f194bf2f4c3f3636890bf035cec6",
  ],
  "docs/agents/triage-labels.md": [
    "7cc5e1e4c678078ba5def3f4ded74a93a9b826126e73cff0ef1c65db22239c97",
    "ae512af838c78b8750471c42cd2b20fa32319553e61d84c9a23d171b40ce14aa",
  ],
};

const SKILL_EXCLUDE =
  /^\/\.[^/]+\/skills\/(afk-setup|afk-\*|afk-[^/]+|grill-with-docs|grilling|domain-modeling|to-spec|to-tickets)$/;

function git(cwd: string, args: string[]): { code: number; out: string } {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  return { code: result.status ?? -1, out: (result.stdout ?? "").trimEnd() };
}

function gitShow(cwd: string, spec: string): string | null {
  const result = spawnSync("git", ["show", spec], { cwd, encoding: "utf8" });
  return result.status === 0 ? (result.stdout ?? "") : null;
}

const isLink = (path: string) => {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
};

/** sha256 of a skill directory's files, paths sorted, each `path\\0content\\0`. */
export function hashSkillFiles(files: Record<string, string>): string {
  const hash = createHash("sha256");
  for (const path of Object.keys(files).sort()) {
    hash.update(path);
    hash.update("\0");
    hash.update(files[path] ?? "");
    hash.update("\0");
  }
  return hash.digest("hex");
}

export function hashSeedText(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export function isHistoricalSkill(
  name: string,
  files: Record<string, string>,
): boolean {
  const hashes = HISTORICAL_SKILLS[name as OldSkillName];
  return hashes?.includes(hashSkillFiles(files)) === true;
}

export function isHistoricalSeed(path: string, text: string): boolean {
  const hashes = HISTORICAL_SEEDS[path as (typeof OLD_SEED_PATHS)[number]];
  return hashes?.includes(hashSeedText(text)) === true;
}

export function isOldSkillName(name: string): name is OldSkillName {
  return (OLD_SKILL_NAMES as readonly string[]).includes(name);
}

function isOldLayoutPath(path: string): boolean {
  if (
    path === OLD_TRACKER_DOC_PATH ||
    path === CLAUDE_RULES_PATH ||
    path === CURSOR_RULES_PATH ||
    path === "CLAUDE.md" ||
    path === "AGENTS.md"
  )
    return true;
  if ((OLD_SEED_PATHS as readonly string[]).includes(path)) return true;
  return OLD_SKILL_NAMES.some(
    (name) =>
      path === `${FILES_DIR}/${name}` ||
      path.startsWith(`${FILES_DIR}/${name}/`) ||
      path === `.claude/skills/${name}` ||
      path === `.cursor/skills/${name}`,
  );
}

export interface OldLayoutRemainder {
  removable: string[];
  restore: LayoutRestore[];
}

/** Platform-written old-layout files leave would clear or ask a person to restore. Native skills do not count. */
export function oldLayoutRemainder(repo: string): OldLayoutRemainder {
  const plan = planOldLayout(repo);
  return {
    removable: plan.remove.filter(isOldLayoutPath),
    restore: plan.restore.filter((item) => isOldLayoutPath(item.path)),
  };
}

export const OLD_LAYOUT_HINT =
  "这个仓库还是旧布局；规划告一段落后，请人运行 plat leave，再 plat sync、plat setup。agent 不要自己跑。";

export function oldLayoutHint(repo: string): string | undefined {
  const remainder = oldLayoutRemainder(repo);
  if (remainder.removable.length === 0 && remainder.restore.length === 0)
    return undefined;
  return OLD_LAYOUT_HINT;
}

export const OLD_COMMAND_RENAME =
  "命令改名了：/grill-with-docs → /afk-grill-with-docs，/to-spec → /afk-to-spec，/to-tickets → /afk-to-tickets。已经开着的会话不要继续用旧命令。";

export function isAfkSkillName(name: string): boolean {
  return name === "afk-setup" || name.startsWith("afk-");
}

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

function moveTo(from: string, to: string): void {
  mkdirSync(dirname(to), { recursive: true });
  try {
    renameSync(from, to);
  } catch {
    cpSync(from, to, { recursive: true });
    rmSync(from, { recursive: true, force: true });
  }
}

function readText(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

function headText(repo: string, path: string): string | null {
  return gitShow(repo, `HEAD:${path}`);
}

function platformTracker(text: string | null): boolean {
  return text !== null && trackerDocTarget(text) !== null;
}

function platformAgentSkills(text: string | null): boolean {
  if (text === null) return false;
  const section = sectionOf(text, "## Agent skills");
  return section?.includes("AFK platform") === true;
}

function platformPlanning(text: string | null): boolean {
  return (
    text !== null &&
    sectionOf(text, "## Planning on this machine") !== undefined
  );
}

function restoreCommand(
  repo: string,
  path: string,
  workingIsPlatform: (text: string) => boolean,
): string | undefined {
  const head = headText(repo, path);
  if (head === null || !workingIsPlatform(head))
    return `git checkout -- ${path}`;
  const commits = git(repo, ["log", "--pretty=%H", "--", path])
    .out.split("\n")
    .filter(Boolean);
  for (const commit of commits) {
    const at = gitShow(repo, `${commit}:${path}`);
    if (at === null) continue;
    if (!workingIsPlatform(at)) {
      const short = git(repo, ["rev-parse", "--short", commit]).out || commit;
      return `git checkout ${short} -- ${path}`;
    }
  }
  return `git rm ${path}`;
}

export interface LayoutKeep {
  path: string;
  reason: string;
}

export interface LayoutRestore {
  path: string;
  command: string;
  section?: string;
}

export interface LayoutRemoval {
  remove: string[];
  keep: LayoutKeep[];
  restore: LayoutRestore[];
  excludeLines: string[];
}

function collectSkillNames(repo: string): string[] {
  const names = new Set<string>();
  for (const name of ["afk-setup", ...OLD_SKILL_NAMES]) names.add(name);
  const agents = join(repo, FILES_DIR);
  if (existsSync(agents) && !isLink(agents)) {
    for (const entry of readdirSync(agents, { withFileTypes: true })) {
      if (isAfkSkillName(entry.name)) names.add(entry.name);
    }
  }
  return [...names];
}

function decideSkillDir(
  repo: string,
  rel: string,
  name: string,
  removal: LayoutRemoval,
): void {
  const full = join(repo, rel);
  if (!existsSync(full) && !isLink(full)) return;
  if (isTracked(repo, rel)) {
    const files = isLink(full) ? undefined : filesIn(full);
    const platform =
      isAfkSkillName(name) ||
      (files !== undefined && isHistoricalSkill(name, files));
    if (platform) {
      const command = restoreCommand(repo, rel, () => true);
      if (command) removal.restore.push({ path: rel, command });
    } else
      removal.keep.push({
        path: rel,
        reason:
          "git tracks it and its content is not a version plat has written",
      });
    return;
  }
  if (isLink(full)) {
    const target = readlinkSync(full);
    if (target === `../../${FILES_DIR}/${name}`) removal.remove.push(rel);
    else
      removal.keep.push({
        path: rel,
        reason: "symlink does not point at this repo's .agents copy",
      });
    return;
  }
  const files = filesIn(full);
  if (files === undefined) return;
  if (isAfkSkillName(name) || isHistoricalSkill(name, files))
    removal.remove.push(rel);
  else
    removal.keep.push({
      path: rel,
      reason: "content is not a version plat has written",
    });
}

function planLocalRules(repo: string, removal: LayoutRemoval): void {
  const claude = readText(join(repo, CLAUDE_RULES_PATH));
  if (claude !== null) {
    const tracked = isTracked(repo, CLAUDE_RULES_PATH);
    const stripSkills = platformAgentSkills(claude);
    const stripPlanning = platformPlanning(claude);
    if (tracked) {
      if (stripSkills) {
        const command = restoreCommand(
          repo,
          CLAUDE_RULES_PATH,
          platformAgentSkills,
        );
        const section = sectionOf(claude, "## Agent skills");
        removal.restore.push({
          path: CLAUDE_RULES_PATH,
          command:
            command ??
            `edit ${CLAUDE_RULES_PATH} and remove the Agent skills section`,
          section,
        });
      }
    } else if (stripSkills || stripPlanning) {
      removal.remove.push(CLAUDE_RULES_PATH);
    }
  }

  const cursor = join(repo, CURSOR_RULES_PATH);
  if (existsSync(cursor) || isLink(cursor)) {
    if (isTracked(repo, CURSOR_RULES_PATH)) {
      const command = restoreCommand(repo, CURSOR_RULES_PATH, () => true);
      if (command) removal.restore.push({ path: CURSOR_RULES_PATH, command });
    } else removal.remove.push(CURSOR_RULES_PATH);
  }
}

function planTrackerAndSeeds(repo: string, removal: LayoutRemoval): void {
  const tracker = readText(join(repo, OLD_TRACKER_DOC_PATH));
  if (tracker !== null) {
    if (!platformTracker(tracker))
      removal.keep.push({
        path: OLD_TRACKER_DOC_PATH,
        reason: "no plat version line",
      });
    else if (isTracked(repo, OLD_TRACKER_DOC_PATH)) {
      const command = restoreCommand(
        repo,
        OLD_TRACKER_DOC_PATH,
        platformTracker,
      );
      if (command)
        removal.restore.push({ path: OLD_TRACKER_DOC_PATH, command });
    } else removal.remove.push(OLD_TRACKER_DOC_PATH);
  }

  for (const path of OLD_SEED_PATHS) {
    const text = readText(join(repo, path));
    if (text === null) continue;
    if (!isHistoricalSeed(path, text)) {
      removal.keep.push({
        path,
        reason: "content is not a version plat has written",
      });
      continue;
    }
    if (isTracked(repo, path)) {
      const command = restoreCommand(repo, path, (t) =>
        isHistoricalSeed(path, t),
      );
      if (command) removal.restore.push({ path, command });
    } else removal.remove.push(path);
  }

  for (const path of ["CLAUDE.md", "AGENTS.md"]) {
    const text = readText(join(repo, path));
    if (!platformAgentSkills(text)) continue;
    if (!isTracked(repo, path)) continue;
    const command = restoreCommand(repo, path, platformAgentSkills);
    const section = sectionOf(text ?? "", "## Agent skills");
    removal.restore.push({
      path,
      command:
        command && !command.startsWith("git rm")
          ? command
          : `edit ${path} and remove the Agent skills section`,
      section,
    });
  }
}

function planAfkDir(repo: string, removal: LayoutRemoval): void {
  const dir = join(repo, ".afk");
  if (!existsSync(dir) && !isLink(dir)) return;
  if (isTracked(repo, ".afk")) {
    const command = restoreCommand(repo, ".afk", () => true);
    if (command) removal.restore.push({ path: ".afk", command });
  } else removal.remove.push(".afk");
}

export function isPlatExcludeLine(line: string): boolean {
  return PLANNING_EXCLUDE.has(line) || SKILL_EXCLUDE.test(line);
}

/** What `plat leave` would remove from this checkout. Does not write. */
export function planOldLayout(repo: string): LayoutRemoval {
  const removal: LayoutRemoval = {
    remove: [],
    keep: [],
    restore: [],
    excludeLines: [],
  };
  for (const name of collectSkillNames(repo)) {
    decideSkillDir(repo, `${FILES_DIR}/${name}`, name, removal);
    for (const dir of LINK_DIRS)
      decideSkillDir(repo, `${dir}/${name}`, name, removal);
  }
  planTrackerAndSeeds(repo, removal);
  planLocalRules(repo, removal);
  planAfkDir(repo, removal);
  const excludePath = git(repo, [
    "rev-parse",
    "--git-path",
    "info/exclude",
  ]).out;
  const exclude = excludePath.startsWith("/")
    ? excludePath
    : join(repo, excludePath);
  if (existsSync(exclude) && statSync(exclude).isFile()) {
    const text = readFileSync(exclude, "utf8");
    const body = text.endsWith("\n")
      ? text.slice(0, -1).split("\n")
      : text.split("\n");
    removal.excludeLines = body.filter(isPlatExcludeLine);
  }
  return removal;
}

function emptyAncestors(rel: string): string[] {
  const dirs: string[] = [];
  let at = dirname(rel);
  while (at !== "." && at !== "") {
    dirs.push(at);
    at = dirname(at);
  }
  return dirs;
}

function rmEmpty(repo: string, dirs: Iterable<string>): void {
  const ordered = [...new Set(dirs)].sort((a, b) => b.length - a.length);
  for (const dir of ordered) {
    const full = join(repo, dir);
    try {
      if (existsSync(full) && readdirSync(full).length === 0)
        rmSync(full, { recursive: true });
    } catch {
      // a directory that is not empty or not ours stays
    }
  }
}

function stripLocalRules(repo: string, dest: string | undefined): void {
  const full = join(repo, CLAUDE_RULES_PATH);
  const claude = readText(full);
  if (claude === null || isTracked(repo, CLAUDE_RULES_PATH)) return;
  if (!platformAgentSkills(claude) && !platformPlanning(claude)) return;
  const after = ["## Agent skills", "## Planning on this machine"]
    .reduce((text, heading) => withoutSection(text, heading), claude)
    .replace(/^\n+/, "");
  if (dest) moveTo(full, join(dest, CLAUDE_RULES_PATH));
  else rmSync(full, { force: true });
  if (after.trim() !== "") {
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, after.endsWith("\n") ? after : `${after}\n`);
  }
}

/** Applies a plan: moves removed paths to `dest` when given, else deletes them. */
export function applyOldLayout(
  repo: string,
  plan: LayoutRemoval,
  dest?: string,
): void {
  const empties: string[] = [];
  for (const rel of plan.remove) {
    if (rel === CLAUDE_RULES_PATH && !isTracked(repo, rel)) {
      stripLocalRules(repo, dest);
      empties.push(...emptyAncestors(rel));
      continue;
    }
    const from = join(repo, rel);
    if (!existsSync(from) && !isLink(from)) continue;
    if (dest) moveTo(from, join(dest, rel));
    else rmSync(from, { recursive: true, force: true });
    empties.push(...emptyAncestors(rel));
  }
  dropExcludeLines(repo, isPlatExcludeLine);
  rmEmpty(repo, empties);
}

export function planningRepoName(repo: string): string {
  for (const path of [TRACKER_DOC_PATH, OLD_TRACKER_DOC_PATH]) {
    const doc = readText(join(repo, path));
    const target = doc ? trackerDocTarget(doc) : null;
    if (target) return target.repo;
  }
  return basename(repo);
}

export function removedStamp(now = new Date()): string {
  return now
    .toISOString()
    .replace(/\.\d{3}Z$/, "Z")
    .replace(/:/g, "");
}

/**
 * Move this checkout's old-layout platform files. `dryRun` only plans.
 * `removeOldLayout` is only for `plat leave`.
 */
export function removeOldLayout(
  repo: string,
  options: { dryRun: boolean; dest?: string },
): LayoutRemoval {
  const plan = planOldLayout(repo);
  if (!options.dryRun) applyOldLayout(repo, plan, options.dest);
  return plan;
}
