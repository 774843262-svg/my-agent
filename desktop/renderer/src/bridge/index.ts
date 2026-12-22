import type { AgentBridge } from "./types";

declare global {
  interface Window { myAgent?: AgentBridge }
}

// 桌面应用由 preload 提供真实内核；假数据只打进测试和预览版本。
export async function connect(): Promise<AgentBridge> {
  if (import.meta.env.MODE === "mock") return (await import("./mock")).createMockBridge();
  if (!window.myAgent) throw new Error("请从桌面应用打开");
  return window.myAgent;
}
