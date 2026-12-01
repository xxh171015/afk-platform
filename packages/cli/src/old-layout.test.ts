import { skillFile } from "@afk/shared/skills-lib";
import { describe, expect, it } from "vitest";
import {
  isHistoricalSeed,
  isHistoricalSkill,
  OLD_SEED_PATHS,
  OLD_SKILL_NAMES,
} from "./old-layout.ts";
import { packageSkillFiles } from "./skills-install.ts";

describe("the historical version table", () => {
  it("records the content plat currently writes for each old skill and seed", () => {
    for (const name of OLD_SKILL_NAMES) {
      expect(isHistoricalSkill(name, packageSkillFiles(name)), name).toBe(true);
    }
    expect(
      isHistoricalSeed(
        OLD_SEED_PATHS[0],
        skillFile("setup-matt-pocock-skills/domain.md"),
      ),
    ).toBe(true);
    expect(
      isHistoricalSeed(
        OLD_SEED_PATHS[1],
        skillFile("setup-matt-pocock-skills/triage-labels.md"),
      ),
    ).toBe(true);
  });
});
