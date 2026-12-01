import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Io, run } from "./index.ts";

let server: Server;
let url: string;
let cwd: string;

beforeEach(async () => {
  cwd = mkdtempSync(join(tmpdir(), "afk-planning-warn-"));
  server = createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    if (req.method === "POST" && req.url === "/specs") {
      res.statusCode = 201;
      res.end(JSON.stringify({ id: 7, displayId: "S-7", warnings: [] }));
    } else {
      res.statusCode = 404;
      res.end(JSON.stringify({ error: "no such project" }));
    }
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => {
  await new Promise<void>((done) => server.close(() => done()));
  rmSync(cwd, { recursive: true, force: true });
});

function io(): Io & { out: string[]; err: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  return {
    out,
    err,
    stdout: (t) => out.push(t),
    stderr: (t) => err.push(t),
    env: { HOME: "/nonexistent-home" },
    cwd,
    readFile: async () => {
      throw new Error("ENOENT");
    },
    readDirectory: async () => [],
  };
}

describe("plat spec create on a machine that is not set up for planning", () => {
  it("still creates the spec and exits 0, and warns about the tracker doc and both skills", async () => {
    const machine = io();
    const code = await run(
      [
        "--api-url",
        url,
        "spec",
        "create",
        "--project",
        "3",
        "--type",
        "feature",
        "--title",
        "Export",
        "--slug",
        "export",
      ],
      machine,
    );
    expect(code).toBe(0);
    expect(machine.out.join("")).toBe("S-7\n参考仓库：无\n");
    const warnings = machine.err.join("");
    expect(warnings).toContain(
      "this repo is not set up for the platform (no .afk/issue-tracker.md): follow `.agents/skills/afk-setup/SKILL.md`",
    );
    expect(warnings).toContain("afk-to-spec");
    expect(warnings).toContain("afk-to-tickets");
    expect(warnings).toContain(".afk/skills/");
    expect(warnings).toContain("not found in this repo");
    expect(warnings).toContain("plat sync");
  });
});
