# Brief: how long each night really worked

Build one small script that lists every run log and how long its agents were working. A killed night leaves a gap in its log, and that gap must not count.

## Files

Create `src/hours.mjs` and `test/hours.test.mjs`. Change nothing else. Do not read `targets/`, `node_modules/` or `.state/`. No new dependencies, only Node built-ins. Do not run commands: the tests are run after you finish. Use write_file for new files.

## src/hours.mjs

Run as `node src/hours.mjs`. It reads every `.jsonl` file in `runs/` (the folder next to `src/`), oldest name first, and prints one line each. It only prints when run directly, never when imported.

Export two pure functions that read no files and no clock:

### `summarize(name, text)`

`text` is the content of one log, one JSON object per line. A killed process can leave a broken last line: skip any line that does not parse. Each event has `t` (ISO time) and `kind`.

Return `{ name, startedAt, workedMs, resumes, prs }`:

- `startedAt`: `t` of the first event, or null if there is none
- `workedMs`: a session starts at `night.start` or `night.resume` and lasts until the last event before the next one of those. Sum the sessions.
- `resumes`: number of `night.resume` events
- `prs`: number of different `pr` values in `warden.gate` events whose `status` is `OK`

### `formatLine(summary)`

For example: `2026-12-22T11-43-44-275Z  worked 3 h 30 min  1 resume  15 PRs passed`. Round down to whole minutes. Use `1 resume` / `2 resumes` and `1 PR` / `2 PRs`.

## test/hours.test.mjs

Use `node:test` and `node:assert/strict`. Cover: a gap between a kill and a resume is not counted, a broken last line is skipped, the same PR seen twice counts once, a gate that is not OK does not count, an empty log, and the exact text of `formatLine`.
