import { z } from "zod";
import { editFile } from "./edit-file.ts";
import { readFile } from "./read-file.ts";
import { askUser } from "./ask-user.ts";
import { search, listFiles } from "./search.ts";
import { shell } from "./shell.ts";
import type { Registry, Tool } from "./types.ts";

export function registry(tools: Tool[] = [readFile, search, editFile, shell, listFiles, askUser]): Registry {
  return {
    get: name => tools.find(tool => tool.name === name),
    specs: tools.map(({ name, description, schema }) => {
      const { $schema, ...parameters } = z.toJSONSchema(schema);
      return { type: "function", function: { name, description, parameters } };
    }),
  };
}
