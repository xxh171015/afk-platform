// Human-run three-way merge of mattpocock/skills into skills/local:
//   node scripts/skills-sync.ts [--to <sha>] [--checkout <dir>] [--check]
// Without --checkout, clones the upstream repo to a temp dir. Without --to, uses upstream main.
// Not on CI. See operations-manual.md §9.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  ADAPTED,
  ATTACHED_SKILLS,
  NOT_TAKEN,
  PLANNING_SKILLS,
  SANDBOX_SKILLS,
  TAKEN_SKILLS,
} from "../packages/shared/src/skills-lib.ts";
import { UPSTREAM_QUOTES } from "../packages/shared/src/upstream-quotes.ts";

const CONFLICT_MARKERS = /^(<<<<<<< |=======|>>>>>>> )/m;

const platformRoot = process.cwd();

class SyncFail extends Error {
  readonly code: number;
  constructor(message: string, code = 1) {
    super(message);
    this.code = code;
  }
}

const fail = (message: string, code = 1): never => {
  throw new SyncFail(message, code);
};

const filesUnder = (dir: string): string[] => {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  const walk = (at: string) => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      const full = join(at, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) out.push(full);
    }
  };
  walk(dir);
  return out;
};

const relativeTo = (dir: string, file: string): string =>
  file.slice(dir.length + 1);

const sha256 = (file: string): string =>
  createHash("sha256").update(readFileSync(file)).digest("hex");

const listedHashes = (note: string): Map<string, string> =>
  new Map(
    [...note.matchAll(/^([0-9a-f]{64}) {2}(.+)$/gm)].map(([, hash, path]) => [
      path as string,
      hash as string,
    ]),
  );

const checkUpstreamNotHandEdited = () => {
  const dir = join(platformRoot, "skills/upstream");
  const notePath = join(dir, "VENDORED.md");
  if (!existsSync(notePath)) fail("skills/upstream/VENDORED.md is missing");
  const note = readFileSync(notePath, "utf8");
  const listed = listedHashes(note);
  if (listed.size === 0) fail("skills/upstream/VENDORED.md lists no files");
  const tops = new Set([...listed.keys()].map((path) => path.split("/")[0]));
  const onDisk = (readdirSync(dir, { recursive: true }) as string[]).filter(
    (path) =>
      tops.has(path.split("/")[0] as string) &&
      statSync(join(dir, path)).isFile(),
  );
  const edited = onDisk.filter(
    (path) => sha256(join(dir, path)) !== listed.get(path),
  );
  const extra = onDisk.filter((path) => !listed.has(path));
  const missing = [...listed.keys()].filter((path) => !onDisk.includes(path));
  if (edited.length > 0 || extra.length > 0 || missing.length > 0) {
    fail(
      [
        "skills/upstream was hand-edited; sha256 does not match VENDORED.md. Stop and restore the copies before syncing.",
        ...edited.map((path) => `  edited ${path}`),
        ...extra.map((path) => `  extra ${path}`),
        ...missing.map((path) => `  missing ${path}`),
      ].join("\n"),
    );
  }
};

const checkLocalConflictMarkers = () => {
  const dir = join(platformRoot, "skills/local");
  const marked = filesUnder(dir).filter((file) =>
    CONFLICT_MARKERS.test(readFileSync(file, "utf8")),
  );
  if (marked.length === 0) return;
  fail(
    [
      "skills/local has unresolved conflict markers. Stop; a rerun would look clean because upstream already matches the new SHA.",
      ...marked.map((file) => `  ${relativeTo(dir, file)}`),
    ].join("\n"),
  );
};

type Args = { to?: string; checkout?: string; check: boolean };

const parseArgs = (argv: string[]): Args => {
  const out: Args = { check: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (a === "--check") out.check = true;
    else if (a === "--to" || a === "--checkout") {
      const value = argv[i + 1];
      if (!value || value.startsWith("--")) fail(`${a} needs a value`, 2);
      i += 1;
      if (a === "--to") out.to = value;
      else out.checkout = value;
    } else fail(`unknown argument ${a}`, 2);
  }
  return out;
};

const pinnedSha = (): string => {
  const text = readFileSync(
    join(platformRoot, "packages/shared/src/skills-sha.ts"),
    "utf8",
  );
  const match = text.match(/export const SKILLS_SHA = "([0-9a-f]+)"/);
  if (!match?.[1])
    fail("could not read SKILLS_SHA from packages/shared/src/skills-sha.ts");
  return match[1];
};

const UPSTREAM_URL =
  process.env.AFK_SKILLS_UPSTREAM ?? "https://github.com/mattpocock/skills";

const gitAt = (checkout: string, args: string[]): string =>
  execFileSync("git", ["-C", checkout, ...args], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });

const showCache = new Map<string, string | null>();

const gitShow = (
  checkout: string,
  sha: string,
  path: string,
): string | null => {
  const key = `${checkout}\0${sha}\0${path}`;
  if (showCache.has(key)) return showCache.get(key) ?? null;
  try {
    const text = gitAt(checkout, ["show", `${sha}:${path}`]);
    showCache.set(key, text);
    return text;
  } catch {
    showCache.set(key, null);
    return null;
  }
};

const takenGitPath = (internal: string): string => {
  const name = internal.split("/")[0] ?? "";
  const rest = internal.slice(name.length + 1);
  const root = TAKEN_SKILLS[name];
  if (!root) fail(`no upstream path for ${internal}`);
  return rest ? `${root}/${rest}` : root;
};

type MergeResult =
  | { kind: "conflict"; text: string }
  | { kind: "clean"; text: string }
  | { kind: "absorbed" }
  | { kind: "deleted" };

const mergeFile = (
  local: string,
  base: string,
  other: string,
): Omit<MergeResult, "kind"> & { kind: "conflict" | "clean" | "absorbed" } => {
  const dir = mkdtempSync(join(tmpdir(), "afk-skills-merge-"));
  try {
    const current = join(dir, "local");
    const old = join(dir, "base");
    const next = join(dir, "other");
    writeFileSync(current, local);
    writeFileSync(old, base);
    writeFileSync(next, other);
    try {
      const text = execFileSync(
        "git",
        [
          "merge-file",
          "-p",
          "--diff3",
          "-L",
          "local",
          "-L",
          "old-upstream",
          "-L",
          "new-upstream",
          current,
          old,
          next,
        ],
        { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
      );
      if (sameText(text, other)) return { kind: "absorbed", text };
      return { kind: "clean", text };
    } catch (error) {
      const failure = error as { stdout?: string };
      return { kind: "conflict", text: failure.stdout ?? "" };
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

const mergeAdaptation = (
  checkout: string,
  fromSha: string,
  toSha: string,
  path: string,
): MergeResult => {
  const localPath = join(platformRoot, "skills/local", path);
  if (!existsSync(localPath))
    fail(`adapted file missing: skills/local/${path}`);
  const gitPath = takenGitPath(path);
  const other = gitShow(checkout, toSha, gitPath);
  if (other === null) return { kind: "deleted" };
  const base = gitShow(checkout, fromSha, gitPath) ?? "";
  const local = readFileSync(localPath, "utf8");
  return mergeFile(local, base, other);
};

const sameText = (a: string, b: string): boolean =>
  a.replace(/\n+$/, "") === b.replace(/\n+$/, "");

const writeFile = (path: string, content: string) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
};

const removeLocalFile = (path: string) => {
  const full = join(platformRoot, "skills/local", path);
  rmSync(full, { force: true });
  let dir = dirname(full);
  const root = join(platformRoot, "skills/local");
  while (dir.startsWith(root) && dir !== root) {
    if (readdirSync(dir).length > 0) break;
    rmdirSync(dir);
    dir = dirname(dir);
  }
};

const writeSkillsSha = (sha: string) => {
  const file = join(platformRoot, "packages/shared/src/skills-sha.ts");
  const text = readFileSync(file, "utf8");
  const next = text.replace(
    /export const SKILLS_SHA = "[0-9a-f]+"/,
    `export const SKILLS_SHA = "${sha}"`,
  );
  if (next === text) fail("could not rewrite SKILLS_SHA");
  writeFileSync(file, next);
};

const rewriteUpstream = (checkout: string, sha: string) => {
  const destRoot = join(platformRoot, "skills/upstream");
  const license = gitShow(checkout, sha, "LICENSE") ?? "";
  const hashed = new Map<string, string>();
  const copy = (rel: string, content: string) => {
    writeFile(join(destRoot, rel), content);
    hashed.set(
      rel,
      `${createHash("sha256").update(content).digest("hex")}  ${rel}`,
    );
  };
  for (const [name, gitDir] of Object.entries(TAKEN_SKILLS)) {
    rmSync(join(destRoot, name), { recursive: true, force: true });
    const files = gitAt(checkout, [
      "ls-tree",
      "-r",
      "--name-only",
      sha,
      `${gitDir}/`,
    ])
      .trim()
      .split("\n")
      .filter(Boolean);
    for (const file of files) {
      const content = gitShow(checkout, sha, file);
      if (content === null) continue;
      copy(`${name}/${file.slice(gitDir.length + 1)}`, content);
    }
    if (files.some((file) => file === `${gitDir}/SKILL.md`)) {
      copy(`${name}/LICENSE`, license);
    }
  }
  copy("LICENSE", license);
  writeFile(
    join(destRoot, "VENDORED.md"),
    [
      "# Copied from mattpocock/skills",
      "",
      `${Object.keys(TAKEN_SKILLS).join(", ")}: copied unchanged from https://github.com/mattpocock/skills at ${sha}, under its MIT license. Platform adaptations live in skills/local/; do not edit upstream/.`,
      "",
      "## Files (sha256)",
      "",
      "```",
      ...[...hashed.values()].sort((a, b) =>
        a.slice(66).localeCompare(b.slice(66)),
      ),
      "```",
      "",
    ].join("\n"),
  );
};

const printChecklist = () => {
  console.log(
    [
      "Next:",
      "- git diff skills/",
      "- update the SHA on the first line of packages/pipeline/prompts/overlay.md and packages/cli/templates/ (this script does not change them)",
      "- pnpm check",
    ].join("\n"),
  );
};

const fold = (text: string): string => text.replace(/\s+/g, " ").trim();

const containsFolded = (haystack: string, needle: string): boolean =>
  fold(haystack).includes(fold(needle));

const hasDisableModelInvocation = (text: string): boolean => {
  const fm = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const head = fm?.[1] ?? text.slice(0, 400);
  return /^disable-model-invocation:\s*true\s*$/m.test(head);
};

const listSkillNames = (
  checkoutDir: string,
  sha: string,
  category: string,
): string[] => {
  try {
    return gitAt(checkoutDir, [
      "ls-tree",
      "--name-only",
      `${sha}:skills/${category}`,
    ])
      .trim()
      .split("\n")
      .filter(Boolean);
  } catch {
    return [];
  }
};

const skillGitDir = (
  checkoutDir: string,
  sha: string,
  name: string,
): string | null => {
  const candidates = [
    TAKEN_SKILLS[name],
    `skills/engineering/${name}`,
    `skills/productivity/${name}`,
  ].filter((path): path is string => Boolean(path));
  const unique = [...new Set(candidates)];
  for (const dir of unique) {
    if (gitShow(checkoutDir, sha, `${dir}/SKILL.md`) !== null) return dir;
  }
  return null;
};

const isInvocable = (
  checkoutDir: string,
  sha: string,
  gitDir: string,
): boolean => {
  const text = gitShow(checkoutDir, sha, `${gitDir}/SKILL.md`);
  if (text === null) return false;
  return !hasDisableModelInvocation(text);
};

const registryPlaces = (): Map<string, string> => {
  const places = new Map<string, string>();
  for (const name of Object.keys(PLANNING_SKILLS)) places.set(name, "planning");
  for (const name of Object.keys(SANDBOX_SKILLS)) places.set(name, "sandbox");
  for (const name of ATTACHED_SKILLS) places.set(name, "attached");
  for (const name of Object.keys(NOT_TAKEN)) places.set(name, "not-taken");
  return places;
};

const invocableProblems = (
  checkoutDir: string,
  from: string,
  to: string,
): string[] => {
  const places = registryPlaces();
  const unregistered: string[] = [];
  const gone: string[] = [];
  const humanOnly: string[] = [];
  for (const category of ["engineering", "productivity"]) {
    for (const name of listSkillNames(checkoutDir, to, category)) {
      const gitDir = `skills/${category}/${name}`;
      if (!isInvocable(checkoutDir, to, gitDir)) continue;
      if (!places.has(name)) unregistered.push(name);
    }
  }
  for (const name of places.keys()) {
    const oldDir = skillGitDir(checkoutDir, from, name);
    const newDir = skillGitDir(checkoutDir, to, name);
    if (oldDir && !newDir) gone.push(name);
    if (
      oldDir &&
      newDir &&
      isInvocable(checkoutDir, from, oldDir) &&
      !isInvocable(checkoutDir, to, newDir)
    ) {
      humanOnly.push(name);
    }
  }
  return [
    ...(unregistered.length > 0
      ? [
          "model-invocable skills with no registry place (attached / sandbox / not-taken / planning):",
          ...unregistered.map((name) => `  ${name}`),
        ]
      : []),
    ...(gone.length > 0
      ? [
          "registered skills missing from upstream:",
          ...gone.map((name) => `  ${name}`),
        ]
      : []),
    ...(humanOnly.length > 0
      ? [
          "registered skills that are now human-only:",
          ...humanOnly.map((name) => `  ${name}`),
        ]
      : []),
  ];
};

const resolvedSkillFile = (
  checkoutDir: string,
  to: string,
  merges: Map<string, MergeResult>,
  path: string,
): string => {
  const merge = merges.get(path);
  if (merge?.kind === "clean" || merge?.kind === "conflict") return merge.text;
  if (merge?.kind === "deleted") {
    return readFileSync(join(platformRoot, "skills/local", path), "utf8");
  }
  return gitShow(checkoutDir, to, takenGitPath(path)) ?? "";
};

const quoteProblems = (
  checkoutDir: string,
  to: string,
  merges: Map<string, MergeResult>,
): string[] => {
  const failed: string[] = [];
  for (const q of UPSTREAM_QUOTES) {
    const text = resolvedSkillFile(checkoutDir, to, merges, q.file);
    if (containsFolded(text, q.quote)) continue;
    failed.push(`  ${q.file}: "${q.quote}" (${q.rule.path}: ${q.rule.text})`);
  }
  if (failed.length === 0) return [];
  return [
    "upstream quotes the platform depends on no longer match:",
    ...failed,
  ];
};

const defaultToSha = (checkoutDir: string): string => {
  try {
    return gitAt(checkoutDir, ["rev-parse", "--verify", "origin/main"]).trim();
  } catch {
    return gitAt(checkoutDir, ["rev-parse", "--verify", "main"]).trim();
  }
};

const resolveCheckout = (
  requested: string | undefined,
): { dir: string; cleanup?: string } => {
  if (requested) return { dir: requested };
  const parent = mkdtempSync(join(tmpdir(), "afk-skills-clone-"));
  const dir = join(parent, "src");
  const clone = (filter: boolean) => {
    const args = ["clone", "--quiet"];
    if (filter) args.push("--filter=blob:none");
    args.push(UPSTREAM_URL, dir);
    execFileSync("git", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  };
  try {
    try {
      clone(true);
    } catch {
      clone(false);
    }
  } catch (error) {
    rmSync(parent, { recursive: true, force: true });
    const failure = error as { stderr?: string };
    fail(`failed to clone ${UPSTREAM_URL}: ${failure.stderr ?? error}`);
  }
  return { dir, cleanup: parent };
};

const listTakenCommits = (checkoutDir: string, from: string, to: string) => {
  const paths = [...new Set([...Object.values(TAKEN_SKILLS), "LICENSE"])];
  const log = gitAt(checkoutDir, [
    "log",
    "--format=%h %s",
    `${from}..${to}`,
    "--",
    ...paths,
  ]).trim();
  if (log === "") {
    console.log("No commits touching taken files.");
    return;
  }
  console.log(
    `Commits touching taken files:\n${log
      .split("\n")
      .map((line) => `  ${line}`)
      .join("\n")}`,
  );
};

const warnMissingSkillRefs = (checkoutDir: string, to: string) => {
  const referenced = new Set<string>();
  const addRefs = (text: string) => {
    for (const match of text.matchAll(/Skill tool with "([^"]+)"/g)) {
      if (match[1]) referenced.add(match[1]);
    }
    for (const match of text.matchAll(
      /(^|[\s`'"(])\/([a-z][a-z0-9-]*)(?=[\s`'".),;:]|$)/gm,
    )) {
      if (match[2]) referenced.add(match[2]);
    }
  };
  for (const category of ["engineering", "productivity"]) {
    for (const name of listSkillNames(checkoutDir, to, category)) {
      const text = gitShow(
        checkoutDir,
        to,
        `skills/${category}/${name}/SKILL.md`,
      );
      if (text) addRefs(text);
    }
  }
  const known = new Set([
    ...listSkillNames(checkoutDir, to, "engineering"),
    ...listSkillNames(checkoutDir, to, "productivity"),
    ...Object.keys(NOT_TAKEN),
  ]);
  const taken = new Set(Object.keys(TAKEN_SKILLS));
  const missing = [...referenced].filter(
    (name) => known.has(name) && !taken.has(name),
  );
  if (missing.length === 0) return;
  console.error(
    `warning: new upstream references skills we did not take: ${missing.join(", ")}`,
  );
};

let cleanup: string | undefined;
try {
  checkUpstreamNotHandEdited();
  checkLocalConflictMarkers();

  const args = parseArgs(process.argv.slice(2));
  const fromSha = pinnedSha();
  const resolved = resolveCheckout(args.checkout);
  cleanup = resolved.cleanup;
  const checkout = resolved.dir;
  const toSha = args.to ?? defaultToSha(checkout);
  listTakenCommits(checkout, fromSha, toSha);

  const merges = new Map<string, MergeResult>();
  for (const path of Object.keys(ADAPTED)) {
    merges.set(path, mergeAdaptation(checkout, fromSha, toSha, path));
  }

  if (args.check) {
    warnMissingSkillRefs(checkout, toSha);
    const conflicts = [...merges.entries()]
      .filter(([, result]) => result.kind === "conflict")
      .map(([path]) => path);
    const lines = [
      ...(conflicts.length > 0
        ? [
            "adaptations that would conflict:",
            ...conflicts.map((p) => `  ${p}`),
          ]
        : []),
      ...invocableProblems(checkout, fromSha, toSha),
      ...quoteProblems(checkout, toSha, merges),
    ];
    if (lines.length > 0) fail(lines.join("\n"));
  } else {
    rewriteUpstream(checkout, toSha);
    writeSkillsSha(toSha);

    const conflicts: string[] = [];
    const deleted: string[] = [];
    const absorbed: string[] = [];
    for (const [path, result] of merges) {
      if (result.kind === "clean") {
        writeFile(join(platformRoot, "skills/local", path), result.text);
      } else if (result.kind === "conflict") {
        writeFile(join(platformRoot, "skills/local", path), result.text);
        conflicts.push(path);
      } else if (result.kind === "absorbed") {
        removeLocalFile(path);
        absorbed.push(path);
      } else deleted.push(path);
    }

    if (absorbed.length > 0) {
      console.log(
        [
          "These local files now match the new upstream. Delete them from ADAPTED:",
          ...absorbed.map((path) => `  ${path}`),
        ].join("\n"),
      );
    }

    warnMissingSkillRefs(checkout, toSha);
    printChecklist();

    const problems = [
      ...(conflicts.length > 0
        ? [
            "adaptations with conflict markers:",
            ...conflicts.map((path) => `  ${path}`),
          ]
        : []),
      ...(deleted.length > 0
        ? [
            "upstream deleted or renamed an adapted file; local was left untouched:",
            ...deleted.map((path) => `  ${path}`),
          ]
        : []),
      ...invocableProblems(checkout, fromSha, toSha),
      ...quoteProblems(checkout, toSha, merges),
    ];
    if (problems.length > 0) fail(problems.join("\n"));
  }
} catch (error) {
  if (error instanceof SyncFail) {
    console.error(error.message);
    process.exitCode = error.code;
  } else throw error;
} finally {
  if (cleanup) rmSync(cleanup, { recursive: true, force: true });
}
