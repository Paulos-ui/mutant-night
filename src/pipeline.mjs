import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { config } from "./config.mjs";
import { TERMINAL, loadMutant, saveMutant } from "./ledger.mjs";
import { testFileFor } from "./mutants.mjs";
import { smith } from "./smith.mjs";
import { publish, restoreSource, sonarGate, verify } from "./warden.mjs";

function prBody(s, rec) {
  const last = rec.attempts.at(-1);
  return [
    `Mutation testing found that this change to \`${s.file}\` (line ${s.start.line}) went unnoticed by the test suite:`,
    "",
    "```diff",
    `- ${s.original}`,
    `+ ${s.replacement}`,
    "```",
    "",
    `This PR adds \`${testFileFor(s)}\`, which passes on the current code and fails when that change is applied.`,
    last?.report?.killing_input ? `\nInput that tells them apart: \`${String(last.report.killing_input).slice(0, 300)}\`` : "",
    last?.report?.explanation ? `\n${String(last.report.explanation).slice(0, 600)}` : "",
    "",
    "Checks run before this PR was opened:",
    `- new test passes on the original code: ${rec.verify.checks.passesOnOriginal ? "yes" : "no"}`,
    `- new test fails with the mutation applied: ${rec.verify.checks.failsOnMutant ? "yes" : "no"}`,
    `- full suite: ${rec.verify.checks.suiteSummary || "green"}`,
    "",
    "Test written by Tirion; merge waits for the SonarQube Cloud quality gate on this PR.",
  ].join("\n");
}

export const neverReachedModel = (out) => !out.ok && !out.wroteTest && !out.timedOut && !out.tokens.input && !out.usd;

/**
 * Take one surviving mutant as far as it can go. Every stage reads and writes the
 * ledger first, so calling this again after a crash resumes instead of repeating work.
 * @param {import("./mutants.mjs").Survivor} s
 * @param {{publish: boolean, log: {event: Function}}} opts
 */
export async function handleMutant(s, { publish: doPublish, log }) {
  let rec = loadMutant(s);
  if (TERMINAL.has(rec.status) && !(rec.status === "verified-local" && doPublish)) {
    log.event("mutant.skip", { key: s.key, status: rec.status });
    return rec;
  }
  // A test proven in an earlier local-only run can go straight to publishing.
  if (rec.status === "verified-local") rec.status = "verified";
  delete rec.failure;
  log.event("mutant.start", { key: s.key, file: s.file, line: s.start.line, mutator: s.mutator, status: rec.status });
  const testFile = testFileFor(s);

  // Smith + Warden loop: Tirion writes, the Warden judges, the reason feeds the next attempt.
  while (rec.status === "pending") {
    const leftover = existsSync(join(config.targetDir, testFile));
    if (!leftover) {
      if (rec.attempts.length >= config.smithAttempts) {
        rec.status = "needs-human";
        saveMutant(rec);
        log.event("mutant.needs-human", { key: s.key, reason: rec.verify?.reason });
        return rec;
      }
      log.event("smith.start", { key: s.key, attempt: rec.attempts.length + 1 });
      const out = await smith(s, { previous: rec.verify?.reason });
      // No tokens, no test and no timeout: Tirion never reached the model (no network, no
      // credit, not installed). That says nothing about the mutant, so don't spend an attempt.
      if (neverReachedModel(out)) throw new Error(`Tirion never reached the model: ${out.error ?? `exit code ${out.exitCode}`}`);
      rec.attempts.push({ at: new Date().toISOString(), ...out });
      rec.costUsd = +(rec.costUsd + out.usd).toFixed(6);
      saveMutant(rec);
      log.event("smith.done", { key: s.key, ok: out.ok, seconds: out.seconds, usd: out.usd, wroteTest: out.wroteTest, error: out.error });
    } else {
      log.event("warden.leftover", { key: s.key, testFile });
    }

    log.event("warden.verify", { key: s.key });
    rec.verify = await verify(s, testFile);
    log.event("warden.verdict", { key: s.key, verdict: rec.verify.verdict, reason: rec.verify.reason });
    if (rec.verify.verdict === "killed") {
      rec.status = "verified";
    } else {
      rmSync(join(config.targetDir, testFile), { force: true });
      // Tirion argued no input can tell the two versions apart, and the Warden's run agrees
      // (the test passes either way). Flag it for a human instead of paying for more attempts.
      const claim = rec.attempts.at(-1)?.report;
      if (claim?.equivalent === true && rec.verify.checks.passesOnOriginal && rec.verify.checks.failsOnMutant === false) {
        rec.status = "equivalent";
        rec.equivalentReason = String(claim.explanation ?? "").slice(0, 1000);
        log.event("mutant.equivalent", { key: s.key, reason: rec.equivalentReason });
      }
    }
    saveMutant(rec);
  }
  // Equivalent or given up: nothing to publish.
  if (rec.status !== "verified" && rec.status !== "published") {
    await restoreSource(s);
    return rec;
  }
  if (!doPublish) {
    rec.status = "verified-local";
    saveMutant(rec);
    return rec;
  }

  if (rec.status === "verified") {
    const title = `test: cover ${s.file.split("/").pop()} line ${s.start.line} (${s.mutator} mutant ${s.key})`;
    rec.pr = await publish(s, testFile, { title, body: prBody(s, rec) });
    rec.status = "published";
    saveMutant(rec);
    log.event("warden.pr", { key: s.key, ...rec.pr });
  }

  if (rec.status === "published") {
    log.event("warden.gate.wait", { key: s.key, pr: rec.pr.pr });
    rec.gate = await sonarGate(rec.pr.pr);
    rec.status = rec.gate.status === "OK" ? "done" : "gate-failed";
    saveMutant(rec);
    log.event("warden.gate", { key: s.key, pr: rec.pr.pr, status: rec.gate.status });
  }
  await restoreSource(s);
  return rec;
}
