// Scores the detector on templates written by a model that never saw its rules.
// A hit needs the exact span and type. "leaked" counts values with any character left unmasked.
import { readFileSync } from "node:fs";
import { detect } from "../src/redact/detect.ts";
import { generator, slotTypes } from "./generate.ts";

type Row = { id: string; text: string };
const rows = readFileSync(new URL("dataset.jsonl", import.meta.url), "utf8").trim().split("\n").map(line => JSON.parse(line) as Row);
const rounds = 5;
const verbose = process.argv.includes("--errors");
const stats = new Map<string, { tp: number; fp: number; fn: number }>();
const slots = new Map<string, { total: number; leaked: number }>();
const stat = (type: string) => stats.get(type) ?? stats.set(type, { tp: 0, fp: 0, fn: 0 }).get(type)!;
const times: number[] = [];
let negatives = 0;
let falseAlarms = 0;

for (const warm of rows) detect(warm.text);
for (let seed = 1; seed <= rounds; seed++) {
  const fill = generator(seed);
  for (const row of rows) {
    const { text, gold } = fill(row.text);
    const start = performance.now();
    const found = detect(text);
    times.push(performance.now() - start);
    const same = (a: { start: number; end: number; type: string }, b: typeof a) =>
      a.start === b.start && a.end === b.end && a.type === b.type;
    for (const g of gold) {
      const hit = found.some(f => same(f, g));
      hit ? stat(g.type).tp++ : stat(g.type).fn++;
      const covered = new Set(found.flatMap(f => Array.from({ length: Math.max(0, Math.min(f.end, g.end) - Math.max(f.start, g.start)) }, (_, i) => Math.max(f.start, g.start) + i)));
      const slot = slots.get(g.slot) ?? slots.set(g.slot, { total: 0, leaked: 0 }).get(g.slot)!;
      slot.total++;
      if (covered.size < g.end - g.start) slot.leaked++;
      if (!hit && verbose) console.log("MISS", row.id, g.slot, JSON.stringify(text.slice(Math.max(0, g.start - 30), g.end + 10)));
    }
    const wrong = found.filter(f => !gold.some(g => same(f, g)));
    for (const f of wrong) {
      stat(f.type).fp++;
      if (verbose) console.log("EXTRA", row.id, f.type, f.rule, JSON.stringify(text.slice(Math.max(0, f.start - 30), f.end + 10)));
    }
    if (!gold.length) {
      negatives++;
      if (wrong.length) falseAlarms++;
    }
  }
}

const percent = (n: number) => (100 * n).toFixed(1) + "%";
const table = [...new Set(Object.values(slotTypes))].map(type => {
  const { tp, fp, fn } = stat(type);
  const precision = tp / (tp + fp || 1);
  const recall = tp / (tp + fn || 1);
  return { type, values: tp + fn, missed: fn, extra: fp, precision: percent(precision), recall: percent(recall), F1: percent(2 * precision * recall / (precision + recall || 1)) };
});
console.table(table);
console.table([...slots].map(([slot, { total, leaked }]) => ({ slot, total, leaked })));
console.log(`Samples: ${rows.length} templates x ${rounds} seeds. Clean samples with a false alarm: ${falseAlarms}/${negatives}`);
times.sort((a, b) => a - b);
console.log(`Latency per sample: P50 ${times[times.length >> 1]!.toFixed(3)} ms, P95 ${times[Math.floor(times.length * 0.95)]!.toFixed(3)} ms`);
const large = rows.map(r => r.text).join("\n").repeat(40).slice(0, 1_000_000);
const start = performance.now();
detect(large);
console.log(`1 MB text: ${(performance.now() - start).toFixed(0)} ms`);
