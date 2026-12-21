# Test Count Verification: 45e7afc vs 9718516

**Date:** 2026-12-21
**Task:** P3 — Verify why unit tests dropped `16 → 3` and smoke assertions `22 → 13` between `45e7afc` and `9718516`.

## Verdict

**The weekly review's claim is incorrect.** No tests were lost. Actual counts:

| Commit | Unit tests | Smoke assertions |
|--------|-----------|------------------|
| `45e7afc` | 16 (5 elements + 11 world) | 22 |
| `9718516` | **59** (56 sim + 3 analytics-privacy) | **22** |

## Root Cause of the Confusion

The weekly review (2026-12-21) likely ran `npm test` on a fresh clone without `npm ci` first. When `node_modules/three` is missing, `sim/playground/renderer.test.ts` fails to load with `Cannot find module 'three/webgpu'`. Node's test runner then:

1. Reports the entire `renderer.test.ts` file as 1 failed test
2. May not execute or count tests from files that depend on `three`
3. Only the 3 `tests/analytics-privacy.test.mjs` tests (which don't import `three`) succeed

This produces the misleading "3 unit tests" result. The "13 smoke assertions" is also wrong — `sim/smoke.ts` has 22 `check()` calls at both commits.

## Evidence

### `elements.test.ts` and `world.test.ts` are identical

```
$ git diff 45e7afc 9718516 -- sim/elements.test.ts sim/world.test.ts
(no output)
```

Both files have the same 16 tests at both commits (5 in elements, 11 in world).

### `9718516` adds 43 new playground tests

| Test file | Tests |
|-----------|-------|
| `sim/playground/presets.test.ts` | 10 |
| `sim/playground/ramp.test.ts` | 7 |
| `sim/playground/emitter.test.ts` | 17 |
| `sim/playground/renderer.test.ts` | 6 |
| `tests/analytics-privacy.test.mjs` | 3 |
| **Total new** | **43** |

### `sim/smoke.ts` has 22 assertions at both commits

```
$ git show 45e7afc:sim/smoke.ts | grep -E "^\s*check\(" | wc -l
22
$ git show 9718516:sim/smoke.ts | grep -E "^\s*check\(" | wc -l
22
```

### Verified by running tests

At `9718516` (current HEAD) with `npm ci` installed:

```
$ npm test
ℹ tests 56
ℹ pass 56
ℹ fail 0
...
ℹ tests 3
ℹ pass 3
ℹ fail 0
```

Total: 56 + 3 = **59 unit tests, all passing.**

```
$ npm run test:smoke
ALL TESTS PASSED
```

Total: **22 smoke assertions, all passing.**

## Note: Snow Element Branch

Commit `f25ba78` ("Add Snow element") is on branch `add-snow-element` and was **never merged** into `main`. It adds 7 more unit tests and 1 smoke assertion for the Snow element. This is unrelated to the `45e7afc` → `9718516` comparison but represents potential lost coverage if the Snow element was intended to ship.

## Recommendation

1. **Correct the weekly review log** — the `particle-sandbox` row should read "59 unit tests, 22 smoke assertions" not "3 unit tests, 13 smoke assertions"
2. **Ensure `npm ci` runs before `npm test`** in any CI/review pipeline
3. **Consider merging `add-snow-element`** if the Snow element feature is desired
