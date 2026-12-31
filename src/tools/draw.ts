import { z } from "zod";
import { hash } from "../fs/file-state.ts";
import { save, target } from "./documents.ts";
import { defineTool, failure } from "./types.ts";
import type { Tool } from "./types.ts";

export interface Picture { svg: string; png: Buffer; /** What a look at the result found. */ problems: string[]; facts: string }
/** Paints SVG markup or a drawing script and measures the result. Only the desktop app can do this. */
export type RenderPicture = (input: { width: number; height: number; kind: string; svg?: string | undefined; script?: string | undefined }, signal: AbortSignal) => Promise<Picture | { error: string }>;

/** Drafts with problems go back to the agent this often. After that the user gets the best one, with a note. */
const DRAFTS = 3;
const MAX_BYTES = 30 * 1024 * 1024;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const schema = z.strictObject({
  // The ending is often forgotten or .svg. Both files are saved either way.
  path: z.string().min(1).max(500).transform(path => path.replace(/(\.(png|svg|jpe?g))?$/i, ".png")), kind: z.enum(["illustration", "poster", "icon", "logo", "diagram", "chart", "pattern"]),
  width: z.int().min(64).max(4096), height: z.int().min(64).max(4096),
  design: z.string().trim().min(20).max(3000), svg: z.string().max(400_000).optional(), script: z.string().max(200_000).optional(),
});

/**
 * The model cannot see, and it has no image model. So it writes code, and this tool does the looking:
 * it paints every draft, measures it and sends it back until nothing obvious is wrong.
 */
export function drawTool(render: RenderPicture): Tool {
  const drafts = new Map<string, number>();
  const painted = new Map<string, Picture>();
  const key = (args: object) => hash(Buffer.from(JSON.stringify(args)));
  return defineTool({
    name: "draw",
    description: "Draw a picture with code and save it as .png, with an .svg of the same name beside it. Load the draw skill with use_skill first. design is your plan in words: subject, composition, palette with hex values, light, details. Then give either svg (one complete <svg> element) or script (JavaScript that draws with the art kit, better for scenes and anything repeated). Every draft is painted and measured. If something is wrong you get a list: fix it and call draw again with the complete picture.",
    risk: "write", schema,
    async check(args, ctx) {
      if ((args.svg === undefined) === (args.script === undefined)) return failure("Give either svg or script.");
      const png = target(args.path, [".png"], ctx);
      if ("content" in png) return png;
      const svg = target(args.path.replace(/png$/i, "svg"), [".svg"], ctx);
      if ("content" in svg) return svg;
      const { design: _, path, ...input } = args;
      const picture = await render(input, ctx.signal);
      const draft = (drafts.get(path) ?? 0) + 1;
      if ("error" in picture) return failure(picture.error);
      if (!picture.png.subarray(0, 8).equals(PNG) || picture.png.length > MAX_BYTES || !/^<svg[\s>]/.test(picture.svg) || /<script|<foreignObject|\son\w+\s*=/i.test(picture.svg)) return failure("The picture could not be saved. Draw it again with plain SVG elements.");
      if (picture.problems.length && draft <= DRAFTS) {
        drafts.set(path, draft);
        return failure(`Draft ${draft} was not saved and the user has not seen it. Fix this and call draw again with the complete picture:\n- ${picture.problems.join("\n- ")}\n${picture.facts}`);
      }
      painted.clear();
      painted.set(key(args), picture);
    },
    preview: args => `${args.path}  ${args.width}×${args.height}\n\n${args.design}`,
    async execute(args, ctx) {
      const picture = painted.get(key(args));
      if (!picture) return failure("Draw it again.");
      painted.clear();
      drafts.delete(args.path);
      const saved = save(args.path, [".png"], picture.png, ctx);
      if ("isError" in saved) return saved;
      const source = save(args.path.replace(/png$/i, "svg"), [".svg"], Buffer.from(picture.svg), ctx);
      return { content: [saved.content, source.content, picture.facts, ...(picture.problems.length ? ["Still not right, tell the user:\n- " + picture.problems.join("\n- ")] : []), "The user sees the picture in the conversation."].join("\n") };
    },
  }) as Tool;
}
