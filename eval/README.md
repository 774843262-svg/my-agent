# Detector evaluation

Run `pnpm eval` (add `--errors` to list mistakes). All values are fake and generated from a fixed seed.

- 240 templates (140 with sensitive values, 100 clean), half Chinese and half English, written without access to the detector's rules. Each is filled with 5 seeds: 915 sensitive values and 500 clean samples per run.
- A hit needs the exact span and type. Clean samples include order numbers, timestamps, UUIDs, hashes and code that reads credentials from the environment.

The rules are those of dsh-plugin-pii-guard, copied unchanged into `src/redact/core`. They cover formats used in mainland China and prefer to miss a value over masking ordinary text. The run of 30 December 2026:

| | Hits | Precision | Recall |
|---|---|---|---|
| Phone numbers, mainland China | 115 of 115 | 100% | 100% |
| Identity numbers, mainland China | 80 of 80 | 100% | 100% |
| Payment cards | 74 of 85 | 100% | 87.1% |
| Emails | 165 of 165 | 100% | 100% |
| Passwords, keys and tokens | 241 of 300 | 96.0% | 80.3% |

5 of the 500 clean samples had a false alarm. The templates also hold 170 Singapore phone and identity numbers, which these rules do not cover.
