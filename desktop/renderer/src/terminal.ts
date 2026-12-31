import { FitAddon } from "@xterm/addon-fit";
import { Terminal, type ITheme } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import "./styles/terminal.css";

interface TerminalBridge {
  input(data: string): void;
  size(cols: number, rows: number): void;
  ready(): void;
  selection(text: string): void;
  onData(listener: (value: string) => void): void;
  onReset(listener: (value: string) => void): void;
  onPaste(listener: (value: string) => void): void;
  onSelect(listener: () => void): void;
  onFont(listener: (size: number) => void): void;
}
const bridge = (globalThis as unknown as { terminal: TerminalBridge }).terminal;

const LIGHT: ITheme = {
  background: "#FBFCFE", foreground: "#1B2230", cursor: "#2B7BFF", selectionBackground: "#BFD8FF",
  black: "#1B2230", red: "#C5362F", green: "#1B7F4B", yellow: "#94650A", blue: "#1F5FD0", magenta: "#8A3FC0", cyan: "#0F7A8C", white: "#5F6B7E",
  brightBlack: "#7A869A", brightRed: "#D9483F", brightGreen: "#23975B", brightYellow: "#AD780F", brightBlue: "#2B7BFF", brightMagenta: "#A055D6", brightCyan: "#1592A6", brightWhite: "#1B2230",
};
const DARK: ITheme = {
  background: "#12151B", foreground: "#DDE3EC", cursor: "#6BA4FF", selectionBackground: "#2C4B7C",
  black: "#2A303B", red: "#F27A72", green: "#5FCB92", yellow: "#E2B45C", blue: "#6BA4FF", magenta: "#C796F2", cyan: "#5CC7D8", white: "#C9D1DD",
  brightBlack: "#7A869A", brightRed: "#FF938B", brightGreen: "#7CDDA9", brightYellow: "#F0C777", brightBlue: "#8BB8FF", brightMagenta: "#D8B0FA", brightCyan: "#7ADAE9", brightWhite: "#F3F6FA",
};
const dark = matchMedia("(prefers-color-scheme: dark)");
const term = new Terminal({
  fontFamily: "SF Mono, Menlo, PingFang SC, monospace", fontSize: 12.5, lineHeight: 1.25, scrollback: 5000, cursorBlink: true, macOptionIsMeta: true,
  theme: dark.matches ? DARK : LIGHT,
});
dark.addEventListener("change", () => { term.options.theme = dark.matches ? DARK : LIGHT; });
const fit = new FitAddon();
term.loadAddon(fit);
term.open(document.getElementById("terminal")!);

/** 重放以前的输出时，里面的查询会让终端自动回话。那些话不能当成用户打的字送进 shell。 */
let replaying = 0;
/** 每换一个 shell 加一。 */
let shell = 0;
term.onData((data) => { if (!replaying) bridge.input(data); });
term.onResize(({ cols, rows }) => bridge.size(cols, rows));
new ResizeObserver(() => { if (innerWidth > 40 && innerHeight > 30) fit.fit(); }).observe(document.body);
fit.fit();
bridge.size(term.cols, term.rows);

bridge.onData((data) => term.write(data));
bridge.onReset((past) => {
  shell++;
  replaying++;
  term.reset();
  term.write(past, () => { replaying--; });
  term.focus();
});
bridge.onFont((size) => { term.options.fontSize = size - 0.5; fit.fit(); });
bridge.onSelect(() => bridge.selection(term.getSelection()));

/** 有了“整段粘贴”的标记，多行也只是停在提示符后面，等用户按回车。shell 刚打开时要等它准备好。 */
bridge.onPaste(async (text) => {
  const mine = shell;
  for (let i = 0; i < 60 && mine === shell && !term.modes.bracketedPasteMode; i++) await new Promise((done) => setTimeout(done, 100));
  // 等的时候换到了别的项目，就不能放进那边。
  if (mine !== shell) return;
  if (!term.modes.bracketedPasteMode && text.includes("\n")) {
    term.write("\r\n\x1b[33m这段有好几行，现在放进去会直接执行，所以没有放。等当前程序结束后再试。\x1b[0m\r\n");
    return;
  }
  term.paste(text);
  term.focus();
});
window.addEventListener("focus", () => term.focus());
bridge.ready();
