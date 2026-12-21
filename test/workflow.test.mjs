import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

// Point all state at a throwaway folder before the modules read their config.
process.env.MN_STATE_DIR = mkdtempSync(join(tmpdir(), "mn-state-"));
process.env.MN_RUNS_DIR = mkdtempSync(join(tmpdir(), "mn-runs-"));
const { nightRunner, nightWorkflow, loadCheckpoint } = await import("../src/workflow.mjs");
const { sonarGate } = await import("../src/warden.mjs");

test("a night that dies mid-mutant resumes at that mutant without redoing finished ones", async () => {
  const keys = ["aaa", "bbb", "ccc"];
  const calls = [];
  let crash = true;
  const handle = async (key) => {
    calls.push(key);
    if (key === "bbb" && crash) throw new Error("power cut");
    return { status: "done", costUsd: 0.01 };
  };

  const first = await nightRunner(handle).run(nightWorkflow(keys), { input: { runId: "t" } }).catch((e) => ({ status: "failed", e }));
  assert.notEqual(first.status, "succeeded");
  const cp = loadCheckpoint();
  assert.ok(cp, "a checkpoint was written");
  assert.ok(cp.completedNodeIds.includes("m_aaa"));
  assert.ok(!cp.completedNodeIds.includes("m_bbb"));

  crash = false;
  const resumed = await nightRunner(handle).resume(nightWorkflow(keys), { input: { runId: "t" } }, { checkpoint: cp });
  assert.equal(resumed.status, "succeeded");
  assert.deepEqual(calls.filter((k) => k === "aaa").length, 1, "finished mutant never re-ran");
  assert.deepEqual(calls.filter((k) => k === "ccc").length, 1);
});

test("sonarGate waits through NONE and returns the PR's gate status", async () => {
  const answers = ["NONE", "NONE", "OK"];
  const urls = [];
  const fakeFetch = async (url) => {
    urls.push(url);
    return { ok: true, json: async () => ({ projectStatus: { status: answers.shift(), conditions: [] } }) };
  };
  const gate = await sonarGate(42, { everyMs: 1, timeoutMs: 5_000, fetchImpl: fakeFetch });
  assert.equal(gate.status, "OK");
  assert.equal(urls.length, 3);
  assert.match(urls[0], /pullRequest=42/);
});

test("sonarGate gives up with TIMEOUT instead of hanging the night", async () => {
  const fakeFetch = async () => ({ ok: true, json: async () => ({ projectStatus: { status: "NONE" } }) });
  const gate = await sonarGate(7, { everyMs: 1, timeoutMs: 20, fetchImpl: fakeFetch });
  assert.equal(gate.status, "TIMEOUT");
});
