import { describe, expect, it } from "vitest";
import { VERSION } from "../../src/main.ts";

describe("project scaffold", () => {
  it("exposes a semantic version", () => {
    expect(VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
