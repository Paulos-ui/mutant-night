import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

// A throwaway git repo stands in for the target, and all state goes to a temp folder.
const target = mkdtempSync(join(tmpdir(), "mn-target-"));
process.env.MN_TARGET_DIR = target;
process.env.MN_STATE_DIR = mkdtempSync(join(tmpdir(), "mn-state-"));
const { BACKOFF_MS, keepGoing } = await import("../src/resilience.mjs");
const { loadMutant, setAside } = await import("../src/ledger.mjs");
const { neverReachedModel } = await import("../src/pipeline.mjs");
const { recoverTarget, testContent } = await import("../src/warden.mjs");

function harness(handle) {
  const seen = { waits: [], events: [], recovered: [], aside: [] };
  const run = keepGoing(handle, {
    log: { event: (kind, data) => seen.events.push({ kind, ...data }) },
    recover: async (key) => { seen.recovered.push(key); },
    setAside: (key) => { seen.aside.push(key); return { status: "pending", failure: {} }; },
    wait: async (ms) => { seen.waits.push(ms); },
  });
  return { run, seen };
}

test("one mutant that always throws is set aside and the night moves on", async () => {
  const { run, seen } = harness(async (key) => { if (key === "bad") throw new Error("boom"); return { status: "done" }; });
  assert.equal((await run("a")).status, "done");
  assert.ok((await run("bad")).failure);
  assert.equal((await run("c")).status, "done");
  assert.deepEqual(seen.aside, ["bad"]);
  assert.deepEqual(seen.recovered, ["bad", "bad", "bad"]);
  assert.deepEqual(seen.waits, BACKOFF_MS.slice(0, 2));
  assert.equal(seen.events.filter((e) => e.kind === "mutant.error").length, 3);
});

test("a passing error is retried and leaves nothing set aside", async () => {
  let calls = 0;
  const { run, seen } = harness(async () => { if (++calls === 1) throw new Error("blip"); return { status: "done" }; });
  assert.equal((await run("a")).status, "done");
  assert.equal(calls, 2);
  assert.deepEqual(seen.aside, []);
});

test("an outage is waited out with growing pauses, then stops the night instead of using up the list", async () => {
  const { run, seen } = harness(async () => { throw new Error("offline"); });
  await run("a");
  await assert.rejects(run("b"), /offline/);
  assert.deepEqual(seen.aside, ["a"]);
  assert.deepEqual(seen.waits, [BACKOFF_MS[0], BACKOFF_MS[1], BACKOFF_MS[3], BACKOFF_MS[4]]);
});

test("a Tirion run that never reached the model is told apart from a bad attempt", () => {
  const none = { ok: false, wroteTest: false, timedOut: false, usd: 0, tokens: { input: 0 } };
  assert.equal(neverReachedModel(none), true);
  for (const real of [{ ok: true }, { wroteTest: true }, { timedOut: true }, { usd: 0.004 }, { tokens: { input: 900 } }]) {
    assert.equal(neverReachedModel({ ...none, ...real }), false, JSON.stringify(real));
  }
});

test("setAside keeps the mutant's stage and records why", () => {
  const s = { key: "abc", file: "src/x.js", start: { line: 3 } };
  setAside(s, new Error("push refused"));
  assert.equal(loadMutant(s).status, "pending");
  assert.equal(loadMutant(s).failure.message, "push refused");
});

test("after a failed push the proven test is recovered from its branch, and clean-up restores the source", async () => {
  const git = (...a) => { const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "core.autocrlf=false", ...a], { cwd: target, encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); return r.stdout; };
  git("init", "-q", "-b", "master");
  git("config", "core.autocrlf", "false");
  mkdirSync(join(target, "src"));
  writeFileSync(join(target, "src", "x.js"), "original\n");
  git("add", "."); git("commit", "-q", "-m", "base");

  const testFile = "test/mutants/x.abc.test.js";
  git("switch", "-q", "-c", "mutant-night/abc");
  mkdirSync(join(target, "test", "mutants"), { recursive: true });
  writeFileSync(join(target, testFile), "proven\n");
  git("add", "."); git("commit", "-q", "-m", "test");
  git("switch", "-q", "master");
  assert.equal(existsSync(join(target, testFile)), false);
  assert.equal(String(await testContent("mutant-night/abc", testFile)), "proven\n");
  await assert.rejects(testContent("mutant-night/none", testFile), /neither on disk/);

  writeFileSync(join(target, "src", "x.js"), "mutated\n");
  git("add", ".");
  await recoverTarget({ file: "src/x.js" });
  assert.equal(readFileSync(join(target, "src", "x.js"), "utf8"), "original\n");
  assert.equal(git("status", "--porcelain"), "");
});
