import type { Span } from "./detect.ts";

const prefix = /(?<![A-Za-z0-9_-])(?:sk-|gh[pousr]_|github_pat_|glpat-|npm_|hf_|[sr]k_live_|xox[a-z]-)[\w-]{12,}|(?:AKIA|ASIA)[A-Z0-9]{16}|(?:LTAI|AKID)[a-zA-Z0-9]{12,}|AIza[\w-]{30,}|(?<![\w-])eyJ[\w-]{5,}\.[\w-]{4,}\.[\w-]{4,}/g;
const assignment = /\b([\w.-]{1,128})["']?[ \t]*[:=][ \t]*(?:"((?:\\.|[^"\\\r\n])*)"|'((?:\\.|[^'\\\r\n])*)'|`([^`\r\n]*)`|([^\s"',;`}\]]+))/y;
export const secretName = /(?:password|passwd|secret(?:[-_]?(?:key|access_key))?|token|api[-_]?key|access[-_]?key(?:[-_]?id)?)$/i;

export function literal(value: string) {
  return value.length >= 8 && !/^(?:\$|<|\[\[|(?:process\.|import\.meta\.|os\.)?env(?:iron)?[.\[]|[\w.]+\(|your[-_]|x+$|\*+$|change[-_]?me|example|placeholder|\[?redacted|undefined$|string\b|boolean\b|number\b|optional\b|[\w]+(?:Type|String)$)/i.test(value)
    && !/^(?:[A-Z_]+_)?(?:PASSWORD|PASSWD|TOKEN|SECRET|API_KEY|ACCESS_KEY)$/.test(value)
    && !value.includes("${");
}

// Unquoted values in source code are usually expressions, not secrets. Real ones nearly always contain a digit.
function expression(name: string, value: string) {
  if (/^[A-Z][A-Z0-9_]*$/.test(name)) return false;
  return !/\d/.test(value) && (/^[\w$]+(?:[.?!([|<]|$)/.test(value) && /[.(|<\[]|[a-z][A-Z]/.test(value) || secretName.test(value))
    || /^[\w$]+(?:\.[\w$]+)*[(\[]/.test(value);
}

const phrases = [
  /\bIDENTIFIED\s+BY\s+'([^'\r\n]{4,})'/gi,
  /\bmysql\w*\b[^\r\n]{0,200}?\s-p(?:'([^'\r\n]{4,})'|"([^"\r\n]{4,})")/g,
  /(?:密码|口令|密钥)(?:\s*[:：=]\s*|\s*(?:是|为)\s*)["'“]?([\x21\x23-\x26\x28-\x2b\x2d-\x3a\x3c-\x7e]{6,})/g,
];

export function secrets(text: string, add: (s: Span) => void) {
  function key(start: number, end: number, rule: string) {
    add({ start, end, type: "api_key", rule });
  }
  const pem = /-----BEGIN ([A-Z0-9 ]{0,48}PRIVATE KEY)-----/g;
  for (let match; (match = pem.exec(text));) {
    const close = "-----END " + match[1] + "-----";
    const i = text.indexOf(close, pem.lastIndex);
    pem.lastIndex = i < 0 ? text.length : i + close.length;
    key(match.index, pem.lastIndex, "pem");
  }
  if (text.includes("\n")) {
    for (const m of text.matchAll(/^(?:(?:\d+\t)?[A-Za-z0-9+/=]{64}\r?\n){2,}(?:\d+\t)?[A-Za-z0-9+/=]{64}(?=\r?$)/gm)) {
      key(m.index, m.index + m[0].length, "pem_body");
    }
  }
  for (const m of text.matchAll(prefix)) {
    if (!/^(?:sk-|gh[pousr]_|github_pat_|glpat-|npm_|hf_|[sr]k_live_|xox[a-z]-)(?:your[-_]|example|placeholder|changeme)/i.test(m[0])) {
      key(m.index, m.index + m[0].length, "prefix");
    }
  }
  for (const m of text.matchAll(/:\/\/[^\s/:@]*:([^\s/@]+)@/g)) {
    if (!m[1]!.startsWith("[[")) key(m.index + m[0].length - 1 - m[1]!.length, m.index + m[0].length - 1, "url");
  }
  for (const m of text.matchAll(/\bauthorization["']?\s*:\s*["']?Bearer[ \t]+([\w.+~\/=:-]+)/gi)) {
    const end = m.index + m[0].length;
    key(end - m[1]!.length, end, "bearer");
  }
  for (const phrase of phrases) {
    for (const m of text.matchAll(phrase)) {
      const value = m[1] ?? m[2]!;
      if (!literal(value.padEnd(8, "."))) continue;
      const start = m.index + m[0].lastIndexOf(value);
      key(start, start + value.length, "assignment");
    }
  }
  // Match the name first so unrelated assignments cannot consume a nested secret.
  const names = /(?<![\w.-]|\[\[)[\w.-]{1,128}(?=["']?[ \t]*[:=])/g;
  for (let m; (m = names.exec(text));) {
    if (!secretName.test(m[0])) continue;
    assignment.lastIndex = m.index;
    const hit = assignment.exec(text);
    if (hit?.index !== m.index) continue;
    names.lastIndex = assignment.lastIndex;
    const value = hit[2] ?? hit[3] ?? hit[4] ?? hit[5]!;
    if (!literal(value) || (hit[5] && !/[?&]/.test(text[m.index - 1] ?? "") && expression(m[0], value))) continue;
    const end = assignment.lastIndex - (hit[5] ? 0 : 1);
    key(end - value.length, end, "assignment");
  }
}
