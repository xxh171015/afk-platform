import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PLATFORM_VERSION } from "@afk/shared/platform-version";
import { skillFile } from "@afk/shared/skills-lib";
import { SKILLS_SHA } from "@afk/shared/skills-sha";
import { readTicketFiles } from "@afk/shared/ticket-files";
import { describe, expect, it } from "vitest";
import { readTrackerTarget, renderTrackerDoc } from "./tracker-doc.ts";

const repo = (
  name: string,
  url: string,
  contractPath: string | null = null,
  hostKind: "github" | "gitlab" = "github",
) => ({
  name,
  url,
  defaultBranch: "main",
  contractPath,
  hostKind,
});

const single = {
  id: 3,
  name: "shop",
  repos: [repo("backend", "https://github.com/acme/backend.git")],
};
const several = {
  id: 4,
  name: "shop",
  repos: [
    repo("backend", "https://github.com/acme/backend", "openapi.json"),
    repo("frontend", "https://github.com/acme/frontend"),
  ],
};

describe("renderTrackerDoc", () => {
  it("starts with a version line naming the platform version and the skills SHA", () => {
    const first = renderTrackerDoc(single, "backend").split("\n")[0];
    expect(first).toMatch(
      /^<!-- plat tracker-doc \S+ skills mattpocock\/skills@/,
    );
    expect(first).toContain(` ${PLATFORM_VERSION} skills `);
    expect(first).toContain(`mattpocock/skills@${SKILLS_SHA}`);
  });

  it("opens with the routing table, then the platform part, then the code host part", () => {
    const doc = renderTrackerDoc(single, "backend");
    const routing = doc.indexOf("| A skill says");
    const platform = doc.indexOf("## On the platform (`plat`)");
    const host = doc.indexOf("## On GitHub");
    expect(routing).toBeGreaterThan(0);
    expect(platform).toBeGreaterThan(routing);
    expect(host).toBeGreaterThan(platform);
    expect(doc).toMatch(
      /wayfinder: the map and its tickets\s*\| GitHub\s*\| `gh`/,
    );
  });

  it("fills in the project and the repo", () => {
    const doc = renderTrackerDoc(single, "backend");
    expect(doc).toContain("plat spec create --project 3");
    expect(doc).toContain("`backend` repo");
    expect(doc).not.toContain("{{");
    // a placeholder a formatter split apart is not filled either
    expect(doc).not.toMatch(/\{ \{/);
  });

  it("puts the GitHub seed template in, byte for byte, for a GitHub repo", () => {
    const seed = skillFile("setup-matt-pocock-skills/issue-tracker-github.md");
    expect(renderTrackerDoc(single, "backend")).toContain(seed);
  });

  it("takes the host from what the repo is registered as, not from its address", () => {
    const doc = renderTrackerDoc(
      {
        id: 5,
        name: "shop",
        repos: [
          repo("backend", "https://gitlab.com/acme/backend", null, "github"),
        ],
      },
      "backend",
    );
    expect(doc).toContain("## On GitHub");
    expect(doc).not.toContain("## On GitLab");
  });

  it("puts the GitLab seed template in, and routes to glab, for a GitLab repo", () => {
    const seed = skillFile("setup-matt-pocock-skills/issue-tracker-gitlab.md");
    const doc = renderTrackerDoc(
      {
        id: 5,
        name: "shop",
        repos: [
          repo(
            "backend",
            "https://git.example.org/acme/backend.git",
            null,
            "gitlab",
          ),
        ],
      },
      "backend",
    );
    expect(doc).toContain(seed);
    expect(doc).toMatch(
      /wayfinder: the map and its tickets\s*\| GitLab\s*\| `glab`/,
    );
    expect(doc).not.toContain("issue-tracker-github");
  });

  it("does not put GitHub-only steps in a GitLab project's tracker doc", () => {
    const doc = renderTrackerDoc(
      {
        id: 5,
        name: "shop",
        repos: [
          repo(
            "backend",
            "https://git.example.org/acme/backend.git",
            null,
            "gitlab",
          ),
        ],
      },
      "backend",
    );
    const platform = doc.slice(0, doc.indexOf("## On GitLab"));
    expect(platform).not.toContain(".github/");
    expect(platform).not.toMatch(/`gh`/);
    expect(platform).not.toMatch(/pull request/i);
    expect(platform).toMatch(
      /merge requests treated as requests\s*\|\s*GitLab\s*\|\s*`glab`/,
    );
  });

  it("states the four publishing steps and that confirm is not modify parent", () => {
    const doc = renderTrackerDoc(single, "backend");
    expect(doc).toContain("开工吗");
    expect(doc).toContain("plat spec confirm S-7");
    expect(doc).toContain("~/.afk/planning/S-7/");
    expect(doc).toContain("outside git");
    expect(doc).toMatch(
      /not\*\* what a skill means by "modify a parent issue"/,
    );
    expect(doc).not.toContain("A skill never confirms");
  });

  it("has the planning agent show confirm's local-change list to the person and pick with --send / --keep-local", () => {
    const doc = renderTrackerDoc(single, "backend");
    expect(doc).toContain(
      "show the person the list and ask which\n     files this planning changed; do not guess",
    );
    expect(doc).toContain("`--send <path>`");
    expect(doc).toContain("`--keep-local <path>`");
    expect(doc).not.toContain(
      "(`GLOSSARY.md`, `docs/adr/`, `AGENTS.md` in this repo",
    );
  });

  it("adds the cross-repo rules for several repos with a contract path, and not for one repo", () => {
    const many = renderTrackerDoc(several, "frontend");
    expect(many).toContain("### Several repos");
    expect(many).toContain("backend, frontend");
    expect(many).toContain("(backend)");
    expect(renderTrackerDoc(single, "backend")).not.toContain("Several repos");
    const noContract = renderTrackerDoc(
      {
        ...several,
        repos: several.repos.map((r) => ({ ...r, contractPath: null })),
      },
      "frontend",
    );
    expect(noContract).not.toContain("Several repos");
  });

  it("does not treat a reference repo as making the project multi-repo, and the platform part explains reference repos", () => {
    const doc = renderTrackerDoc(
      {
        id: 3,
        name: "shop",
        repos: [
          repo("backend", "https://github.com/acme/backend.git"),
          {
            ...repo("payments", "https://github.com/acme/payments.git"),
            reference: true,
          },
        ],
      },
      "backend",
    );
    expect(doc).not.toContain("Integration tickets");
    expect(doc).not.toContain("Several repos");
    expect(doc).toMatch(/## On the platform/);
    expect(doc).toContain("--ref");
    expect(doc).toMatch(/reference repo/i);
  });

  it("adds the integration rules for any project of several repos, contract or not", () => {
    const noContract = renderTrackerDoc(
      {
        ...several,
        repos: several.repos.map((r) => ({ ...r, contractPath: null })),
      },
      "frontend",
    );
    expect(noContract).toContain("### Integration tickets");
    expect(noContract).toContain("seed-<repo>");
    expect(renderTrackerDoc(single, "backend")).not.toContain(
      "Integration tickets",
    );
  });

  it("rejects a repo the project does not have, naming the ones it has", () => {
    expect(() => renderTrackerDoc(single, "mobile")).toThrow(/backend/);
  });

  it("platform-only rendering is the platform part plus multi-repo and integration when needed, without routing or host seeds", () => {
    const one = renderTrackerDoc(single, "backend", { platformOnly: true });
    expect(one.split("\n")[0]).toMatch(/^<!-- plat tracker-doc /);
    expect(one).toContain("## On the platform (`plat`)");
    expect(one).toContain("plat spec create --project 3");
    expect(one).not.toContain("| A skill says");
    expect(one).not.toContain("wayfinder: the map");
    expect(one).not.toContain("## On GitHub");
    expect(one).not.toContain(
      skillFile("setup-matt-pocock-skills/issue-tracker-github.md").slice(
        0,
        40,
      ),
    );
    expect(one).not.toContain("Several repos");
    expect(one).not.toContain("Integration tickets");

    const many = renderTrackerDoc(several, "frontend", { platformOnly: true });
    expect(many).toContain("### Several repos");
    expect(many).toContain("### Integration tickets");
    expect(many).not.toContain("| A skill says");
    expect(many).not.toContain("## On GitHub");
  });
});

describe("readTrackerTarget", () => {
  const plat = renderTrackerDoc(single, "backend", { platformOnly: true });
  const github = "# Issue tracker: GitHub\n\nIssues live on GitHub.\n";
  const files = (entries: Record<string, string>) => async (path: string) => {
    const text = entries[path];
    if (text === undefined) throw new Error(`ENOENT ${path}`);
    return text;
  };

  it("prefers .afk/issue-tracker.md over the old path", async () => {
    const target = await readTrackerTarget(
      files({
        ".afk/issue-tracker.md": plat,
        "docs/agents/issue-tracker.md": renderTrackerDoc(
          { ...single, id: 9 },
          "backend",
        ),
      }),
    );
    expect(target).toEqual({
      project: 3,
      repo: "backend",
      path: ".afk/issue-tracker.md",
    });
  });

  it("falls back to the old path when .afk/ is missing", async () => {
    const target = await readTrackerTarget(
      files({
        "docs/agents/issue-tracker.md": renderTrackerDoc(single, "backend"),
      }),
    );
    expect(target).toEqual({
      project: 3,
      repo: "backend",
      path: "docs/agents/issue-tracker.md",
    });
  });

  it("ignores a GitHub tracker with no plat version line and a missing .afk/ file", async () => {
    const target = await readTrackerTarget(
      files({ "docs/agents/issue-tracker.md": github }),
    );
    expect(target).toBeNull();
  });

  it("uses .afk/ when the old path is a GitHub tracker without a plat version line", async () => {
    const target = await readTrackerTarget(
      files({
        ".afk/issue-tracker.md": plat,
        "docs/agents/issue-tracker.md": github,
      }),
    );
    expect(target).toEqual({
      project: 3,
      repo: "backend",
      path: ".afk/issue-tracker.md",
    });
  });
});

describe("the template sources", () => {
  const dir = new URL("../templates/", import.meta.url);

  // Guard: a template written for other skills than the pinned ones fails `pnpm check`.
  it.each(readdirSync(fileURLToPath(dir)))(
    "%s was written for the pinned skills SHA",
    (name) => {
      const first = readFileSync(new URL(name, dir), "utf8").split("\n")[0];
      expect(first).toBe(
        `<!-- tracker-doc template for mattpocock/skills@${SKILLS_SHA} -->`,
      );
    },
  );
});

describe("the ticket file in the platform part", () => {
  it("documents the optional stories field as User Story numbers in the spec", () => {
    const doc = renderTrackerDoc(single, "backend");
    expect(doc).toMatch(/stories:\s*\[1,\s*4\]/);
    expect(doc).toMatch(/stories[\s\S]{0,200}User Story/);
    expect(doc).toMatch(/omit|不写|optional/i);
  });

  // Guard: the example a skill copies must be a file the importer accepts.
  it("is imported by the real ticket file reader", () => {
    const doc = renderTrackerDoc(single, "backend");
    const example = /```markdown\n([\s\S]*?)\n```/.exec(doc)?.[1];
    if (!example) throw new Error("no ticket file example in the document");
    const dependency = example
      .replace(/^title: .*$/m, "title: 契约")
      .replace(/^type: .*$/m, "type: contract")
      .replace(/^blocked_by: .*\n/m, "");
    const result = readTicketFiles(
      [
        { name: "01-contract.md", text: dependency },
        { name: "02-orders.md", text: example },
      ],
      7,
    );
    expect(result).toMatchObject({ ok: true });
  });
});
