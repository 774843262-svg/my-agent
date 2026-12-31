import { z } from "zod";
import { editFile } from "./edit-file.ts";
import { readFile } from "./read-file.ts";
import { askUser } from "./ask-user.ts";
import { search, listFiles } from "./search.ts";
import { shell } from "./shell.ts";
import { updatePlan } from "./plan.ts";
import type { Registry, Tool } from "./types.ts";

export const coreTools: Tool[] = [readFile, search, editFile, shell, listFiles, askUser, updatePlan];

export function registry(tools: Tool[] = coreTools): Registry {
  return {
    get: name => tools.find(tool => tool.name === name),
    specs: tools.map(({ name, description, schema, parameters: given }) => {
      if (given) return { type: "function", function: { name, description, parameters: given } };
      const { $schema, ...parameters } = z.toJSONSchema(schema, { io: "input" });
      return { type: "function", function: { name, description, parameters } };
    }),
  };
}
