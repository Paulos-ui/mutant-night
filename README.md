# Mutant Night

Coverage tells you which lines your tests *ran*. It doesn't tell you whether they'd notice if those lines were wrong.

Mutant Night works that out overnight. It makes small deliberate bugs ("mutants") in your code, finds the ones your test suite doesn't catch, and has a coding agent write the missing test for each. A second agent proves every test is real. By morning, each surviving mutant has either a pull request with a test that kills it, gated by SonarQube, or a note explaining why no test can.

Built for the WeMakeDevs Night Shift hackathon (Sonar × Future AGI), December 2026.

## How a night runs

```
Stryker report ──► Omega workflow (one checkpointed step per surviving mutant)
                        │
                        ├─ Smith ── Tirion (Claude Haiku 5.5) reads the code and writes
                        │           test/mutants/<file>.<key>.test.js
                        │
                        └─ Warden ─ 1. only the new test file changed
                                    2. new test PASSES on the original code
                                    3. new test FAILS with the mutant applied
                                    4. full suite stays green
                                    5. branch + PR on the fork
                                    6. waits for SonarQube Cloud's quality gate on that PR
```

- **Rejected tests go back to Tirion** with the Warden's reason, up to `MN_SMITH_ATTEMPTS` tries. Then the mutant is marked `needs-human`.
- **Equivalent mutants** (changes no input can detect) are flagged as `equivalent`, with Tirion's reasoning, when the Warden's run agrees. No PR is opened for them.
- **Crash-safe.** Omega checkpoints after every mutant, and each mutant's progress is also kept in an on-disk ledger. Kill the process at any point (even while a mutant is written into the source file), run `resume`, and it carries on: the source is restored from git first, finished mutants are skipped, and a test written before the crash is verified instead of paid for twice.
- **One broken mutant doesn't end the night.** It gets three tries, then it is set aside with its error and listed under "Needs you". When different mutants keep failing, the night waits with growing pauses instead of using up the list.
- **Everything is logged** to `runs/<run-id>.jsonl`.

## What has actually been tested

On [validator.js](https://github.com/validatorjs/validator.js) (MIT), forked to [Paulos-ui/validator.js](https://github.com/Paulos-ui/validator.js):

- **Longest night: 6 h 21 min, 63 mutants** ([log](runs/2026-12-23T07-42-10-157Z.jsonl), [morning report](runs/2026-12-23T07-42-10-157Z.html)). 46 became PRs and all 46 passed SonarQube's quality gate. 11 look equivalent, and 6 need a person. I killed it twice in the first 20 minutes to film the plug being pulled. After that it ran 6 h 6 min with nobody touching it, and got through three internet drops by itself. It stopped at Omega's step limit (see Limitations). Tirion cost $0.25 in total.
- The night before: 3 h 30 min, cut short by a PC crash. Every night is listed in [runs/](runs/README.md).
- Stryker on `src/lib/isEmail.js`: 244 mutants, 39 survivors (mutation score 84.0%).
- Mutants killed with tests the Warden verified: `6e8269e22e`, `9be205fc5e`, `2943e7131b`, `034b8ef6e6`, `cb8fa62fde`. These were the first five, from the test runs.
- `64f4119293` (`length > 0` → `length >= 0` on an empty blocklist): Tirion argued it is equivalent, and it ended as `needs-human`. The separate `equivalent` status was added because of this case, and both long nights have used it since.
- [PR #1](https://github.com/Paulos-ui/validator.js/pull/1): SonarQube Cloud analyzed it and the quality gate passed.
- Pull-the-plug drill (`scripts/pull-the-plug.mjs`): night killed with a mutant live in `isEmail.js`. Resume restored the file, reused the test written before the kill, and finished both mutants. **PASS.**

This repository goes through the same gate. [Its first PR](https://github.com/Paulos-ui/mutant-night/pull/1), the morning report Tirion built from [a written brief](briefs/morning-report.md), was rejected by SonarQube Cloud on security. It was merged only after the fixes passed. [Project on SonarQube Cloud](https://sonarcloud.io/summary/overall?id=Paulos-ui_mutant-night&branch=main).

More detail in [docs/how-it-works.md](docs/how-it-works.md).

## Requirements

- Node.js 22.18+. Developed and run on Windows 11 with Node 26; macOS and Linux are untested (set `MN_TIRION` there)
- [Tirion](https://github.com/tirioncode) 0.5+ with an Anthropic key: `tirion auth set anthropic`
- GitHub CLI signed in: `gh auth login`
- A public fork of the target repo, connected to SonarQube Cloud (free plan, Automatic Analysis on)
- The target repo with Stryker set up (`@stryker-mutator/core` 9 and a test runner plugin)

## Setup

```bash
npm install
git clone https://github.com/<you>/validator.js targets/validator
cd targets/validator && npm install && npm install --no-save mocha@10 @stryker-mutator/core@9 @stryker-mutator/mocha-runner@9
cp ../../examples/validator.stryker.conf.json stryker.conf.json
npm run build
npx stryker run stryker.conf.json      # writes reports/mutation/<file>.json
cd ../..
cp .env.example .env                   # optional; defaults point at the setup above
```

`examples/validator.stryker.conf.json` sets `buildCommand: "npx babel src -d ."`, because `test/validators.test.js` tests the built `index.js`. It also leaves out `test/clientSide.test.js`, which checks the minified bundle and never sees mutants.

## Usage

On Windows, `scripts/night.ps1 -Report <stryker.json>` runs a published night in its own window. It keeps the PC awake, resumes after a crash and writes the report at the end.

```bash
# prove tests locally, push nothing
npm run night -- start --report targets/validator/reports/mutation/isEmail.json --limit 5

# the real thing: PRs on the fork, each waiting for the SonarQube gate
npm run night -- start --report targets/validator/reports/mutation/isEmail.json --publish

npm run night -- status     # every planned mutant and where it stands
npm run night -- resume     # after a crash, kill or reboot
npm run night -- report     # one HTML page: what died, what needs you, and the evidence
node src/hours.mjs          # how long each night in runs/ really worked, gaps left out
```

## Configuration

All settings are environment variables with working defaults. See `.env.example`. No secrets go in env files: Anthropic keys live in Tirion's and Omega's own credential stores, SonarQube is read anonymously because the project is public, and GitHub access comes from `gh`.

## Tests

```bash
npm test
```

35 `node:test` tests cover report parsing, mutant patching, stable mutant keys, the SonarQube gate poller, crash and resume, retries and set-aside mutants, git recovery in a throwaway repository, path checks on command-line input, the morning report (including escaping of untrusted code), and the count of hours worked.

## Limitations

- **Speed.** About 10–18 minutes per mutant on the development machine (8 GB RAM, slow network). In a traced run Tirion took ~4 minutes to reach its first model request, and the Warden's three test runs took 1–4 minutes. That means roughly 20–35 mutants in six hours, run one at a time.
- **63 mutants per night.** Omega allows 64 workflow steps in a run by default, and I haven't raised that yet. A longer list stops there, and `resume` can't get past it, so the rest needs a new `start`.
- **SonarQube Vortex isn't used.** Tirion's built-in SonarQube integration needs a paid SonarQube Cloud plan. The Warden reads the PR's quality gate from SonarQube's public API instead.
- **One target so far.** The test command and suite layout are configurable, but only validator.js (mocha + Babel) has been run.
- **No auto-merge.** PRs stop at a passed gate and wait for a person.
- Equivalence is a judgement: Tirion argues it, and the Warden only confirms the test can't tell the versions apart.

## Credits

- [validator.js](https://github.com/validatorjs/validator.js), MIT
- [StrykerJS](https://stryker-mutator.io/), Apache-2.0
- [Omega](https://www.npmjs.com/package/@future-agi/omega-core) by Future AGI
- [Tirion](https://github.com/tirioncode) and [SonarQube Cloud](https://sonarcloud.io) by Sonar
- Mutation-guided test generation follows the idea of Meta's ACH work ("Mutation-Guided LLM-based Test Generation at Meta", 2025).

AI tools used besides Tirion: Claude Code, for planning, code and docs, and ElevenLabs, for the voice, music and drawings in the demo video.

By [Paulos-ui](https://github.com/Paulos-ui).

## License

MIT
