// Fills dataset slots with fake values. Seeded, so every run scores the same text.
export type Gold = { start: number; end: number; type: string; slot: string };

export const slotTypes: Record<string, string> = {
  phone_cn: "phone", phone_sg: "phone", id_cn: "id_card", nric: "id_card", card: "bank_card",
  email: "email", key: "api_key", password: "api_key", jwt: "api_key", pem: "api_key",
};

const DIGITS = "0123456789";
const HEX = "0123456789abcdef";
const ALNUM = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

export function generator(seed: number) {
  // mulberry32
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
  const pick = <T>(items: readonly T[]): T => items[int(0, items.length - 1)]!;
  const chars = (set: string, length: number) => Array.from({ length }, () => pick([...set])).join("");
  const base64url = (value: string) => Buffer.from(value).toString("base64url");

  const luhn = (body: string) => {
    let sum = 0;
    [...body].reverse().forEach((digit, i) => {
      const n = Number(digit) * (i % 2 ? 1 : 2);
      sum += n > 9 ? n - 9 : n;
    });
    return String((10 - (sum % 10)) % 10);
  };
  const idCheck = (body: string) => {
    const weights = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
    return "10X98765432"[weights.reduce((sum, w, i) => sum + w * Number(body[i]), 0) % 11]!;
  };
  const idBody = () => pick(["110105", "310104", "440305", "330106", "510107"]) + int(1960, 2005)
    + String(int(1, 12)).padStart(2, "0") + String(int(1, 28)).padStart(2, "0") + chars(DIGITS, 3);
  const wrong = (right: string) => pick([...DIGITS].filter(d => d !== right));

  const values: Record<string, () => string> = {
    phone_cn: () => {
      const phone = pick(["138", "139", "150", "177", "186", "191", "199"]) + chars(DIGITS, 8);
      const grouped = [phone.slice(0, 3), phone.slice(3, 7), phone.slice(7)];
      return pick([phone, phone, phone, grouped.join("-"), grouped.join(" "), "+86 " + phone]);
    },
    phone_sg: () => {
      const phone = pick(["8", "9", "6"]) + chars(DIGITS, 7);
      return pick(["+65 " + phone.slice(0, 4) + " " + phone.slice(4), "+65" + phone, "+65 " + phone]);
    },
    id_cn: () => { const body = idBody(); return body + idCheck(body); },
    nric: () => {
      const prefix = pick(["S", "T", "F", "G"]);
      const body = chars(DIGITS, 7);
      const sum = [2, 7, 6, 5, 4, 3, 2].reduce((s, w, i) => s + w * Number(body[i]), "TG".includes(prefix) ? 4 : 0);
      return prefix + body + ("ST".includes(prefix) ? "JZIHGFEDCBA" : "XWUTRQPNMLK")[sum % 11];
    },
    card: () => {
      const [prefix, length] = pick([["622202", 19], ["621700", 19], ["4", 16], ["53", 16], ["37", 15]] as const);
      const body = prefix + chars(DIGITS, length - prefix.length - 1);
      const card = body + luhn(body);
      return length === 16 && random() < 0.4 ? card.replace(/(\d{4})(?=\d)/g, "$1 ") : card;
    },
    email: () => pick(["li.wei", "tan_mei", "ops", "j.lim", "zhang88"]) + int(1, 99) + "@"
      + pick(["shopmail.cn", "acme-corp.com", "nus-lab.edu.sg", "mail.fintech.io"]),
    key: () => pick([
      () => "sk" + "-" + chars(HEX, 32), () => "ghp" + "_" + chars(ALNUM, 36), () => "AKI" + "A" + chars("ABCDEFGHIJKLMNOPQRSTUVWXYZ234567", 16),
      () => "LTA" + "I" + chars(ALNUM, 20), () => "AIz" + "a" + chars(ALNUM, 35), () => "glpat" + "-" + chars(ALNUM, 20),
    ])(),
    password: () => chars(ALNUM, int(10, 16)) + pick(["", "!", "#7", "_x"]),
    jwt: () => [base64url('{"alg":"HS256","typ":"JWT"}'), base64url(JSON.stringify({ sub: chars(DIGITS, 8), iat: 1797000000 })), chars(ALNUM, 43)].join("."),
    pem: () => ["-----BEGIN PRIVATE" + " KEY-----", ...Array.from({ length: 6 }, () => chars(ALNUM + "+/", 64)), chars(ALNUM, 30) + "==", "-----END PRIVATE" + " KEY-----"].join("\n"),
    order: () => pick(["2026", "SO2026", "9", "7"]) + chars(DIGITS, int(12, 16)),
    ts: () => String(1797000000000 + int(0, 900000000)),
    uuid: () => [8, 4, 4, 4, 12].map(n => chars(HEX, n)).join("-"),
    sha: () => chars(HEX, pick([40, 64])),
    version: () => [int(0, 20), int(0, 40), int(0, 99)].join("."),
    num18: () => { const body = idBody(); return body + wrong(idCheck(body)); },
    num16: () => { const body = pick(["4", "62", "53"]) + chars(DIGITS, 15); return body.slice(0, 15) + wrong(luhn(body.slice(0, 15))); },
  };

  return (template: string) => {
    const gold: Gold[] = [];
    let text = "";
    let last = 0;
    for (const match of template.matchAll(/\{([a-z_0-9]+)\}/g)) {
      const slot = match[1]!;
      const make = values[slot];
      if (!make) continue;
      text += template.slice(last, match.index);
      const value = make();
      const type = slotTypes[slot];
      if (type) gold.push({ start: text.length, end: text.length + value.length, type, slot });
      text += value;
      last = match.index + match[0].length;
    }
    return { text: text + template.slice(last), gold };
  };
}
