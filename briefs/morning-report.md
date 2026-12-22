# Brief: the morning report

Build one new command, `mutant-night report`, that turns a finished (or interrupted) night into a single HTML page a developer reads with their first coffee. It answers, in this order: what happened, what needs me, and why should I believe it.

## Files

Create `src/report.mjs` and `test/report.test.mjs`. Change `src/cli.mjs` only to add the command. Change nothing else. Do not read `targets/`, `node_modules/` or `.state/`. No new dependencies, only Node built-ins. Do not run commands: the tests are run after you finish. Use write_file for new files.

## src/report.mjs

Export two pure functions. Neither reads files, the clock or config.

### `buildReport({ plan, mutants, events })`

- `plan`: `{ runId, keys, publish, createdAt }`
- `mutants`: array of `{ survivor, record }`, in plan order.
  - `survivor`: `{ key, file, mutator, start: { line, column }, original, replacement, sourceLine }`
  - `record`: `{ key, status, attempts, costUsd, verify?, pr?, gate?, equivalentReason? }`
  - each attempt: `{ ok, seconds, usd, tokens, report?, testFile, error? }`; `attempt.report` may be missing, or `{ killing_input, equivalent, explanation }`
  - `verify`: `{ verdict, reason, checks: { passesOnOriginal, failsOnMutant, suitePasses, suiteSummary } }`; any check may be missing
  - `pr`: `{ pr, url }`; `gate`: `{ status }`, for example OK, ERROR or TIMEOUT
- `events`: array of `{ t, kind, key?, ... }`, `t` is an ISO time. Kinds include night.start, night.resume, night.end, mutant.error.

Return:

- `runId`, `publish`
- `startedAt`, `endedAt`: first and last event time, or null with no events
- `workedMs`: time agents were running. A session starts at night.start or night.resume and lasts until the last event before the next night.start or night.resume. Sum the sessions, so a gap between a kill and a resume is not counted.
- `resumes`: number of night.resume events
- `finished`: true only if the last event is night.end with `workflowStatus` "succeeded"
- `counts`: `{ total, killed, equivalent, needsYou, pending }`
- `costUsd`: sum of record costs. `costUnknown`: number of attempts whose `usd` is 0 or missing (their cost was not recorded; never present it as free).
- `groups`: `{ needsYou, killed, equivalent, pending }`, each an array of `{ survivor, record }`

Group by status: done, published, verified and verified-local are killed; equivalent is equivalent; gate-failed and needs-human are needsYou; anything else is pending.

### `renderReport(model)`

Return a complete HTML document as a string: `<!doctype html>`, `lang="en"`, viewport meta, one inline `<style>`, no scripts, no external requests of any kind.

Escape every value that comes from data (`& < > " '`). Code, inputs and explanations are untrusted. Only link a PR when its url starts with `https://github.com/`; otherwise show it as text.

Content, top to bottom:

1. A headline sentence written from the counts, for example "5 of 7 survivors are dead. 1 needs you." Handle singular, zero and an unfinished night honestly ("The night stopped early. 3 mutants are still pending.").
2. One line of facts: date, time worked, resumes, cost. If `costUnknown` is above 0, add "cost not recorded for N attempts".
3. "Needs you", only when not empty, before everything else: file and line, the change, and the reason (`verify.reason`, or the gate status).
4. "Killed": per mutant, file and line, the original code struck through with the replacement next to it, the input that exposes it (`killing_input` from the last attempt that has one), and the evidence as three plain checks: passes on the original, fails on the mutant, full suite. Show a check as passed only when it is exactly true; missing means "not recorded". Then the PR and gate: "PR #1, SonarQube gate passed" when the gate status is OK, "not published" when there is no pr.
5. "No test can catch these": equivalent mutants and the reason.
6. "Not reached": pending mutants, only when not empty.

Do not write anything the data does not show. No filler, no slogans.

### Look

A night-watch logbook read in daylight. Not a dashboard: no cards, no tiles, no gradients, no shadows, no emoji, no rounded boxes.

- Colours as CSS variables: paper `#f3f1ea`, ink `#1c2321`, faded ink `#5b635f`, rule `#c9c5b8`, struck red `#a3281f`, proven green `#22613f`.
- Headline in Georgia, large (clamp from 2rem to 3.4rem), tight line height. Body in the system sans stack. Code in the system monospace stack.
- One column, at most 46rem wide. On screens above 60rem each entry has a left margin column holding `line 38` in monospace, like times in a logbook. Entries are separated by thin rules.
- The struck-through original in red with the replacement beside it is the one visual motif. Use `<del>` and `<ins>`, with visible text so it does not depend on colour alone.
- Works at 360px wide with no sideways page scroll: long code wraps. Visible focus style on links. Add a print style.
- Semantic HTML: one h1, h2 per section, lists or articles for entries.

## src/cli.mjs

Add `report [--out <file>]` to the usage text and options. It loads the plan (error when there is none), builds `mutants` from `survivorsFor(plan)` and `loadMutant`, and reads events from `join(config.runsDir, plan.runId + ".jsonl")`, one JSON object per line, skipping blank lines and a broken last line (a killed process can leave one). It writes to `--out`, or by default next to the log as `<runId>.html`, and prints the path.

## test/report.test.mjs

Use `node:test` and `node:assert/strict`, with small hand-made data. Cover:

- grouping and counts for every status
- `workedMs` leaves out the gap between a kill and a resume
- `finished` is false when the last event is not a successful night.end
- `costUnknown` counts attempts with usd 0
- a `<script>` in the original code, the killing input and the explanation comes out escaped
- a PR url that is not https://github.com/ is not made into a link
- a missing check renders as "not recorded", never as passed
- the "Needs you" section is absent when nothing needs a person
