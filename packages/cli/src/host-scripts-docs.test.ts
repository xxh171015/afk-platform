import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));

describe("host-script documentation", () => {
  it("tells agents how host scripts must be written and classified", () => {
    const agents = readFileSync(join(repoRoot, "AGENTS.md"), "utf8");
    expect(agents).toMatch(/^## 宿主机脚本$/m);
    expect(agents).toContain("scripts/up.sh");
    expect(agents).toContain("scripts/restart.sh");
    expect(agents).toContain("scripts/canary.sh");
    expect(agents).toContain("scripts/drill.sh");
    expect(agents).toContain("scripts/check-sandbox-image.sh");
    expect(agents).toContain("scripts/verify-sandbox-image.sh");
    expect(agents).toContain("bash 3.2");
    expect(agents).toContain("BSD");
    expect(agents).toContain("scripts/check-portability.sh");
    expect(agents).toContain("# portable:");
  });

  it("says to rebuild the image then manually run check-portability.sh", () => {
    const manual = readFileSync(
      join(repoRoot, "docs/operations-manual.md"),
      "utf8",
    );
    expect(manual).toContain("scripts/check-sandbox-image.sh");
    expect(manual).toContain("portability");
    expect(manual).toContain("scripts/check-portability.sh");
    expect(manual).toMatch(/兼容重跑/);
    expect(manual).toMatch(/小需求/);
  });

  it("tells a person how to leave a planning repo on this machine", () => {
    const manual = readFileSync(
      join(repoRoot, "docs/operations-manual.md"),
      "utf8",
    );
    expect(manual).toMatch(/^### 1\.6 退出$/m);
    expect(manual).toContain("plat leave");
    expect(manual).toContain("--yes");
    expect(manual).toContain("removed");
    expect(manual).toContain("查不到");
  });

  it("uses the new command names and .afk/ layout, two command families, and does not tell people to publish with unprefixed planning commands", () => {
    const manual = readFileSync(
      join(repoRoot, "docs/operations-manual.md"),
      "utf8",
    );
    const readme = readFileSync(join(repoRoot, "README.md"), "utf8");
    const claude = readFileSync(join(repoRoot, "CLAUDE.md"), "utf8");
    const setup = readme.slice(
      readme.indexOf("**Setting a project up**"),
      readme.indexOf("**A first spec**"),
    );
    const section12 = manual.slice(
      manual.indexOf("### 1.2"),
      manual.indexOf("### 1.3"),
    );
    const section13 = manual.slice(
      manual.indexOf("### 1.3"),
      manual.indexOf("### 1.4"),
    );
    const section14 = manual.slice(
      manual.indexOf("### 1.4"),
      manual.indexOf("### 1.5"),
    );
    const section2 = manual.slice(
      manual.indexOf("## 2. 场景 A"),
      manual.indexOf("## 3. 场景 B"),
    );
    const section9 = manual.slice(
      manual.indexOf("## 9."),
      manual.indexOf("## 附录"),
    );
    const localSkills = claude.slice(
      claude.indexOf("## 本机用哪份 skill"),
      claude.indexOf("## 本机平台栈"),
    );

    for (const text of [section12, section2]) {
      expect(text).toContain("/afk-grill-with-docs");
      expect(text).toContain("/afk-to-spec");
      expect(text).toContain("/afk-to-tickets");
    }
    expect(section12).not.toContain("run the afk-setup skill");
    expect(section12).toContain("/afk-plat");
    expect(section12).toMatch(/原生/);
    expect(section12).toContain("plat leave");
    expect(section12).toContain("plat sync");
    expect(section12).toContain("plat setup");
    expect(section12).toMatch(/由人/);
    expect(section12).toContain("~/.afk");
    expect(section12).toContain(".afk/");
    expect(section12).toMatch(/不是一回事|不是同一个/);
    expect(section13).toContain("AGENTS.md");
    expect(section13).not.toMatch(/无人值守运行/);
    expect(section13).toMatch(/怎么跑测试/);
    expect(section14).toContain(".afk/issue-tracker.md");
    expect(section14).not.toContain("docs/agents/issue-tracker.md");
    expect(section2).toContain("/afk-grill-with-docs");
    expect(section9).toContain("skills/upstream/");
    expect(section9).toContain("skills/local/");
    expect(section9).toContain("skills/own/");
    expect(manual).not.toContain("不要装 `setup-matt-pocock-skills` 来跑");
    expect(setup).toContain("/afk-setup");
    expect(setup).toContain(".afk/");
    expect(setup).toContain("/afk-grill-with-docs");
    expect(localSkills).toContain("skills/upstream/");
    expect(localSkills).toContain("skills/local/");
    expect(localSkills).toContain("skills/own/");

    const stripAfk = (text: string) =>
      text
        .replaceAll("/afk-grill-with-docs", "")
        .replaceAll("/afk-to-spec", "")
        .replaceAll("/afk-to-tickets", "");
    for (const [name, text] of [
      ["1.2", section12],
      ["1.3", section13],
      ["1.4", section14],
      ["2", section2],
      ["README setup", setup],
    ] as const) {
      const hits = [
        ...stripAfk(text).matchAll(/\/(grill-with-docs|to-spec|to-tickets)\b/g),
      ];
      for (const hit of hits) {
        const at = hit.index ?? 0;
        const around = stripAfk(text).slice(Math.max(0, at - 80), at + 40);
        expect(
          /原生|\bnative\b/i.test(around),
          `${name} still tells people to use ${hit[0]} to publish (${around})`,
        ).toBe(true);
      }
    }
  });

  it("explains the morning digest hints for stale and closed pull requests", () => {
    const manual = readFileSync(
      join(repoRoot, "docs/operations-manual.md"),
      "utf8",
    );
    expect(manual).toContain("已等 N 天，合并或取消");
    expect(manual).toContain("PR 已全部关闭，可以取消需求");
  });
});
