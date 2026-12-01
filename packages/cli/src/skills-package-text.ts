import { PLANNING_SKILLS, skillFiles } from "@afk/shared/skills-lib";

// The platform's skills package (afk-setup and the planning skills), every file by its path under the skill name,
// such as "to-spec/SKILL.md". Resolved from the skills lib (local overlaying upstream, plus own/afk-setup). A module
// of its own so that the plat the platform hands out (packages/api/src/cli/cli-bundle.ts) carries the files inside it:
// plat writes the skills from itself, and nothing on the planning machine fetches them from anywhere else.
export const readSkillsPackage = (): Record<string, string> => {
  const files: Record<string, string> = {};
  for (const name of [...Object.keys(PLANNING_SKILLS), "afk-setup"]) {
    for (const [rel, text] of Object.entries(skillFiles(name)))
      files[`${name}/${rel}`] = text;
  }
  return files;
};
