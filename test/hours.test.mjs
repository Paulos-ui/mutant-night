import assert from "node:assert/strict";
import { test } from "node:test";
import { formatLine, summarize } from "../src/hours.mjs";

const MIN = 60_000;

function line(t, kind, extra = {}) {
  return JSON.stringify({ t, pid: 1, kind, ...extra });
}

test("a gap between a kill and a resume is not counted", () => {
  const text = [
    line("2026-12-22T10:00:00.000Z", "night.start"),
    line("2026-12-22T10:30:00.000Z", "mutant.start"),
    // process killed here; nothing logged until the resume two hours later
    line("2026-12-22T12:00:00.000Z", "night.resume"),
    line("2026-12-22T12:20:00.000Z", "mutant.start"),
    line("2026-12-22T12:20:00.000Z", "night.end"),
  ].join("\n");

  const s = summarize("run", text);
  assert.equal(s.workedMs, 50 * MIN);
  assert.equal(s.resumes, 1);
  assert.equal(s.startedAt, "2026-12-22T10:00:00.000Z");
});

test("a broken last line is skipped", () => {
  const text = [
    line("2026-12-22T10:00:00.000Z", "night.start"),
    line("2026-12-22T10:10:00.000Z", "warden.gate", { pr: 4, status: "OK" }),
    '{"t":"2026-12-22T10:11:00.000Z","kind":"warden.ga',
  ].join("\n");

  const s = summarize("run", text);
  assert.equal(s.workedMs, 10 * MIN);
  assert.equal(s.prs, 1);
});

test("the same PR seen twice counts once", () => {
  const text = [
    line("2026-12-22T10:00:00.000Z", "night.start"),
    line("2026-12-22T10:05:00.000Z", "warden.gate", { pr: 7, status: "OK" }),
    line("2026-12-22T10:06:00.000Z", "warden.gate", { pr: 7, status: "OK" }),
    line("2026-12-22T10:07:00.000Z", "warden.gate", { pr: 8, status: "OK" }),
  ].join("\n");

  assert.equal(summarize("run", text).prs, 2);
});

test("a gate that is not OK does not count", () => {
  const text = [
    line("2026-12-22T10:00:00.000Z", "night.start"),
    line("2026-12-22T10:05:00.000Z", "warden.gate", { pr: 1, status: "FAILED" }),
    line("2026-12-22T10:06:00.000Z", "warden.gate.wait", { pr: 2 }),
    line("2026-12-22T10:07:00.000Z", "warden.gate", { pr: 3, status: "OK" }),
  ].join("\n");

  assert.equal(summarize("run", text).prs, 1);
});

test("an empty log gives zeros and no start time", () => {
  assert.deepEqual(summarize("empty", ""), {
    name: "empty",
    startedAt: null,
    workedMs: 0,
    resumes: 0,
    prs: 0,
  });
});

test("formatLine prints the exact text, rounding down to whole minutes", () => {
  const s = {
    name: "2026-12-22T11-43-44-275Z",
    startedAt: "2026-12-22T11:43:44.275Z",
    workedMs: 3 * 60 * MIN + 30 * MIN + 59_999,
    resumes: 1,
    prs: 15,
  };
  assert.equal(
    formatLine(s),
    "2026-12-22T11-43-44-275Z  worked 3 h 30 min  1 resume  15 PRs passed",
  );
});

test("formatLine uses plural and singular forms", () => {
  const base = { name: "x", startedAt: null, workedMs: 0 };
  assert.equal(
    formatLine({ ...base, resumes: 2, prs: 1 }),
    "x  worked 0 h 0 min  2 resumes  1 PR passed",
  );
});
