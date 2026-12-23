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

  const first = await nightRunner(handle, keys.length).run(nightWorkflow(keys), { input: { runId: "t" } }).catch((e) => ({ status: "failed", e }));
  assert.notEqual(first.status, "succeeded");
  const cp = loadCheckpoint();
  assert.ok(cp, "a checkpoint was written");
  assert.ok(cp.completedNodeIds.includes("m_aaa"));
  assert.ok(!cp.completedNodeIds.includes("m_bbb"));

  crash = false;
  const resumed = await nightRunner(handle, keys.length).resume(nightWorkflow(keys), { input: { runId: "t" } }, { checkpoint: cp });
  assert.equal(resumed.status, "succeeded");
  assert.deepEqual(calls.filter((k) => k === "aaa").length, 1, "finished mutant never re-ran");
  assert.deepEqual(calls.filter((k) => k === "ccc").length, 1);
});

test("a night longer than Omega's default 64 steps runs, and resumes past step 64", async () => {
  const keys = Array.from({ length: 70 }, (_, i) => `k${i}`);
  const calls = [];
  let crash = true;
  const handle = async (key) => {
    calls.push(key);
    if (key === "k66" && crash) throw new Error("power cut");
    return { status: "done", costUsd: 0 };
  };

  await nightRunner(handle, keys.length).run(nightWorkflow(keys), { input: { runId: "long" } }).catch(() => {});
  assert.equal(calls.at(-1), "k66", "the first run got past step 64");

  crash = false;
  const resumed = await nightRunner(handle, keys.length).resume(nightWorkflow(keys), { input: { runId: "long" } }, { checkpoint: loadCheckpoint() });
  assert.equal(resumed.status, "succeeded");
  assert.equal(new Set(calls).size, 70);
  assert.equal(calls.length, 71, "only the interrupted mutant ran twice");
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
