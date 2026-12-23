import { contextBridge, ipcRenderer } from "electron";
import type { AgentBridge, StoredEvent } from "../renderer/src/bridge/types.ts";
import type { Reply } from "../main/ipc.ts";

// Kept as a plain list: the preload script must not pull in the validation code.
const methods = [
  "listSessions", "loadSession", "createSession", "pickWorkspace", "send", "cancel", "resolveApproval", "answerQuestion",
  "undo", "listModels", "getSettings", "saveSettings", "saveApiKey", "changeDataDir", "getNotebook", "cancelReminder", "forget",
  "openFile", "getPlugins", "setPlugin", "testServer", "addServer", "removeServer", "saveSkill", "importSkill", "removeSkill", "allowComputer",
] as const satisfies (keyof AgentBridge)[];

const bridge: Record<string, unknown> = {
  subscribe(sessionId: string, listener: (event: StoredEvent) => void) {
    const handle = (_: unknown, id: string, event: StoredEvent) => {
      if (id === sessionId) listener(event);
    };
    ipcRenderer.on("agent:event", handle);
    return () => { ipcRenderer.off("agent:event", handle); };
  },
};
for (const method of methods) {
  bridge[method] = async (...args: unknown[]) => {
    // Trailing optional arguments arrive as undefined, which the checks would count as extra.
    while (args.length && args.at(-1) === undefined) args.pop();
    const reply = await ipcRenderer.invoke("agent:call", method, args) as Reply;
    if (!reply.ok) throw new Error(reply.error);
    return reply.value;
  };
}
contextBridge.exposeInMainWorld("myAgent", bridge);
