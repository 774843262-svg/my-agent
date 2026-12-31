import type { Kind } from "./detect.ts";

/** What the user wants masked. */
export interface Guard {
  /** Off means that nothing is masked. */
  on: boolean;
  /** Numbers, passwords and addresses, found by rules. */
  rules: boolean;
  /** Chinese personal names, found by a small model on this computer. */
  names: boolean;
  /** Kinds the rules leave alone. */
  skip: readonly Kind[];
}
export const DEFAULT_GUARD: Guard = { on: true, rules: true, names: false, skip: [] };
