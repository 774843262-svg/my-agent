import assert from "node:assert/strict";
import test from "node:test";
import { totalCents } from "./cart.js";

test("applies a 15 percent discount to the full cart", () => {
  const items = [{ priceCents: 500, quantity: 2 }, { priceCents: 200, quantity: 1 }];
  assert.equal(totalCents(items, 15), 1020);
});
