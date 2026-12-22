import type { StoryContext } from "./storyContext";

const CWD = "~/projects/demo-shop";
const FILE = "src/cart.js";

const CART_SOURCE = `// 购物车与优惠券
const COUPONS = {
  SAVE50: { min: 300, off: 50 },
  SAVE10: { min: 100, off: 10 },
};

export function applyCoupon(cart, code) {
  const coupon = COUPONS[code];
  if (!coupon) return cart;
  const total = cart.items.reduce((sum, item) => sum + item.price * item.qty, 0);
  if (total > coupon.min) {
    return { ...cart, discount: coupon.off };
  }
  return cart;
}

export function checkout(cart) {
  const subtotal = cart.items.reduce((sum, item) => sum + item.price * item.qty, 0);
  const discount = cart.discount ?? 0;
  return { subtotal, discount, total: subtotal - discount };
}`;

const CART_TEST_SOURCE = `import { describe, it, expect } from "vitest";
import { applyCoupon } from "./cart.js";

const buyer = { email: "[[email:1]]", phone: "[[phone:1]]" };

describe("applyCoupon", () => {
  it("订单超过 300 元时减 50", () => {
    const cart = { items: [{ price: 200, qty: 2 }] };
    expect(applyCoupon(cart, "SAVE50").discount).toBe(50);
  });

  it("订单正好 300 元时也减 50", () => {
    const cart = { items: [{ price: 150, qty: 2 }] };
    expect(applyCoupon(cart, "SAVE50").discount).toBe(50);
  });

  it("未满门槛时不减", () => {
    const cart = { items: [{ price: 120, qty: 2 }] };
    expect(applyCoupon(cart, "SAVE50").discount).toBeUndefined();
  });

  it("未知券码不生效", () => {
    const cart = { items: [{ price: 400, qty: 1 }] };
    expect(applyCoupon(cart, "NOPE").discount).toBeUndefined();
  });
});`;

const SEARCH_RESULT = `src/cart.js:11:  if (total > coupon.min) {
src/cart.js:12:    return { ...cart, discount: coupon.off };
src/cart.js:19:  const discount = cart.discount ?? 0;
src/cart.test.js:9:  expect(applyCoupon(cart, "SAVE50").discount).toBe(50);`;

const TEST_FAIL = `> demo-shop@0.4.2 test
> vitest run src/cart.test.js

 FAIL  src/cart.test.js > applyCoupon > 订单正好 300 元时也减 50
AssertionError: expected undefined to be 50 // +0 -0
 ❯ src/cart.test.js:14:31

 Test Files  1 failed (1)
      Tests  1 failed | 3 passed (4)
   Duration  412ms`;

const TEST_PASS = `> demo-shop@0.4.2 test
> vitest run src/cart.test.js

 ✓ src/cart.test.js (4 tests) 18ms

 Test Files  1 passed (1)
      Tests  4 passed (4)
   Duration  389ms`;

const OLD_SNIPPET = `  const coupon = COUPONS[code];
  if (!coupon) return cart;
  const total = cart.items.reduce((sum, item) => sum + item.price * item.qty, 0);
  if (total > coupon.min) {
    return { ...cart, discount: coupon.off };
  }
  return cart;`;

const NEW_SNIPPET = OLD_SNIPPET.replace("total > coupon.min", "total >= coupon.min");

const FIXED_ZH =
  "问题在 `src/cart.js` 第 11 行：优惠券门槛写成了 `total > coupon.min`，订单正好 300 元时不会触发折扣。已改成 `>=`，`npm test` 4 项全部通过。改动只有这一行，测试没有动。";
const FIXED_EN =
  "The bug is on line 11 of `src/cart.js`: the coupon threshold used `total > coupon.min`, so an order of exactly 300 never got the discount. It now uses `>=`, and all 4 tests in `npm test` pass. Only that line changed; the tests are untouched.";

const FIXED_AFTER_SKIP_ZH =
  "问题在 `src/cart.js` 第 11 行：门槛写成了 `total > coupon.min`，订单正好 300 元时不会触发折扣。已改成 `>=`，补跑的 `npm test` 4 项全部通过。改动只有这一行，测试没有动。";
const FIXED_AFTER_SKIP_EN =
  "The bug is on line 11 of `src/cart.js`: the threshold used `total > coupon.min`, so an order of exactly 300 never got the discount. It now uses `>=`, and the `npm test` run you allowed afterwards passes all 4 tests. Only that line changed; the tests are untouched.";

const UNVERIFIED_ZH =
  "已把第 11 行改成 `>=`。这次没有运行测试，改动未经验证；你方便时跑一次 `npm test` 确认。";
const UNVERIFIED_EN =
  "Line 11 now uses `>=`. No tests were run, so the change is unverified; run `npm test` when you can.";

const LEFT_ALONE_ZH =
  "问题出在 `src/cart.js` 第 11 行的门槛判断：`total > coupon.min` 让正好 300 元的订单拿不到折扣，改成 `>=` 即可。你要的话我再提一次这个修改。";
const LEFT_ALONE_EN =
  "The cause is the threshold check on line 11 of `src/cart.js`: `total > coupon.min` denies the discount to an order of exactly 300, and `>=` fixes it. Say the word and I will propose the edit again.";

export async function cartStory(ctx: StoryContext): Promise<void> {
  await ctx.wait(900);
  await ctx.tool("search", { pattern: "discount", path: "src", glob: "*.js" }, SEARCH_RESULT, { ms: 180 });
  await ctx.wait(320);
  await ctx.tool("read_file", { path: FILE, offset: 1, limit: 60 }, CART_SOURCE, { ms: 120 });
  await ctx.wait(260);
  await ctx.tool("read_file", { path: "src/cart.test.js", offset: 1, limit: 40 }, CART_TEST_SOURCE, { ms: 90 });
  ctx.redact("tool_result", [{ type: "email", count: 1 }, { type: "phone", count: 1 }]);
  await ctx.wait(700);

  const firstRun = await ctx.approval({
    name: "shell",
    args: { command: "npm test", timeout_sec: 120 },
    action: { kind: "shell", command: "npm test", cwd: CWD },
    result: TEST_FAIL,
    ms: 2400,
    isError: true,
  });
  if (!firstRun) return;

  if (!firstRun.approved) {
    ctx.say(
      "好的，先不跑测试。按代码看，问题在 `src/cart.js` 第 11 行的门槛判断。",
      "Understood, skipping the tests. From the code, the problem is the threshold check on line 11 of `src/cart.js`.",
    );
    await ctx.wait(600);
  }

  const edit = await ctx.approval({
    name: "edit_file",
    args: { path: FILE, old_string: OLD_SNIPPET, new_string: NEW_SNIPPET },
    action: { kind: "edit", path: FILE, oldText: OLD_SNIPPET, newText: NEW_SNIPPET, startLine: 8 },
    result: ctx.pick("已修改 src/cart.js（1 处替换）", "Edited src/cart.js (1 replacement)"),
    ms: 70,
  });
  if (!edit) return;

  if (!edit.approved) {
    const lead = edit.reason
      ? ctx.pick(`你说「${edit.reason}」，所以我没有改代码。`, `You said "${edit.reason}", so I left the code alone.`)
      : ctx.pick("没有改动代码。", "No code changed.");
    ctx.say(`${lead}${LEFT_ALONE_ZH}`, `${lead} ${LEFT_ALONE_EN}`);
    ctx.finish("done", 1180);
    return;
  }

  await ctx.wait(500);
  const secondRun = await ctx.approval({
    name: "shell",
    args: { command: "npm test", timeout_sec: 120 },
    action: { kind: "shell", command: "npm test", cwd: CWD },
    result: TEST_PASS,
    ms: 1900,
  });
  if (!secondRun) return;

  await ctx.wait(500);
  if (secondRun.approved) {
    if (firstRun.approved) ctx.say(FIXED_ZH, FIXED_EN);
    else ctx.say(FIXED_AFTER_SKIP_ZH, FIXED_AFTER_SKIP_EN);
  } else {
    ctx.say(UNVERIFIED_ZH, UNVERIFIED_EN);
  }
  ctx.finish("done", 1480);
}
