import { contextBridge, ipcRenderer } from "electron";

const listen = (channel: string) => (listener: (value: string) => void) => { ipcRenderer.on("terminal:" + channel, (_, value: string) => listener(value)); };

contextBridge.exposeInMainWorld("terminal", {
  input: (data: string) => ipcRenderer.send("terminal:input", data),
  size: (cols: number, rows: number) => ipcRenderer.send("terminal:size", cols, rows),
  ready: () => ipcRenderer.send("terminal:ready"),
  selection: (text: string) => ipcRenderer.send("terminal:selection", text),
  onData: listen("data"), onReset: listen("reset"), onPaste: listen("paste"), onSelect: listen("select"),
});
