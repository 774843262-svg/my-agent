import type { Span } from "./detect.ts";

function chinaId(s: string) {
  if (!/^(?:1[1-5]|2[1-3]|3[1-7]|4[1-6]|5[0-4]|6[1-5]|71|81|82)/.test(s)) return false;
  const year = +s.slice(6, 10);
  const month = +s.slice(10, 12);
  const day = +s.slice(12, 14);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (year < 1800 || year > 2099 || date.getUTCFullYear() !== year
    || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return false;
  const sum = [7,9,10,5,8,4,2,1,6,3,7,9,10,5,8,4,2].reduce((n, w, i) => n + w * Number(s[i]), 0);
  return "10X98765432"[sum % 11] === s[17]?.toUpperCase();
}

function card(s: string) {
  const prefix = +s.slice(0, 4);
  if (!(s.startsWith("62") && s.length >= 16 || (s.startsWith("4") && [16,19].includes(s.length))
    || (s.length === 16 && (/^5[1-5]/.test(s) || prefix >= 2221 && prefix <= 2720))
    || (s.length === 15 && /^3[47]/.test(s)))) return false;
  let sum = 0;
  for (let i = 0; i < s.length; i++) {
    const d = Number(s[i]) * ((s.length - i) % 2 ? 1 : 2);
    sum += d > 9 ? d - 9 : d;
  }
  return sum % 10 === 0;
}

export function numbers(text: string, add: (s: Span) => void) {
  const candidates = /(?<![\w+]|\d\.)(?:\+65[ -]?[3689]\d{3}[ -]?\d{4}|(?:\+?86[ -]?|0086[ -]?)?1[3-9]\d(?:\d{8}|[ -]\d{4}[ -]\d{4})|\d{17}[Xx]|\d{15,19}|\d{4}(?:[ -]\d{4}){3}|[STFGM]\d{7}[A-Z])(?!\w|\.\d)/gi;
  for (const { 0: raw, index: start } of text.matchAll(candidates)) {
    const end = start + raw.length;
    const s = raw.replace(/[ -]/g, "").toUpperCase();
    if (/^[STFGM]/.test(s)) {
      const m = s.startsWith("M");
      if (m && !/\b(NRIC|FIN)\b/i.test(text.slice(Math.max(0, start - 32), end + 32))) continue;
      const table = m ? "XWUTRQPNJLK" : /^[ST]/.test(s) ? "JZIHGFEDCBA" : "XWUTRQPNMLK";
      const sum = [2,7,6,5,4,3,2].reduce((n,w,i) => n + w * Number(s[i + 1]), m ? 3 : /^[TG]/.test(s) ? 4 : 0);
      if (table[sum % 11] === s[8]) add({ start, end, type: "id_card", rule: "nric" });
    } else if (/^\+65|^(?:\+?86|0086)?1[3-9]\d{9}$/.test(s)) {
      add({ start, end, type: "phone", rule: s.startsWith("+65") ? "sg" : "cn" });
    } else if (s.length === 18 && chinaId(s)) {
      add({ start, end, type: "id_card", rule: "china" });
    } else if (/^\d{15,19}$/.test(s) && card(s)) {
      add({ start, end, type: "bank_card", rule: "luhn" });
    }
  }
}
