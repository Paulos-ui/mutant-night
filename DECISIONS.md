# Decisions

## 2026-12-18: Concept: Mutant Night
Chosen over Hotspot Court (security hotspot courtroom) and Day One (runs the setup docs literally overnight).

**Idea:** Mutation testing is the honest measure of test quality, but it takes hours, so nobody runs it in CI. That makes it a real night-shift job. Agent team:
- **Scout:** reads SonarQube measures (complexity, coverage, duplication) and ranks risky files.
- **Mutator:** runs Stryker file by file and saves progress after each mutant (a small planted bug).
- **Smith:** hands each surviving mutant (a bug no test caught) to Tirion, which writes a test that catches it.
- **Warden:** merges only if the new test catches the mutant, the existing tests pass and the SonarQube quality gate is green.
- **Morning report:** mutation score before and after, each caught mutant linked to its test and PR, and what needs a human.

**Why:**
- The proof is objective (each mutant is caught or it isn't).
- The idea isn't on the sponsor's list.
- The 6-hour run is long for a real reason.
- The resume demo is clear: "resumed at mutant 413 of 900".

**Prior art:** mutation-guided test generation has been published before (Meta research). What's different here is running it as a resumable overnight agent team behind a SonarQube gate.

**Environment:** Windows 11 + WSL Ubuntu, Node 26, gh CLI, no Docker.

## 2026-12-19: Run natively on Windows, not WSL
- This PC has 8 GB RAM with about 1.3 GB free and 4 logical cores. The WSL VM timed out at start (`Wsl/Service/CreateInstance/ERROR_TIMEOUT`).
- Omega 1.5.0 works on Windows: `omega doctor` gave 10 ok, 2 warn, 0 fail. The warnings were "no model connected" and "no Linux network sandbox", and we don't use that sandbox.
- Omega is installed in the project only, never globally. The published `@future-agi/omega-core` exports everything recipe 39 uses (`AgentWorkflowRunner`, `defineWorkflow`, `toolStep`, `agentStep`, checkpoints via `onEvent`).

## 2026-12-19: Pull-the-plug spike passes on Windows
`.spike/omega/plug-test.mjs`: a 5-step workflow ran in a child process and was killed with SIGKILL during step 3, then resumed from `checkpoint.json`.
- Result: m1 = 1 call, m2 = 1, m3 = 2, m4 = 1, m5 = 1, status `succeeded`.
- Finished steps never re-ran. The interrupted step does re-run (Omega warns `OMEGA_WORKFLOW_TOOL_JOURNAL_ABSENT`).
- **Design rule:** every per-mutant step must be safe to repeat. Use deterministic branch names, skip a PR if its branch already exists, and write the test file to a fixed path. Do this, or add Omega's tool journal.

## 2026-12-19: Tirion
- The installer (`install.ps1`) was reviewed before running. It downloads only from github.com/tirioncode, checks SHA-256 plus SonarSource's Authenticode signature, and needs no admin rights.
- Installed CLI only with `-NoApp` to save RAM. Version 0.5.0.983.

## 2026-12-19: Model: Claude Haiku 5.5 only
- Model ID `claude-haiku-5-5`, at $0.10 in and $0.50 out per million tokens (list price, Nov 2026). Estimated cost of a 6-hour run is about $0.30–$1.
- Chosen to keep spend minimal.
- Risk: Haiku's tests may fail the Warden's checks more often than a larger model's would. Measure the kill rate on the first 10 surviving mutants before the overnight run and record the number here.
- API key is stored only via `omega login anthropic` and Tirion's own setup. Never as a global `ANTHROPIC_API_KEY`, which every other tool on the machine would pick up and bill. Never in the repo.

## 2026-12-19: Haiku call verified on Windows
- `omega chat --backend anthropic --model claude-haiku-5-5 --json "<prompt>"` returned "ok". The model reported was `claude-haiku-5-5`.
- The key is stored in `~\.omega\connect.json` via `omega login`. It isn't in the repo or the environment.
- Chat mode adds about 9.7K tokens of its own system prompt per turn. **The agents will not use `omega chat`.** They use the SDK (`OmegaRuntime` and the workflow runner) with short prompts.
- `omega agents run` reads only `ANTHROPIC_API_KEY` from the environment. If we need it, set the key only in the child process's environment, loaded from a git-ignored `.env`, never machine-wide.

## 2026-12-20: Tirion 0.5.0 headless capabilities (from `tirion --help`)
- `tirion --prompt "<task>"` runs one task with no interface. `-C <dir>` sets the workspace.
- `--format result-json` (one JSON object) or `jsonl` (a stream), plus `--result-file <f>`.
- `--build-provider-profile anthropic --build-base-model <model>` picks the model per run, so Haiku is pinned.
- `--timeout <s>` bounds the run (exit code 143 on timeout). `--max-model-requests <n>` caps requests per turn.
- `--prompt-permission-mode fail-on-ask` means the run never approves something unattended. `--deny-tool` / `--allow-tool` restrict tools.
- `--output-schema <json>` makes the answer match a JSON schema, so Smith can return structured results.
- **Vortex** is Tirion's SonarQube integration. It connects to SonarQube Cloud and has two parts:
  - Guide: pulls coding guidelines before edits.
  - Verify: analyzes the files a task changed when the task completes.

  Headless runs need `tirion vortex setup` done once beforehand; `tirion vortex status` checks it. This is the "Tirion makes sure the code is right" half of the Best tier.
- Credentials: `tirion auth set anthropic` puts the key in Windows' protected credential store. I run it by hand so the key never lands in a log or a script.

## Open decisions
- Target repo: the agents work on a fork of a mid-sized MIT TypeScript library, or on code in this repo.
- Model provider for Tirion and Omega, and the token cap per night.

## 2026-12-20: Tirion headless on Haiku verified
- `tirion --prompt ... --build-provider-profile anthropic --build-base-model claude-haiku-5-5 --format result-json` returned `completed`, answer "ok.", no tool calls.
- Cost: 16,520 input tokens (16,516 from cache, Tirion's own system prompt) and 5 output, about $0.00017. Wall time 1m 40s on this network.
- Gotcha: if `ANTHROPIC_BASE_URL` is set in the environment, Tirion sends requests there and gets 404. The orchestrator must start Tirion with that variable (and `ANTHROPIC_AUTH_TOKEN` / `ANTHROPIC_API_KEY`) removed from the child environment. Tirion's key comes from its own credential store.
- Per-mutant budget: plan around ~2 minutes and a few cents per Tirion call; use `--timeout` and `--max-model-requests` caps.

## 2026-12-20: Target repo is validator.js (MIT, 13.15.35)
- Stryker 9.6.1 sample on `src/lib/isEmail.js` alone: 244 mutants, 203 killed, 2 timeouts, **39 survived** (score 84.0%). 6m 38s total, including a one-time Babel rebuild of ~2.5 min; about 1 s per mutant after that, 15 tests per mutant on average.
- Survivors are real test gaps, e.g. dropping the `^` or `$` anchor from the quoted-local-part regex goes undetected.
- Why it fits: 104 small one-function files, plain JS, fast tests. Tirion at ~2 min per survivor makes 39 survivors from one file alone about 80 min, so the whole library easily fills a 6-hour night.
- Setup needed in the fork: mocha 10 (repo pins 6; Stryker's runner needs 7.2+), `buildCommand: npx babel src -d .` because `test/validators.test.js` tests the built `index.js`, and leave `test/clientSide.test.js` out of the Stryker run (it checks the minified bundle, which carries no mutants).
- dinero.js not timed: TypeScript monorepo whose npm workspaces include docs and examples; the install alone would cost too much on this network and RAM. Dropped.
- 2026-12-20: forked to https://github.com/Paulos-ui/validator.js (public, default branch `master`). Local clone in `targets/validator`: `origin` = fork, `upstream` = validatorjs. Agents open PRs against the fork only, never upstream.
- Assumption to confirm: the "public repo started during the hackathon" rule applies to the Mutant Night repo itself (the agents), not to the fork, which carries validator.js's history.

## 2026-12-20: SonarQube Cloud connected; Vortex not available on Free
- SonarQube Cloud: organization `paulos-ui`, project `Paulos-ui_validator.js`, Free plan, Automatic Analysis on, new code = previous version. First analysis done; gate "Not computed" until the next push.
- `tirion vortex setup --cloud eu --organization paulos-ui --project Paulos-ui_validator.js` accepted the token but refused: "Vortex is not enabled for the organization ... nothing was saved".
- Sonar docs: "Vortex requires a separate subscription to your SonarQube Cloud Enterprise plan or annual Team plan. To trial or purchase Vortex, contact our Sales team." It also expects CI-based analysis. So no Vortex on the Free plan.
- Decision: the SonarQube gate is enforced by the Warden, not by Vortex. Tirion writes the test, the Warden pushes a branch and opens a PR on the fork, SonarQube Cloud's automatic analysis checks the PR, and the Warden reads `api/qualitygates/project_status?projectKey=...&pullRequest=N` (public project, no token needed). No merge unless it is `OK`. This still meets the "Best" tier rule: every change goes through Tirion and nothing merges until SonarQube passes.
- Open: ask in the hackathon Discord whether Sonar gives participants Vortex access. If yes, add `tirion vortex setup` back as an extra check before the PR.

## 2026-12-20: First mutant killed end to end (local, no push)
- Code: `src/` = mutants (report parsing, patching, stable keys), smith (Tirion), warden (prove, publish, SonarQube gate), pipeline (per-mutant stages with an on-disk ledger in `.state/mutants/`), workflow (Omega: one tool step per mutant, checkpoint to `.state/checkpoint.json`), cli (`start`, `resume`, `status`). Run log per night in `runs/<runId>.jsonl`.
- Unit tests (`npm test`, node:test): 9 pass, including a crash-mid-mutant then resume test that checks finished mutants never re-run.
- Live run on `6e8269e22e` (isEmail.js:38, `/^"(.+)"$/` -> `/^"(.+)"/`): Tirion wrote `test/mutants/isEmail.6e8269e22e.test.js` (display name with text after the quoted part must be invalid). Warden: passes on original, fails on mutant, full suite 320 passing, no stray edits, source restored. Total 12m 45s (Tirion 9m 19s, Warden 3m 15s).
- Problems seen: Tirion exited 1 after 559 s with no result JSON, so cost was not captured; its first `apply_patch` failed on a control character, then `write_file` worked. Fixes: raw Tirion stdout/stderr kept per attempt in `.state/tirion/`, cost read from stderr when JSON is missing, CR stripped from the brief. Root cause of exit 1 still to check on the next run.
- Pace: ~13 min per mutant means ~28 mutants in a 6-hour night, single-threaded. Enough; parallelism not needed.
- 2026-12-20: published. PR https://github.com/Paulos-ui/validator.js/pull/1 (branch `mutant-night/6e8269e22e`, one file: the new test). SonarQube Cloud analyzed the PR itself (`api/project_pull_requests/list` shows PR 1, commit b442531, analysed 21:40:46Z); gate OK on all five new-code conditions, GitHub check "SonarCloud Code Analysis" = SUCCESS, bot comment posted. Publish run: 95 s, no Tirion call (test already proven). PR left open; the agents do not merge yet.

## 2026-12-20: Pull-the-plug drill passes on a real night
- `scripts/pull-the-plug.mjs` starts a night, waits until the Warden has written a mutant into `src/lib/isEmail.js`, then kills the whole process tree (`taskkill /T /F`: node and any Tirion child), then runs `resume`.
- Run (mutants 9be205fc5e and 2943e7131b): killed at 21:56:55 with the mutant live in the source file. Resume continued from Omega's checkpoint, the Warden put the source back from git before anything else, reused Tirion's test from before the kill (`warden.leftover`, no second Tirion call), verified it, then did mutant 2. Result: PASS, both killed, source clean, no finished mutant re-sent to Tirion. 30.5 min in total.
- Found by the drill: every Tirion call so far ended with our hard timeout. Its last action was `npx mocha` in its own shell, so no result JSON and no cost. (Corrected on 2026-12-21: the trace showed slow start-up and exit used up the limit; the shell call was not proven to hang.) Fix: Tirion runs with `--deny-tool shell*` and `--deny-tool apply_patch` (apply_patch failed on new files every time; write_file works) and the brief says not to run commands. The Warden is the only thing that runs tests.

## 2026-12-21: Tirion finishes cleanly; three more robustness fixes
- Trace (`scripts/trace-tirion.mjs`, Tirion `--format jsonl` with timestamps): 95 s before the session opens, ~135 s more before the first model request, ~225 s of real work (3 model requests, 3 file reads, 1 write), ~60 s to exit. The earlier runs were cut off by our 9-minute limit just before finishing.
- Limits now: Tirion `--timeout 600`, plus 300 s of grace in our outer limit. `--no-memory-auto-save` added (the memory pass held runs open). Result: mutant `cb8fa62fde` (isEmail.js:92, `>` -> `>=` on the 254-character limit), Tirion exit 0, outcome completed, $0.0041, 72.6K input tokens (52.4K cached), 2.1K output, 13m 51s with 0.6-0.9 GB RAM free.
- Tirion's structured output now includes `equivalent`. Prompted by mutant `64f4119293`: Tirion argued it was equivalent and the Warden saw its test pass either way, but there was no status for that yet, so a second attempt ran, timed out, and it ended as `needs-human`. The new `equivalent` path has not run on a live mutant yet.
- Stale `.git/index.lock` in the target (left at 00:35 during a Tirion run) blocked the Warden. The Warden now clears a lock older than 2 minutes before restoring the source.
- Babel compile cache turned back on for the Warden's test runs. It keys on mtime, and writing or restoring a mutant changes the mtime, so it can't serve stale code. With the cache off, one check ran past 10 minutes and was cut off; with it on, the same check (three test runs) took 251 s. Earlier checks took 50-195 s, so free memory matters at least as much as the cache.
- Errors inside a mutant step are now written to the run log (`mutant.error`, with stack) and printed. Before, a failed step only showed as "workflow failed".
- Memory is the real constraint: with <1 GB free, Node start-up alone takes ~3 minutes. Before the 6-hour run, close everything else.

## 2026-12-22: One broken mutant no longer ends the night
- Before: any exception in a mutant step failed the Omega workflow. A leftover git lock stopped a run this way on 2026-12-21.
- Now each mutant gets three tries. If it still fails it is set aside with the error, keeps its stage in the ledger, and shows under "Needs you" in the report. The night moves on.
- Pauses grow with the number of failures in a row across the night: 30 s, 5, 15, 30 and 60 min. If different mutants keep failing, the cause is the network or the machine, so the night waits instead of using up the list. When the pauses run out it stops, and `resume` starts at that mutant.
- A Tirion run that used no tokens, wrote nothing and didn't time out never reached the model. It counts as an error to retry, not as one of the mutant's two attempts.
- A failed push can be retried: the proven test is read back from its local branch if switching branches took it off disk.

## 2026-12-22: Longer time limit per test
- A busy PC made one of validator.js's own tests pass its 2 s limit, so the Warden rejected a new test that had nothing to do with it. The Warden now runs mocha with `--timeout 20000`. A test that hangs still fails.

## 2026-12-23: The 6-hour night, and a step limit I didn't know about
- `2026-12-23T07-42-10-157Z`: 147 mutants planned, 63 handled in 6 h 21 min. 46 PRs with a passed gate, 11 equivalent, 6 for me. From 08:02 to 14:08 UTC it ran without a restart.
- It ended with "workflow failed" and no cause. `AgentWorkflowRunner` defaults to `maxSupersteps: 64`, and one step per mutant plus the input step makes 63 mutants the most a run can do. Resuming doesn't reset the count.
- Fixed the same day: `maxSupersteps` is now set from the length of the list, and `superstepBudget: "per-invocation"` gives every resume a fresh count. Without that second setting a resumed night runs out one step early. A test runs 70 steps, crashes at the 67th and resumes.
- Three internet drops were handled by the retry pauses. No proven test was lost.
- `src/hours.mjs` prints how long each night worked, leaving out the gaps between a kill and a resume.
