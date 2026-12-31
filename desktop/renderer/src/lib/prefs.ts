/** 用户可以调的习惯。范围和默认值只写在这里，主进程和界面都用它。 */
export interface Prefs {
  uiSize: number; replySize: number; /** 代码、命令输出和终端。 */ codeSize: number;
  wrapCode: boolean; /** 对话更宽，适合大屏幕和表格。 */ wide: boolean; /** 少一些动画。 */ calm: boolean;
  /** enter：回车发送。mod：⌘ 加回车发送，回车换行。 */
  sendWith: "enter" | "mod";
  /** 做完的步骤收成一行。 */
  foldSteps: boolean;
  /** 每次对话都要 agent 遵守的话。 */
  instructions: string;
  notifyDone: boolean; notifyAsk: boolean; sound: boolean;
}
export const DEFAULTS: Prefs = {
  uiSize: 14, replySize: 14, codeSize: 13, wrapCode: false, wide: false, calm: false, sendWith: "enter", foldSteps: true, instructions: "", notifyDone: true, notifyAsk: true, sound: true,
};
export const SIZES = { uiSize: [12, 18], replySize: [12, 24], codeSize: [10, 22] } as const;
export const MAX_INSTRUCTIONS = 4000;
