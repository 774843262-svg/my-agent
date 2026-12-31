import { existsSync, readdirSync, renameSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { APPROVE_PLAN } from "../agent/modes.ts";
import { hash, snapshot } from "../fs/file-state.ts";
import { guardedPath } from "../security/workspace-guard.ts";
import { deltaProblems, merge, parseDelta, parseTasks, tick, unnumbered } from "../spec/openspec.ts";
import { save } from "./documents.ts";
import { defineTool, failure } from "./types.ts";
import type { Tool, ToolContext } from "./types.ts";

const change = z.string().max(80).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "kebab-case, such as add-dark-mode").refine(name => name !== "archive", "archive is reserved");
const capability = z.string().max(120).regex(/^[a-z0-9]+(-[a-z0-9]+)*(\/[a-z0-9]+(-[a-z0-9]+)*)*$/, "kebab-case, such as user-auth");
const markdown = z.string().trim().min(1).max(60_000);
const taskId = z.string().regex(/^\d+(\.\d+)*$/);

const folder = (name: string) => "openspec/changes/" + name;
const mainPath = (name: string) => `openspec/specs/${name}/spec.md`;

function read(ctx: Pick<ToolContext, "workspaceRoot">, path: string): string | undefined {
  try {
    return snapshot(guardedPath(ctx.workspaceRoot, path)).text;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

function put(ctx: ToolContext, path: string, text: string) {
  const real = guardedPath(ctx.workspaceRoot, path, true);
  // The user has just approved replacing what is there.
  const old = read(ctx, path);
  if (old !== undefined) ctx.fileState.set(real, snapshot(real).digest);
  const result = save(path, [".md", ".yaml"], Buffer.from(text.trimEnd() + "\n"), ctx);
  if ("isError" in result) throw Error(path + ": " + result.content);
}

function capabilities(root: string, path: string, prefix = ""): string[] {
  const dir = guardedPath(root, path);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? capabilities(root, path + "/" + entry.name, prefix + entry.name + "/") : entry.name === "spec.md" && prefix ? [prefix.slice(0, -1)] : []);
}

/** Checks a finished change and works out the merged specs. Throws with a reason the agent can act on. */
function closing(name: string, ctx: Pick<ToolContext, "workspaceRoot">) {
  const tasks = parseTasks(read(ctx, folder(name) + "/tasks.md") ?? "");
  if (!tasks.length) throw Error(`No tasks found in ${folder(name)}/tasks.md. Is the change name right?`);
  const loose = unnumbered(read(ctx, folder(name) + "/tasks.md")!);
  if (loose.length) throw Error("Tasks without a number, give them one: " + loose.join("; "));
  const open = tasks.filter(task => !task.done);
  if (open.length) throw Error("Still open: " + open.map(task => task.id + " " + task.title).join("; "));
  return capabilities(ctx.workspaceRoot, folder(name) + "/specs").map(item => {
    const delta = read(ctx, `${folder(name)}/specs/${item}/spec.md`)!;
    const main = read(ctx, mainPath(item));
    const [problem] = deltaProblems(item, delta, main);
    if (problem) throw Error(problem);
    return { capability: item, delta: parseDelta(delta), created: main === undefined, text: merge(item, main, delta) };
  });
}

/** Spec-driven development: agree on the requirements first, then build, then keep them as the project's specs. */
export function specTools(): Tool[] {
  const propose = defineTool({
    name: "propose_spec",
    description: "Spec-driven development in the OpenSpec format. Hands the user a change to review: proposal (## Why, ## What Changes, ## Capabilities, ## Impact), delta specs, an optional design, and tasks as \"- [ ] 1.1 ...\" lines. Nothing is written until the user approves. Then the files are in openspec/changes/<change>/. Load the openspec skill first. To revise, call it again with everything.",
    risk: "read",
    schema: z.strictObject({
      change, proposal: markdown, specs: z.array(z.strictObject({ capability, content: markdown })).max(12), design: markdown.optional(), tasks: markdown,
      no_behavior_change: z.boolean().optional(),
    }),
    check(args, ctx) {
      const problems: string[] = [];
      for (const title of ["Why", "What Changes"]) if (!new RegExp(`^## ${title}\\s*$`, "mi").test(args.proposal)) problems.push(`proposal needs a "## ${title}" section.`);
      const tasks = parseTasks(args.tasks);
      if (!tasks.length) problems.push('tasks needs lines such as "- [ ] 1.1 Add the button and check that it opens the dialog".');
      const loose = unnumbered(args.tasks);
      if (loose.length) problems.push("Every task starts with a number, these do not: " + loose.join("; "));
      if (new Set(tasks.map(task => task.id)).size < tasks.length) problems.push("Every task needs its own number.");
      if (!args.specs.length && !args.no_behavior_change) problems.push("Give at least one delta spec, or set no_behavior_change when nothing the user can observe changes.");
      if (new Set(args.specs.map(item => item.capability)).size < args.specs.length) problems.push("Put each capability into one delta spec.");
      for (const { capability, content } of args.specs) problems.push(...deltaProblems(capability, content, read(ctx, mainPath(capability))));
      // A spec left over from an earlier version would be merged at the end without the user having seen it.
      const given = new Set(args.specs.map(item => item.capability));
      for (const old of capabilities(ctx.workspaceRoot, folder(args.change) + "/specs")) if (!given.has(old)) problems.push(`${folder(args.change)}/specs/${old}/spec.md is left from an earlier version and would still be merged. Include it, or delete that file first.`);
      return problems.length ? failure("Not shown to the user yet. Fix this first:\n- " + problems.join("\n- ")) : undefined;
    },
    async execute(args, ctx) {
      const files = [
        { path: "proposal.md", text: args.proposal }, ...args.specs.map(item => ({ path: `specs/${item.capability}/spec.md`, text: item.content })),
        ...(args.design ? [{ path: "design.md", text: args.design }] : []), { path: "tasks.md", text: args.tasks },
      ];
      const answer = await ctx.ask?.({ question: "", plan: args.change, pages: files }, ctx.signal);
      if (answer === undefined) return failure("Nobody can review the change here.");
      if (answer !== APPROVE_PLAN) return { content: "Not approved. Revise the change and propose it again. The user says: " + answer };
      const base = folder(args.change);
      put(ctx, base + "/.openspec.yaml", `schema: spec-driven\ncreated: ${new Date().toLocaleDateString("sv-SE")}\n${args.no_behavior_change && !args.specs.length ? "skip_specs: true\n" : ""}`);
      for (const { path, text } of files) put(ctx, `${base}/${path}`, text);
      return { content: `Approved and saved in ${base}/. Now work through tasks.md in order. After each task is done and checked, call update_spec. When all are done, call finish_spec.` };
    },
  });
  const update = defineTool({
    name: "update_spec",
    description: "Ticks tasks of an approved change in its tasks.md, right after each one is done and checked. Returns what is left. With empty lists it only reports.",
    risk: "read",
    schema: z.strictObject({ change, done: z.array(taskId).max(100).default([]), reopen: z.array(taskId).max(100).default([]) }),
    async execute(args, ctx) {
      const path = folder(args.change) + "/tasks.md";
      const text = read(ctx, path);
      if (text === undefined) return failure(`There is no ${path}. Propose the change first.`);
      const known = new Set(parseTasks(text).map(task => task.id));
      const wrong = [...args.done, ...args.reopen].filter(id => !known.has(id));
      if (wrong.length) return failure("No such task: " + wrong.join(", ") + ". Known: " + [...known].join(", "));
      const next = tick(tick(text, args.done, true), args.reopen, false);
      if (next !== text) put(ctx, path, next);
      const tasks = parseTasks(next);
      const open = tasks.filter(task => !task.done);
      return { content: `${tasks.length - open.length}/${tasks.length} done.` + (open.length ? " Next:\n" + open.slice(0, 5).map(task => `- ${task.id} ${task.title}`).join("\n") : " Verify the scenarios, then call finish_spec.") };
    },
  });
  const finish = defineTool({
    name: "finish_spec",
    description: "Closes a change whose tasks are all done: merges its delta specs into openspec/specs/ and moves the change to openspec/changes/archive/. Call it only after checking that the code does what every scenario says.",
    risk: "write", schema: z.strictObject({ change }),
    check(args, ctx) {
      try {
        closing(args.change, ctx);
      } catch (error) {
        return failure((error as Error).message);
      }
    },
    preview: args => `openspec/changes/${args.change}\n\n并入 openspec/specs，然后移到 openspec/changes/archive`,
    async execute(args, ctx) {
      const merged = closing(args.change, ctx);
      const from = guardedPath(ctx.workspaceRoot, folder(args.change), true);
      const archive = `openspec/changes/archive/${new Date().toLocaleDateString("sv-SE")}-${args.change}`;
      const to = guardedPath(ctx.workspaceRoot, archive, true);
      if (existsSync(to)) return failure(archive + " exists already.");
      for (const { capability, text } of merged) put(ctx, mainPath(capability), text);
      mkdirSync(join(to, ".."), { recursive: true });
      renameSync(from, to);
      return { content: [`Moved to ${archive}.`, ...merged.map(({ capability, delta, created }) => `${mainPath(capability)}: ${created ? "new, " : ""}${[["added", delta.added], ["modified", delta.modified], ["removed", delta.removed], ["renamed", delta.renamed]].flatMap(([word, list]) => list!.length ? [list!.length + " " + word] : []).join(", ")}`)].join("\n") };
    },
  });
  return [propose, update, finish] as Tool[];
}
