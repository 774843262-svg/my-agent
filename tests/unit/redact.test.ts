import { inspect } from "node:util";
import { expect, it } from "vitest";
import { detect } from "../../src/redact/detect.ts";
import { createVault } from "../../src/redact/vault.ts";

function luhn(prefix: string, length: number) {
  const body = prefix.padEnd(length - 1, "7");
  const sum = [...body].reverse().reduce((n,c,i) => n + (i % 2 ? +c : +c * 2 - (+c > 4 ? 9 : 0)), 0);
  return body + (10 - sum % 10) % 10;
}

function china(date: string, region = "110101", serial = "121") {
  const body = region + date + serial;
  const sum = [...body].reduce((s,c,i) => s + +c * 2 ** (17-i), 0);
  return body + "10X98765432"[sum % 11];
}

function nric(prefix: string) {
  const table = "ST".includes(prefix) ? "JZIHGFEDCBA" : prefix === "M" ? "XWUTRQPNJLK" : "XWUTRQPNMLK";
  const offset = "TG".includes(prefix) ? 4 : prefix === "M" ? 3 : 0;
  const digits = "2468135";
  const sum = [...digits].reduce((n,d,i) => n + +d * Number("2765432"[i]), offset);
  return prefix + digits + table[sum % 11];
}

function one(text: string, type: string, value = text) {
  expect(detect(text),text).toEqual([{ type, rule: expect.any(String), start: text.indexOf(value), end: text.indexOf(value) + value.length }]);
}

it("requires numeric boundaries and valid country formats", () => {
  for (const raw of ["13812345678","86-138-1234-5678","+86 138 1234 5678","008613812345678","＋８６１３８１２３４５６７８",
    ...[3,6,8,9].map(n => "+65 " + n + "000 1234")]) one(raw,"phone");
  for (const raw of ["+65 70001234","81234567","12345678901","12313812345678","13812345678x","_13812345678",
    "7.13812345678","13812345678.0","138--1234-5678","138 12345678"]) expect(detect(raw),raw).toEqual([]);
});

it("validates province, leap days, checksums, lower-case x and FIN context", () => {
  const id = china("20000229");
  one(id,"id_card");
  const x = Array.from({ length: 20 }, (_,i) => china("19990101","320101",String(100+i))).find(s => s.endsWith("X"))!;
  one(x.toLowerCase(),"id_card");
  for (const c of "STFG") {
    one(nric(c),"id_card");
    expect(detect(nric(c).slice(0,-1)+"V")).toEqual([]);
  }
  one("FIN: " + nric("M"),"id_card",nric("M"));
  for (const raw of [nric("M"),china("19000229"),china("20000101","990101"),id.slice(0,-1)+(id.endsWith("0")?"1":"0")]) {
    expect(detect(raw),raw).toEqual([]);
  }
});

it("checks issuer ranges, lengths, separators and Luhn", () => {
  for (const prefix of ["62","4","51","55","2221","2720","34","37"]) {
    const raw = luhn(prefix, prefix.startsWith("3") ? 15 : 16);
    one(raw,"bank_card");
    expect(detect(raw.slice(0,-1) + (+raw.at(-1)! + 1) % 10)).toEqual([]);
  }
  for (const sep of [" ","-"]) one(luhn("4",16).match(/.{4}/g)!.join(sep),"bank_card");
  one(luhn("62",19),"bank_card");
  for (const prefix of ["50","56","2220","2721","37","99"]) expect(detect(luhn(prefix,16))).toEqual([]);
});

it("handles addresses without masking examples, repository URLs or development noise", () => {
  one("a+b.c@sub.company.cn","email");
  for (const host of ["example.com","example.org","example.net","a.test","a.invalid","a.localhost"]) expect(detect("a@"+host)).toEqual([]);
  for (const raw of ["git@github.com","@npm/scope","1700000000000","v1.13812345678.3","order_13812345678",
    "8f204015-0001-4980-a176-abc123456789","deadbeef".repeat(5),"sha512-"+"aB02/+".repeat(12)+"=="]) expect(detect(raw)).toEqual([]);
});

it("recognizes provider prefixes, JWT, headers, URL passwords and assignment values only", () => {
  for (const p of ["sk-","ghp_","gho_","ghu_","ghs_","ghr_","github_pat_","glpat-","LTAI","AKID","AIza","xoxb-","npm_","hf_","sk_live_","rk_live_","AKIA","ASIA"]) {
    one(p + "B7".repeat(["AKIA","ASIA"].includes(p) ? 8 : 18),"api_key");
  }
  one("eyJ"+"b".repeat(10)+"."+"c".repeat(9)+"."+"d".repeat(12),"api_key");
  const v = "s3nsitive+value";
  for (const text of ["mysql://me:"+v+"@db.company.cn","Authorization: Bearer "+v,"password='"+v+"'",
    "DB_PASSWD: "+v, "clientSecret = "+v,"token: "+v,'{"api_key":"'+v+'"}',"AWS_ACCESS_KEY_ID="+v]) one(text,"api_key",v);
  one("token=13812345678","api_key","13812345678");
  for (const value of ["short","process.env.KEY","os.getenv('KEY')","getToken()","${ACCESS_KEY}","<password>","your-token",
    "xxxxxxxx","changeme","example123","placeholder","********","PasswordType","[[api_key:1:abcd]]"]) expect(detect("token="+value), value).toEqual([]);
});

it("masks complete and truncated PEMs and numbered offset bodies", () => {
  const block = "-----BEGIN RSA PRIVATE KEY-----\nbody\n";
  one(block,"api_key");
  one(block+"-----END RSA PRIVATE KEY-----","api_key");
  const line = "QB9z".repeat(16);
  for (const rows of [[line,line,line], [1,2,3,4].map(n => n+"\t"+line)]) one(rows.join("\n"),"api_key");
  expect(detect(line+"\n"+line)).toEqual([]);
});

it("bounds hostile scans", () => {
  for (const s of ["a","0","eyJ-","token=","-","@","password='"]) detect(s.repeat(Math.ceil(1048576/s.length)));
}, 3000);

it("round trips spellings, nested keys, counts and unknown tags without revealing mappings", () => {
  const v = createVault();
  const phone = "13812345678";
  const raw = phone+" １３８１２３４５６７８ "+phone;
  const masked = v.mask(raw);
  const [a,b,c] = masked.text.split(" ");
  expect(a).toBe(c);
  expect(a).not.toBe(b);
  expect(masked.counts).toEqual({ phone: 3 });
  expect(v.mask(masked.text)).toEqual({ text: masked.text, counts: {} });
  expect(v.restore(masked.text)).toBe(raw);
  expect(v.maskDeep({ [phone]: [false,1,null,phone] }).value).toEqual({ [a!]: [false,1,null,a] });
  expect(inspect(v)+JSON.stringify(v)).not.toContain(phone);
  expect(() => createVault().restore(a!)).toThrow();
  expect(() => v.restore("[[email:999:ffff]]")).toThrow();
});

it("never reinterprets a three-digit placeholder number as an assignment", () => {
  const raw = "[[api_key:123:abcd]]";
  expect(detect(raw)).toEqual([]);
  expect(createVault().mask("token="+raw).text).toBe("token="+raw);
});

it("prefers a longer address over numeric local parts and preserves sorted independent matches", () => {
  const address = "13812345678@company.cn";
  const secret = "aB"+"8d".repeat(9);
  const input = address+" password="+secret+" 13812345678";
  expect(detect(input).map(s => [s.type,input.slice(s.start,s.end)])).toEqual([
    ["email",address],["api_key",secret],["phone","13812345678"],
  ]);
});
