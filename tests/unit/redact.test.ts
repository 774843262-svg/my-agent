import { inspect } from "node:util";
import { expect, it } from "vitest";
import { detect } from "../../src/redact/detect.ts";
import { createVault } from "../../src/redact/vault.ts";

const found = (text: string, field?: string) => detect(text, field).map(s => [s.type, text.slice(s.start, s.end)]);

// The rules themselves are tested in dsh-plugin-pii-guard. This checks that each kind they report arrives here.
it("carries every kind of finding over with its exact place", () => {
  for (const [type, text, value] of [
    ["phone", "电话 13812345678 找我", "13812345678"], ["id_card", "身份证 11010119900307803X", "11010119900307803X"],
    ["bank_card", "银行卡号 6222021234567890128", "6222021234567890128"], ["email", "写给 a.b@company.cn", "a.b@company.cn"],
    ["api_key", "密码：Ab12cd!9xy", "Ab12cd!9xy"], ["passport", "护照号 E12345678", "E12345678"],
    ["fund_account", "资金账号 1234567890", "1234567890"], ["otp", "验证码 482913", "482913"],
  ] as const) expect(found(text), text).toEqual([[type, value]]);
});

it("reads the field name as a label, without counting it as part of the value", () => {
  expect(found("Ab12cd!9xy", "password")).toEqual([["api_key", "Ab12cd!9xy"]]);
  expect(found("Ab12cd!9xy", "comment")).toEqual([]);
  expect(createVault().maskDeep({ password: "Ab12cd!9xy", 说明: "Ab12cd!9xy" }).value).toMatchObject({ password: expect.stringMatching(/^\[\[api_key:1:/) });
});

it("fails closed on text too large to scan", () => {
  expect(() => detect("a".repeat(2_000_001))).toThrow();
});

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
