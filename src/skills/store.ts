import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, sep } from "node:path";
import { z } from "zod";
import { atomicWrite } from "../fs/atomic-write.ts";

/** One folder with a SKILL.md, as described at agentskills.io. */
export interface Skill {
  name: string;
  /** The first heading, for people. */
  title: string;
  description: string;
  body: string;
  dir: string;
  workflow: boolean;
  builtin: boolean;
  /** Only for when the user names it, not when a task looks similar. */
  manual: boolean;
  /** Set for skills that others wrote. Their text is kept as published. */
  source?: Source;
}

const source = z.strictObject({
  origin: z.enum(["official", "open"]), by: z.string(), license: z.string(), url: z.url(),
  /** What people see in the Chinese interface. The model gets the original description. */
  title: z.string(), description: z.string(),
});
export type Source = z.infer<typeof source>;

export const skillName = z.string().max(64).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
const MAX = 200 * 1024;
const MAX_TOTAL = 20 * 1024 * 1024;

const builtinDir = () => [join(import.meta.dirname, "skills"), join(import.meta.dirname, "builtin")].find(existsSync);
const userDir = (dataDir: string) => join(dataDir, "skills");

function plain(value: string) {
  if (/^".*"$/s.test(value)) {
    try {
      return String(JSON.parse(value));
    } catch {
      // Not written the JSON way: only drop the quotes.
    }
  }
  return value.replace(/^(["'])(.*)\1$/, "$2");
}

/** Reads the few front matter fields skills use: plain, quoted and folded text. */
function fields(yaml: string) {
  const out: Record<string, string> = {};
  const lines = yaml.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const match = /^([\w-]+):\s*(.*)$/.exec(lines[i]!);
    if (!match) continue;
    let value = match[2]!.trim();
    const more = [];
    while (/^\s+\S/.test(lines[i + 1] ?? "")) more.push(lines[++i]!.trim());
    if (/^[>|][+-]?$/.test(value)) value = more.join(value.startsWith("|") ? "\n" : " ");
    else if (value && more.length) value += " " + more.join(" ");
    else if (more.length) for (const line of more) {
      const inner = /^([\w-]+):\s*(.*)$/.exec(line);
      if (inner) out[match[1] + "." + inner[1]] = inner[2]!.replace(/^(["'])(.*)\1$/, "$2");
    }
    out[match[1]!] = plain(value);
  }
  return out;
}

export function parseSkill(text: string, dir: string, builtin = false): Skill {
  const match = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!match) throw Error("SKILL.md 开头要有 --- 包住的 name 和 description");
  const meta = fields(match[1]!.replaceAll("\r\n", "\n"));
  const name = skillName.safeParse(meta.name);
  if (!name.success) throw Error("技能的 name 只能用小写字母、数字和连字符");
  const description = meta.description?.trim().slice(0, 1024);
  if (!description) throw Error("技能缺少 description");
  const body = match[2]!.trim();
  return { name: name.data, title: /^#\s+(.+)$/m.exec(body)?.[1]?.trim() ?? name.data, description, body, dir, workflow: meta["metadata.kind"] === "workflow", manual: meta["disable-model-invocation"] === "true", builtin };
}

function load(root: string | undefined, builtin: boolean): Skill[] {
  if (!root || !existsSync(root)) return [];
  const skills = [];
  for (const entry of readdirSync(root).sort()) {
    const file = join(root, entry, "SKILL.md");
    try {
      if (statSync(file).size > MAX) continue;
      const skill = parseSkill(readFileSync(file, "utf8"), join(root, entry), builtin);
      const about = join(root, entry, "source.json");
      // Only the skills that ship with the app may say where they come from.
      skills.push(builtin && existsSync(about) ? { ...skill, source: source.parse(JSON.parse(readFileSync(about, "utf8"))) } : skill);
    } catch {
      // Not a skill, or a broken one.
    }
  }
  return skills;
}

/** The user's own skill replaces a built-in one of the same name. Projects cannot bring skills: their text would count as instructions. */
export function listSkills(dataDir: string): Skill[] {
  const all = new Map<string, Skill>();
  for (const skill of [...load(builtinDir(), true), ...load(userDir(dataDir), false)]) all.set(skill.name, skill);
  return [...all.values()];
}

function place(dataDir: string, name: string, fill: (dir: string) => void) {
  const root = userDir(dataDir);
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const target = join(root, skillName.parse(name));
  if (existsSync(target)) throw Error("已经有同名的技能：" + name);
  const temp = mkdtempSync(join(root, ".new-"));
  try {
    fill(temp);
    renameSync(temp, target);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

export function createSkill(dataDir: string, { name, description, body }: { name: string; description: string; body: string }) {
  const text = "---\nname: " + name + "\ndescription: " + JSON.stringify(description.replace(/\s+/g, " ").trim()) + "\n---\n\n" + body.trim() + "\n";
  if (Buffer.byteLength(text) > MAX) throw Error("技能说明超过 200 KB");
  parseSkill(text, "");
  place(dataDir, name, dir => writeFileSync(join(dir, "SKILL.md"), text, { mode: 0o600 }));
}

/** Rewrites the text of a skill the user made or imported. Its other files stay. */
export function updateSkill(dataDir: string, { name, description, body }: { name: string; description: string; body: string }) {
  const file = join(userSkillDir(dataDir, name), "SKILL.md");
  const old = parseSkill(readFileSync(file, "utf8"), "");
  const text = "---\nname: " + name + "\ndescription: " + JSON.stringify(description.replace(/\s+/g, " ").trim())
    + (old.workflow ? "\nmetadata:\n  kind: workflow" : "") + "\n---\n\n" + body.trim() + "\n";
  if (Buffer.byteLength(text) > MAX) throw Error("技能说明超过 200 KB");
  parseSkill(text, "");
  atomicWrite(file, Buffer.from(text), 0o600, () => {});
}

/** Copies a skill folder the user picked, either the folder itself or its SKILL.md. */
export function importSkill(dataDir: string, path: string) {
  const dir = realpathSync.native(basename(path) === "SKILL.md" ? dirname(path) : path);
  const file = join(dir, "SKILL.md");
  if (!existsSync(file)) throw Error("这个文件夹里没有 SKILL.md");
  const info = lstatSync(file);
  if (!info.isFile()) throw Error("SKILL.md 要是普通文件，不能是替身或链接");
  if (info.size > MAX) throw Error("SKILL.md 超过 200 KB");
  const { name } = parseSkill(readFileSync(file, "utf8"), dir);
  let total = 0;
  place(dataDir, name, temp => cpSync(dir, temp, {
    recursive: true,
    filter(source) {
      const stat = lstatSync(source);
      if (stat.isSymbolicLink() || source !== dir && basename(source).startsWith(".")) return false;
      total += stat.isFile() ? stat.size : 0;
      if (total > MAX_TOTAL) throw Error("技能文件夹超过 20 MB");
      return true;
    },
  }));
  return name;
}

export function userSkillDir(dataDir: string, name: string) {
  return join(userDir(dataDir), skillName.parse(name));
}

/** A text file that belongs to a skill. */
export function skillFile(skill: Skill, file: string) {
  const root = realpathSync.native(skill.dir);
  const path = realpathSync.native(join(root, file));
  if (!path.startsWith(root + sep) || !statSync(path).isFile() || statSync(path).size > MAX) throw Error("Not available");
  return readFileSync(path, "utf8");
}

export function skillFiles(skill: Skill) {
  return readdirSync(skill.dir, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile() && !["SKILL.md", "LICENSE.txt", "source.json"].includes(entry.name))
    .map(entry => relative(skill.dir, join(entry.parentPath, entry.name))).filter(path => !path.split(sep).some(part => part.startsWith("."))).slice(0, 50);
}
