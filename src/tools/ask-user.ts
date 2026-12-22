import { z } from "zod";
import { defineTool, failure } from "./types.ts";

export const askUser = defineTool({
  name: "ask_user",
  description: "Ask for a necessary decision. Offer two to four options when useful.",
  risk: "read",
  schema: z.strictObject({
    question: z.string().min(1), options: z.array(z.string().min(1)).min(2).max(4).optional(),
  }),
  async execute(args, ctx) {
    const answer = await ctx.ask?.(args, ctx.signal);
    return answer === undefined
      ? failure("No interactive terminal. Proceed with stated assumptions.")
      : { content: answer };
  },
});
