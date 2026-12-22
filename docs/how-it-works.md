# How Mutant Night works

## The problem

A test can run a line without checking it. Coverage counts that line as covered either way. Mutation testing finds the gap: change the line, run the tests, and see if anything fails. If nothing does, the mutant "survived" and that behaviour is untested.

Teams rarely act on the results, because a report with dozens of survivors means an afternoon of dull work for each file. That is the chore this project takes over.

## Who does what

| Role | Runs on | Job | Can't do |
|---|---|---|---|
| Mutator | Stryker | Finds the surviving mutants | |
| Night | Omega workflow | One step per mutant, a checkpoint after each | Judge a test |
| Smith | Tirion | Reads the code and writes one test file | Run commands, edit source |
| Warden | Node, git, `gh` | Proves the test, opens the PR, waits for the gate | Write a test, merge |
| Gate | SonarQube Cloud | Passes or fails each PR | |

The agent that writes a test never decides whether it is good. The Warden doesn't take Tirion's word for anything; it runs the code.

## What counts as proof

1. Only the new test file changed. Any other edit is rolled back and the attempt is rejected.
2. The test passes on the original code.
3. The test fails with the mutant applied.
4. The full suite still passes.

A rejected test goes back to Tirion once, with the reason. After that the mutant is marked for a person.

## Stopping and starting

Progress is saved in two places. Omega writes a checkpoint after every finished mutant, and each mutant has its own record on disk that is updated at every stage. Both are written to a temporary file and renamed, so a kill can't leave half a file.

The worst moment to lose power is while a mutant is sitting in the source file. Every check starts by restoring that file from git, so a resumed night repairs it before doing anything else. `scripts/pull-the-plug.mjs` kills a real night at exactly that moment and checks the recovery.

## Limits

See [Limitations](../README.md#limitations).
