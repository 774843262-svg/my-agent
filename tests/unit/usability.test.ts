import { expect, it } from "vitest";
import { detect } from "../../src/redact/detect.ts";

const found = (text: string) => detect(text).map(s => text.slice(s.start, s.end));

it.each([
  'property: "mask-border-outset"', "see #task-supplied-measurements", "token = SyntaxKind.Identifier;",
  "token = params[params.length - 1]", "password: URLPatternComponentResult;", "readonly token: AccessToken | undefined",
  "headers.token = authToken", "apiKey: config.apiKey,", "const password = getPassword(user);", "password=[REDACTED]",
  "请填写你的密码：", "密码是从环境变量读取的", "密钥为 process.env.API_KEY",
])("leaves ordinary code and prose alone: %s", text => {
  expect(found(text)).toEqual([]);
});
