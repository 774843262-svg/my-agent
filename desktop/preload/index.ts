import { contextBridge, ipcRenderer, webUtils } from "electron";
import type { AgentBridge, AppEvent, StoredEvent } from "../renderer/src/bridge/types.ts";
import type { Reply } from "../main/ipc.ts";

// Kept as a plain list: the preload script must not pull in the validation code.
const methods = [
  "listSessions", "loadSession", "createSession", "renameSession", "pinSession", "deleteSession", "getContext", "compactSession", "showProject", "setMode", "loadBranch", "stopBranch", "askSide", "queueMessages", "runCode", "stopCode", "openTerminal", "restartTerminal", "closeTerminal", "placeTerminal", "terminalSelection", "exportSession", "sendFeedback", "pickWorkspace", "send", "cancel", "resolveApproval", "answerQuestion",
  "undo", "listModels", "getSettings", "saveSettings", "pickAvatar", "saveApiKey", "changeDataDir", "getNotebook", "cancelReminder", "forget",
  "readPicture", "peekMasked", "revealMasked", "trustOrigin", "improvePrompt", "openFile", "getPlugins", "setPlugin", "testServer", "addServer", "removeServer", "readSkill", "saveSkill", "importSkill", "removeSkill", "allowComputer",
  "getBuddy", "openBuddy", "saveBuddyTask", "changeBuddyTask", "setBuddyCheckIn", "seeBuddy", "getBrowser", "browse", "placeBrowser", "clearBrowser",
] as const satisfies (keyof AgentBridge)[];

const bridge: Record<string, unknown> = {
  subscribe(sessionId: string, listener: (event: StoredEvent) => void) {
    const handle = (_: unknown, id: string, event: StoredEvent) => {
      if (id === sessionId) listener(event);
    };
    ipcRenderer.on("agent:event", handle);
    return () => { ipcRenderer.off("agent:event", handle); };
  },
  watch(listener: (event: AppEvent) => void) {
    const handle = (_: unknown, event: AppEvent) => listener(event);
    ipcRenderer.on("agent:app", handle);
    return () => { ipcRenderer.off("agent:app", handle); };
  },
};
async function call(method: string, args: unknown[]) {
  // Trailing optional arguments arrive as undefined, which the checks would count as extra.
  while (args.length && args.at(-1) === undefined) args.pop();
  const reply = await ipcRenderer.invoke("agent:call", method, args) as Reply;
  if (!reply.ok) throw new Error(reply.error);
  return reply.value;
}
for (const method of methods) bridge[method] = (...args: unknown[]) => call(method, args);
// Only files the user really dropped have a path. Anything the page made up does not.
bridge.attach = async (workspace: string, files?: File[]) => {
  const paths = files?.map(file => webUtils.getPathForFile(file));
  if (paths?.some(path => !path)) throw new Error("拿不到这个文件的位置，请先存到磁盘再拖进来。");
  return call("attach", [workspace, paths]);
};
contextBridge.exposeInMainWorld("myAgent", bridge);
