import { describe, expect, it } from "vitest";
import {
  isHistoricalSeed,
  isHistoricalSkill,
  OLD_SEED_PATHS,
  OLD_SKILL_NAMES,
} from "./old-layout.ts";
import {
  lastWrittenDomainSeed,
  lastWrittenOldSkillFiles,
} from "./old-layout-history.ts";
import { packageSkillFiles } from "./skills-install.ts";

describe("the historical version table", () => {
  it("records the content plat currently writes for each old skill and seed", () => {
    for (const name of OLD_SKILL_NAMES) {
      expect(
        isHistoricalSkill(name, lastWrittenOldSkillFiles(name)),
        name,
      ).toBe(true);
    }
    expect(isHistoricalSeed(OLD_SEED_PATHS[0], lastWrittenDomainSeed())).toBe(
      true,
    );
    expect(
      isHistoricalSkill("to-tickets", packageSkillFiles("to-tickets")),
    ).toBe(false);
  });
});
