import assert from "node:assert/strict";
import { test } from "node:test";
import { buildReport, renderReport } from "../src/report.mjs";

const plan = { runId: "2025-01-02T22-10-00-000Z", keys: [], publish: false, createdAt: "2025-01-02T22:10:00.000Z" };
const survivor = (n, extra = {}) => ({ key: `k${n}`, file: `src/f${n}.js`, mutator: "Regex", start: { line: 10 + n, column: 3 }, original: "a", replacement: "b", sourceLine: "x", ...extra });
const mut = (status, n, record = {}) => ({ survivor: survivor(n), record: { key: `k${n}`, status, attempts: [], costUsd: 0, ...record } });
const at = (t) => `2025-01-02T${t}.000Z`;

test("groups every status and counts them", () => {
  const statuses = ["done", "published", "verified", "verified-local", "equivalent", "gate-failed", "needs-human", "queued", undefined];
  const m = buildReport({ plan, mutants: statuses.map((s, i) => mut(s, i + 1)), events: [] });
  assert.deepEqual(m.counts, { total: 9, killed: 4, equivalent: 1, needsYou: 2, pending: 2 });
  assert.deepEqual(m.groups.killed.map((g) => g.record.status), ["done", "published", "verified", "verified-local"]);
  assert.deepEqual(m.groups.needsYou.map((g) => g.record.status), ["gate-failed", "needs-human"]);
  assert.deepEqual(m.groups.equivalent.map((g) => g.survivor.key), ["k5"]);
  assert.deepEqual(m.groups.pending.map((g) => g.record.status ?? null), ["queued", null]);
  assert.equal(m.startedAt, null);
  assert.equal(m.finished, false);
});

test("workedMs leaves out the gap between a kill and a resume", () => {
  const events = [
    { t: at("22:00:00"), kind: "night.start" },
    { t: at("22:10:00"), kind: "mutant.error", key: "k1" },
    { t: at("23:00:00"), kind: "night.resume" },
    { t: at("23:05:00"), kind: "night.end", workflowStatus: "succeeded" },
  ];
  const m = buildReport({ plan, mutants: [], events });
  assert.equal(m.workedMs, 15 * 60_000);
  assert.equal(m.resumes, 1);
  assert.equal(m.finished, true);
  assert.equal(m.startedAt, events[0].t);
  assert.equal(m.endedAt, events[3].t);
});

test("finished is false unless the last event is a successful night.end", () => {
  const start = { t: at("22:00:00"), kind: "night.start" };
  const failed = [start, { t: at("22:05:00"), kind: "night.end", workflowStatus: "failed" }];
  const cut = [start, { t: at("22:05:00"), kind: "mutant.error" }];
  assert.equal(buildReport({ plan, mutants: [], events: failed }).finished, false);
  assert.equal(buildReport({ plan, mutants: [], events: cut }).finished, false);
});

test("costUnknown counts attempts whose usd is 0 or missing", () => {
  const mutants = [
    mut("done", 1, { costUsd: 0.3, attempts: [{ ok: true, usd: 0.3 }, { ok: false, usd: 0 }] }),
    mut("queued", 2, { costUsd: 0.2, attempts: [{ ok: false }] }),
  ];
  const m = buildReport({ plan, mutants, events: [] });
  assert.equal(m.costUnknown, 2);
  assert.equal(m.costUsd, 0.5);
});

test("code, inputs and explanations are escaped", () => {
  const mutants = [
    {
      survivor: survivor(1, { original: "<script>alert(1)</script>" }),
      record: { key: "k1", status: "done", costUsd: 0, attempts: [{ ok: true, usd: 1, testFile: "t", report: { killing_input: "<script>x()</script>", equivalent: false, explanation: "" } }] },
    },
    {
      survivor: survivor(2, { replacement: "<img src=x onerror=alert(1)>" }),
      record: { key: "k2", status: "equivalent", costUsd: 0, attempts: [{ ok: true, usd: 1, testFile: "t", report: { equivalent: true, explanation: '<b>same</b> & "quoted"' } }] },
    },
  ];
  const html = renderReport(buildReport({ plan, mutants, events: [] }));
  assert.equal(html.includes("<script"), false);
  assert.equal(html.includes("<img"), false);
  assert.equal(html.includes("<b>same"), false);
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(html.includes("&lt;b&gt;same&lt;/b&gt; &amp; &quot;quoted&quot;"));
});

test("only a github.com https PR url becomes a link", () => {
  const bad = [mut("published", 1, { pr: { pr: 3, url: "https://evil.example/pull/3" } })];
  const good = [mut("published", 2, { pr: { pr: 4, url: "https://github.com/o/r/pull/4" } })];
  const badHtml = renderReport(buildReport({ plan, mutants: bad, events: [] }));
  const goodHtml = renderReport(buildReport({ plan, mutants: good, events: [] }));
  assert.equal(badHtml.includes("href="), false);
  assert.ok(badHtml.includes("PR #3"));
  assert.ok(goodHtml.includes('<a href="https://github.com/o/r/pull/4">PR #4</a>'));
});

test("a missing check renders as not recorded, never as passed", () => {
  const mutants = [mut("done", 1, { verify: { verdict: "killed", reason: "", checks: { passesOnOriginal: true, failsOnMutant: true } } })];
  const html = renderReport(buildReport({ plan, mutants, events: [] }));
  assert.ok(html.includes('Passes on the original: <span class="passed">passed</span>'));
  assert.ok(html.includes("Full suite passes: not recorded"));
  assert.equal(html.match(/class="passed"/g).length, 2);
});

test("Needs you is shown only when something needs a person", () => {
  const none = renderReport(buildReport({ plan, mutants: [mut("done", 1)], events: [] }));
  assert.equal(none.includes("Needs you"), false);
  const some = renderReport(buildReport({ plan, mutants: [mut("gate-failed", 1, { gate: { status: "ERROR" } })], events: [] }));
  assert.ok(some.includes("Needs you"));
  assert.ok(some.includes("SonarQube gate ERROR"));
});

test("a failed gate is the reason shown, not the Warden's earlier success", () => {
  const record = { gate: { status: "ERROR" }, verify: { verdict: "killed", reason: "full suite green", checks: {} }, pr: { pr: 9, url: "https://github.com/o/r/pull/9" } };
  const html = renderReport(buildReport({ plan, mutants: [mut("gate-failed", 1, record)], events: [] }));
  assert.ok(html.includes("Reason: SonarQube gate ERROR"));
  assert.equal(html.includes("full suite green"), false);
  assert.ok(html.includes("PR #9"));
});

test("a mutant set aside after errors needs a person, whatever stage it reached", () => {
  const m = buildReport({ plan, mutants: [mut("verified", 1, { failure: { message: "push <refused>" } })], events: [] });
  assert.equal(m.counts.needsYou, 1);
  assert.ok(renderReport(m).includes("stopped by an error: push &lt;refused&gt;"));
});
