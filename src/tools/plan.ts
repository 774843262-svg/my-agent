import { z } from "zod";
import { defineTool } from "./types.ts";

export const updatePlan = defineTool({
  name: "update_plan",
  description: "Show the user your plan as a checklist. Call it at the start of any task with three or more steps, and again whenever a step starts or finishes. Send the whole list each time, with one step in_progress at most.",
  risk: "read",
  schema: z.strictObject({
    steps: z.array(z.strictObject({ title: z.string().min(1).max(120), status: z.enum(["pending", "in_progress", "completed"]) })).min(1).max(20),
  }),
  async execute({ steps }) {
    return { content: steps.filter(s => s.status === "completed").length + "/" + steps.length + " done" };
  },
});
