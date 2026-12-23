import { z } from "zod";
import { skillFile, skillFiles } from "../skills/store.ts";
import type { Skill } from "../skills/store.ts";
import { defineTool, failure } from "./types.ts";

export function useSkill(skills: Skill[]) {
  return defineTool({
    name: "use_skill",
    description: "Load the instructions of one of the skills listed in the system prompt, then follow them. file reads one of the skill's extra files instead.",
    risk: "read",
    schema: z.strictObject({ name: z.string().max(64), file: z.string().max(300).optional() }),
    async execute({ name, file }) {
      const skill = skills.find(item => item.name === name);
      if (!skill) return failure("No such skill. Available: " + skills.map(item => item.name).join(", "));
      if (file) return { content: skillFile(skill, file) };
      const files = skillFiles(skill);
      return { content: skill.body + (files.length ? "\n\nExtra files: " + files.join(", ") : "") };
    },
  });
}
