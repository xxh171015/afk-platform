// Pure: resolved internal-lib files → path→text for the three afk-* planning skills.
// Mechanical transforms only (spec §2.2). Anything else belongs in skills/local/.

export const AFK_PREFIX_SKILLS = [
  "grill-with-docs",
  "to-spec",
  "to-tickets",
] as const;

const PREFIX = new Set<string>(AFK_PREFIX_SKILLS);

function rewriteCommands(text: string): string {
  return text.replace(/\/(grill-with-docs|to-spec|to-tickets)\b/g, "/afk-$1");
}

function prefixDescription(raw: string): string {
  const quote =
    (raw.startsWith('"') && raw.endsWith('"')) ||
    (raw.startsWith("'") && raw.endsWith("'"))
      ? raw[0]
      : "";
  const inner = quote ? raw.slice(1, -1) : raw;
  const withAfk = inner.startsWith("[AFK] ") ? inner : `[AFK] ${inner}`;
  return quote ? `${quote}${withAfk}${quote}` : withAfk;
}

function transformMarkdown(text: string, dest: string): string {
  if (!text.startsWith("---\n")) return rewriteCommands(text);
  const end = text.indexOf("\n---\n", 4);
  if (end === -1) return rewriteCommands(text);
  const front = text.slice(4, end);
  const body = text.slice(end + 5);
  const next = front
    .replace(/^name: .+$/m, `name: ${dest}`)
    .replace(/^description: (.+)$/m, (_, raw: string) => {
      return `description: ${prefixDescription(raw)}`;
    });
  return rewriteCommands(`---\n${next}\n---\n${body}`);
}

function transformYaml(text: string): string {
  const named = text.replace(
    /^(\s*display_name:\s*)("?)([^"\n]+)\2\s*$/m,
    (_, prefix: string, quote: string, name: string) => {
      const next = name.startsWith("AFK ") ? name : `AFK ${name}`;
      return `${prefix}${quote}${next}${quote}`;
    },
  );
  return rewriteCommands(named);
}

function transformFile(rel: string, text: string, dest: string): string {
  if (rel === "LICENSE") return text;
  if (rel === "SKILL.md") return transformMarkdown(text, dest);
  if (rel.endsWith("openai.yaml")) return transformYaml(text);
  return rewriteCommands(text);
}

/** Resolved lib files (`to-spec/SKILL.md` → text) → generated afk-* files. */
export function generateAfkSkills(
  files: Record<string, string>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [path, text] of Object.entries(files)) {
    const slash = path.indexOf("/");
    if (slash < 0) continue;
    const skill = path.slice(0, slash);
    if (!PREFIX.has(skill)) continue;
    const rel = path.slice(slash + 1);
    const dest = `afk-${skill}`;
    out[`${dest}/${rel}`] = transformFile(rel, text, dest);
  }
  return out;
}
