import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { catalog } from "../../src/mcp/catalog.ts";
import { checkFolders, editServer, readServers } from "../../src/mcp/config.ts";
import { connectServers } from "../../src/mcp/connect.ts";
import { toolCache } from "../../src/mcp/tool-cache.ts";
import { features, pluginState } from "../../src/plugins/state.ts";
import { createSkill, importSkill, listSkills, skillFiles, updateSkill, userSkillDir } from "../../src/skills/store.ts";
import { computerAllowed } from "../../src/tools/computer.ts";
import type { AgentBridge } from "../renderer/src/bridge/types.ts";

export interface PluginOptions {
  dataDir(): string;
  /** Moves a folder to the Trash. */
  trash(path: string): Promise<void>;
  pickSkill(): Promise<string | undefined>;
  /** Asks outside the page before an address that is not in the catalog is added. */
  confirmServer(url: string): Promise<boolean>;
  fetch?: typeof globalThis.fetch;
}

type Methods = Pick<Required<AgentBridge>, "getPlugins" | "setPlugin" | "testServer" | "addServer" | "removeServer" | "readSkill" | "saveSkill" | "importSkill" | "removeSkill" | "allowComputer">;

/** What the page shows of a tool. The text comes from the service. */
const brief = ({ name, description }: { name: string; description?: string | undefined }) => ({ name: name.slice(0, 100), description: (description ?? "").replace(/\s+/g, " ").trim().slice(0, 400) });

/** Everything the plugin page does. Changes apply to tasks opened afterwards. */
export function createPlugins({ dataDir, trash, pickSkill, confirmServer, fetch }: PluginOptions): Methods {
  return {
    async getPlugins() {
      const dir = dataDir();
      const { on } = pluginState(dir);
      const servers = readServers(dir);
      const cache = toolCache(dir);
      const known = (tools: { name: string; description?: string | undefined }[] | undefined) => tools && { tools: tools.map(brief) };
      const allowed = !on("computer") || await computerAllowed();
      return {
        features: features.map(id => ({ id, on: on(id), ready: id === "computer" ? allowed : id === "code" ? existsSync(join(dir, "python/pandas")) : true })),
        skills: listSkills(dir).map(({ name, title, description, workflow, builtin, source }) => ({
          name, title: source?.title ?? title, description: source?.description ?? description, workflow, builtin, on: on("skill:" + name), origin: source?.origin ?? (builtin ? "own" : "mine"),
          ...(source && { source: { by: source.by, license: source.license, url: source.url } }),
        })),
        servers: Object.entries(servers).map(([name, config]) => ({ name, on: !config.disabled, ...("url" in config ? { url: config.url, known: catalog.some(item => item.name === name && item.url === config.url), ...known(cache.get(name, config.url)) } : { command: [config.command, ...config.args].join(" ") }) })),
        catalog: catalog.filter(({ name }) => !servers[name]).map(({ name, url }) => ({ name, url })),
      };
    },
    async setPlugin(kind, name, on) {
      if (kind === "server") {
        editServer(dataDir(), name, entry => {
          if (!entry) throw Error("找不到这个连接");
          const { disabled: _, ...rest } = entry;
          return on ? rest : { disabled: true, ...rest };
        });
      } else pluginState(dataDir()).set(kind === "skill" ? "skill:" + name : name, on);
    },
    async testServer(name) {
      const config = readServers(dataDir())[name];
      if (!config) throw Error("找不到这个连接");
      // An empty folder stands in for the project.
      const root = mkdtempSync(join(realpathSync.native(tmpdir()), "my-agent-test-"));
      const cache = toolCache(dataDir());
      try {
        const [server] = await connectServers(checkFolders({ [name]: config }), root, value => value, { cache: { get: () => undefined, set: cache.set }, ...(fetch && { fetch }) });
        await server!.close();
        if (server!.error) throw Error(server!.error.slice(0, 500));
        return server!.tools.map(({ name, description }) => brief({ name: name.replace(/^mcp__.+?__/, ""), description }));
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
    async addServer(name, url) {
      if (readServers(dataDir())[name]) throw Error("已经有同名的连接：" + name);
      const known = catalog.some(item => item.name === name && item.url === url);
      if (!known && !await confirmServer(url)) return false;
      editServer(dataDir(), name, entry => {
        if (entry) throw Error("已经有同名的连接：" + name);
        return { url };
      });
      return true;
    },
    async removeServer(name) {
      editServer(dataDir(), name, () => undefined);
    },
    async readSkill(name) {
      const skill = listSkills(dataDir()).find(item => item.name === name);
      if (!skill) throw Error("找不到这个技能");
      return { description: skill.description, body: skill.body, files: skillFiles(skill) };
    },
    async saveSkill(skill, replace) {
      (replace ? updateSkill : createSkill)(dataDir(), skill);
    },
    async importSkill() {
      const path = await pickSkill();
      if (!path) return false;
      importSkill(dataDir(), path);
      return true;
    },
    async removeSkill(name) {
      await trash(userSkillDir(dataDir(), name));
    },
    allowComputer: () => computerAllowed(true),
  };
}
