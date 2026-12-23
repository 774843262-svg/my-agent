import { z } from "zod";
import { defineTool } from "./types.ts";

export const updatePlan = defineTool({
  name: "update_plan",
  description: "Show the user your plan as a checklist. Call it at the start of any task with three or more steps, and again whenever a step starts or finishes. Send the whole list each time, with one step doing at most. Status is todo, doing or done.",
  risk: "read",
  schema: z.strictObject({
    steps: z.array(z.strictObject({ title: z.string().min(1).max(120), status: z.enum(["todo", "doing", "done"]) })).min(1).max(20),
  }),
  async execute({ steps }) {
    return { content: steps.filter(s => s.status === "done").length + "/" + steps.length + " done" };
  },
});
