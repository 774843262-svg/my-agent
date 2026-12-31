import { z } from "zod";
import { defineTool } from "./types.ts";

export const updatePlan = defineTool({
  name: "update_plan",
  description: "Show the user a progress card while you work. Call it before anything else whenever a request takes more than a couple of tool calls, and again whenever a step starts or finishes. Send the whole list each time, with one step in_progress at most. intro is one short sentence that says what you are about to do. Step titles are short phrases the user understands, not tool names.",
  risk: "read",
  schema: z.strictObject({
    intro: z.string().max(200).optional(),
    steps: z.array(z.strictObject({ title: z.string().min(1).max(120), status: z.enum(["pending", "in_progress", "completed"]) })).min(1).max(20),
  }),
  async execute({ steps }) {
    return { content: steps.filter(s => s.status === "completed").length + "/" + steps.length + " done" };
  },
});
