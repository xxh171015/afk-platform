import { readSkillsTree } from "./skills-lib-text.ts";

// What the platform takes from mattpocock/skills at SKILLS_SHA. True upstream lives in skills/upstream/; a changed
// file is in skills/local/ at the same path; platform-owned skills are in skills/own/. Read: local if present, else
// upstream. packages/pipeline/skills is still what the worker mounts (byte-identical to the resolved sandbox skills
// until that copy is generated at start).

export const VENDORED_DIRS = [
  "skills/upstream",
  "packages/pipeline/skills",
] as const;

// Name → path upstream.
export const PLANNING_SKILLS = {
  "grill-with-docs": "skills/engineering/grill-with-docs",
  grilling: "skills/productivity/grilling",
  "domain-modeling": "skills/engineering/domain-modeling",
  "to-spec": "skills/engineering/to-spec",
  "to-tickets": "skills/engineering/to-tickets",
} as const;

// implement calls tdd, tdd reads codebase-design; the review stages run code-review.
export const SANDBOX_SKILLS = {
  implement: "skills/engineering/implement",
  tdd: "skills/engineering/tdd",
  "code-review": "skills/engineering/code-review",
  "codebase-design": "skills/engineering/codebase-design",
} as const;

// Name → path in mattpocock/skills. Planning + sandbox + attached extras + seed templates.
export const TAKEN_SKILLS: Record<string, string> = {
  ...PLANNING_SKILLS,
  ...SANDBOX_SKILLS,
  prototype: "skills/engineering/prototype",
  research: "skills/engineering/research",
  "diagnosing-bugs": "skills/engineering/diagnosing-bugs",
  wizard: "skills/engineering/wizard",
  "setup-matt-pocock-skills": "skills/engineering/setup-matt-pocock-skills",
};

// Seed templates, under skills/engineering upstream. The last three stay until the old layout stops being written.
export const TEMPLATE_FILES = [
  "setup-matt-pocock-skills/issue-tracker-github.md",
  "setup-matt-pocock-skills/issue-tracker-gitlab.md",
  "setup-matt-pocock-skills/domain.md",
  "setup-matt-pocock-skills/triage-labels.md",
] as const;

// Agent-invoked skills later copied into .afk/skills/ (not installed on the planning machine in this ticket).
export const ATTACHED_SKILLS = [
  "grilling",
  "domain-modeling",
  "prototype",
  "research",
  "codebase-design",
  "diagnosing-bugs",
  "wizard",
] as const;

// Upstream model-invocable skills we do not take, and why. Sync checks every
// invocable skill under skills/engineering and skills/productivity has a place:
// ATTACHED_SKILLS, SANDBOX_SKILLS, PLANNING_SKILLS, or here.
export const NOT_TAKEN: Record<string, string> = {
  "implement-spec": "the platform pipeline is this skill",
  pr: "the platform writes the PR description",
  wayfinder:
    "needs labels, comments, and child issues the platform does not have",
  triage: "needs labels, comments, and child issues the platform does not have",
  "writing-for-agents": "not on the planning main path",
  handoff: "human-invoked; use the native skill",
  retro: "human-invoked; use the native skill",
  "grill-me": "human-invoked; use the native skill",
  "ask-matt": "human-invoked; use the native skill",
  "to-questionnaire": "human-invoked; use the native skill",
  "wait-what": "human-invoked; use the native skill",
  teach: "human-invoked; use the native skill",
  "improve-codebase-architecture": "human-invoked; use the native skill",
};

// Changed files and why. 1:1 with files under skills/local/; tests hold that.
export const ADAPTED: Record<string, string> = {
  "to-spec/SKILL.md":
    "planning machines run /afk-setup, not /setup-matt-pocock-skills",
  "to-tickets/SKILL.md":
    "planning machines run /afk-setup, not /setup-matt-pocock-skills",
};

const filesNamed = (
  tree: Record<string, string>,
  skill: string,
): Record<string, string> => {
  const prefix = `${skill}/`;
  const files: Record<string, string> = {};
  for (const [path, text] of Object.entries(tree))
    if (path.startsWith(prefix)) files[path.slice(prefix.length)] = text;
  return files;
};

/** A skill file: skills/local/ if present, else skills/upstream/, else skills/own/. */
export function skillFile(path: string): string {
  const { upstream, local, own } = readSkillsTree();
  const text = local[path] ?? upstream[path] ?? own[path];
  if (text === undefined) throw new Error(`no skill file ${path}`);
  return text;
}

/** Every file of one skill, local overlaying upstream; own/ for platform-owned skills. */
export function skillFiles(skill: string): Record<string, string> {
  const { upstream, local, own } = readSkillsTree();
  const fromOwn = filesNamed(own, skill);
  if (Object.keys(fromOwn).length > 0) return fromOwn;
  return { ...filesNamed(upstream, skill), ...filesNamed(local, skill) };
}
