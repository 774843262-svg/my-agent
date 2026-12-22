# Detector evaluation

Run `pnpm eval` (add `--errors` to list mistakes). All values are fake and generated from a fixed seed.

- 240 templates (140 with sensitive values, 100 clean), half Chinese and half English, written without access to the detector's rules. Each is filled with 5 seeds: 915 sensitive values and 500 clean samples per run.
- A hit needs the exact span and type. Clean samples include order numbers, timestamps, UUIDs, hashes and code that reads credentials from the environment.

| | First run, before any tuning | After fixing the misses |
|---|---|---|
| Precision | 99.3% (894 of 900) | 100% (905 of 905) |
| Recall | 97.7% (894 of 915) | 98.9% (905 of 915) |
| Clean samples with a false alarm | 5 of 500 | 0 of 500 |

Only the first column is an unbiased estimate, because the rules were then adjusted using these templates. Phone numbers, identity numbers, payment cards and emails scored 100% in both runs. The remaining misses are passwords with no nearby hint: a bare CSV column and a positional SQL value.
