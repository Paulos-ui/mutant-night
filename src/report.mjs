// Pure builders for the morning report: no file, clock or config access.

const KILLED = new Set(["done", "published", "verified", "verified-local"]);
const NEEDS_YOU = new Set(["gate-failed", "needs-human"]);

function bucketOf({ status, failure }) {
  if (failure) return "needsYou";
  if (KILLED.has(status)) return "killed";
  if (status === "equivalent") return "equivalent";
  if (NEEDS_YOU.has(status)) return "needsYou";
  return "pending";
}

const isStart = (e) => e.kind === "night.start" || e.kind === "night.resume";

// Each session runs from a start event to the last event before the next start; gaps between sessions are not worked time.
function workedMsOf(events) {
  let total = 0;
  for (let i = 0; i < events.length; i++) {
    if (!isStart(events[i])) continue;
    let next = i + 1;
    while (next < events.length && !isStart(events[next])) next++;
    const from = Date.parse(events[i].t);
    const to = Date.parse(events[next - 1].t);
    if (Number.isFinite(from) && Number.isFinite(to) && to > from) total += to - from;
  }
  return total;
}

export function buildReport({ plan, mutants, events }) {
  const log = events ?? [];
  const groups = { needsYou: [], killed: [], equivalent: [], pending: [] };
  let costUsd = 0;
  let costUnknown = 0;
  for (const m of mutants) {
    const record = m.record ?? {};
    groups[bucketOf(record)].push({ survivor: m.survivor, record });
    costUsd += record.costUsd ?? 0;
    for (const a of record.attempts ?? []) if (!(a?.usd > 0)) costUnknown++;
  }
  const last = log.at(-1);
  return {
    runId: plan.runId,
    publish: plan.publish,
    startedAt: log.length ? log[0].t : null,
    endedAt: log.length ? last.t : null,
    workedMs: workedMsOf(log),
    resumes: log.filter((e) => e.kind === "night.resume").length,
    finished: last?.kind === "night.end" && last.workflowStatus === "succeeded",
    counts: {
      total: mutants.length,
      killed: groups.killed.length,
      equivalent: groups.equivalent.length,
      needsYou: groups.needsYou.length,
      pending: groups.pending.length,
    },
    costUsd: +costUsd.toFixed(4),
    costUnknown,
    groups,
  };
}

const esc = (v) => String(v ?? "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const plural = (n, one, many) => (n === 1 ? one : many);
const text = (v) => (typeof v === "string" ? v : JSON.stringify(v));

function fmtTime(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function fmtDuration(ms) {
  const mins = Math.floor(ms / 60000);
  if (mins < 1) return "under a minute";
  const h = Math.floor(mins / 60);
  return h ? `${h} h ${mins % 60} min` : `${mins} min`;
}

function headline(m) {
  const { total, killed, needsYou, pending } = m.counts;
  const parts = [];
  if (!m.finished) parts.push("The night stopped early.");
  if (total === 0) {
    parts.push("No survivors were planned.");
  } else {
    if (m.finished || killed > 0) parts.push(`${killed} of ${total} ${plural(total, "survivor is", "survivors are")} dead.`);
    if (needsYou) parts.push(`${needsYou} ${plural(needsYou, "needs", "need")} you.`);
    if (pending) parts.push(`${pending} ${plural(pending, "mutant is", "mutants are")} still pending.`);
  }
  return parts.join(" ");
}

function factsLine(m) {
  const bits = [m.startedAt ? `started ${fmtTime(m.startedAt)}` : "no events recorded"];
  if (m.startedAt) bits.push(`worked ${fmtDuration(m.workedMs)}`);
  bits.push(`${m.resumes} ${plural(m.resumes, "resume", "resumes")}`);
  bits.push(`cost $${Number(m.costUsd ?? 0).toFixed(4)}`);
  if (m.costUnknown > 0) bits.push(`cost not recorded for ${m.costUnknown} ${plural(m.costUnknown, "attempt", "attempts")}`);
  return bits.map(esc).join(" &middot; ");
}

function entry(s, body) {
  return `<article class="entry">
<p class="margin">line ${esc(s.start?.line ?? "?")}</p>
<div class="body">
<p class="where"><code>${esc(s.file)}</code></p>
<p class="change"><del><code>${esc(s.original)}</code></del> <ins><code>${esc(s.replacement)}</code></ins></p>
${body}
</div>
</article>`;
}

const attemptsNewestFirst = (r) => [...(r.attempts ?? [])].reverse();

function killingInputOf(r) {
  for (const a of attemptsNewestFirst(r)) {
    const k = a?.report?.killing_input;
    if (k !== undefined && k !== null && k !== "") return text(k);
  }
  return null;
}

function explanationOf(r) {
  for (const a of attemptsNewestFirst(r)) {
    const e = a?.report?.explanation;
    if (e) return text(e);
  }
  return null;
}

// Only a boolean true counts as passed; a missing or non-boolean check is not recorded.
const checkText = (v) => (v === true ? '<span class="passed">passed</span>' : v === false ? "failed" : "not recorded");

function prText(r) {
  if (!r.pr) return "not published";
  const { pr, url } = r.pr;
  const label = pr != null ? `PR #${esc(pr)}` : "PR";
  const link = typeof url === "string" && url.startsWith("https://github.com/")
    ? `<a href="${esc(url)}">${label}</a>`
    : `${label}${url ? ` (${esc(url)})` : ""}`;
  const gate = r.gate?.status;
  const gateText = gate === "OK" ? ", SonarQube gate passed" : gate ? `, SonarQube gate ${esc(gate)}` : "";
  return link + gateText;
}

function killedBody(r) {
  const input = killingInputOf(r);
  const c = r.verify?.checks ?? {};
  const suite = typeof c.suiteSummary === "string" && c.suiteSummary ? ` (${esc(c.suiteSummary)})` : "";
  return `<p class="input">${input === null ? "No killing input recorded." : `Killing input: <code>${esc(input)}</code>`}</p>
<ul class="checks">
<li>Passes on the original: ${checkText(c.passesOnOriginal)}</li>
<li>Fails on the mutant: ${checkText(c.failsOnMutant)}</li>
<li>Full suite passes: ${checkText(c.suitePasses)}${suite}</li>
</ul>
<p class="pr">${prText(r)}</p>`;
}

function needsBody(r) {
  // A gate-failed mutant passed the Warden, so verify.reason would describe a success.
  const reason = r.failure ? `stopped by an error: ${r.failure.message}` : r.status === "gate-failed" ? `SonarQube gate ${r.gate?.status ?? "status not recorded"}` : r.verify?.reason || "no reason recorded";
  return `<p class="reason">Reason: ${esc(reason)}</p>${r.pr ? `\n<p class="pr">${prText(r)}</p>` : ""}`;
}

function equivalentBody(r) {
  return `<p class="reason">Why no test catches it: ${esc(r.equivalentReason || explanationOf(r) || "no reason recorded")}</p>`;
}

function pendingBody(r) {
  return `<p class="reason">Status: ${esc(r.status || "not started")}</p>`;
}

// A null emptyText omits the section when it has no entries.
function section(id, title, items, render, emptyText) {
  if (!items.length && emptyText === null) return "";
  const body = items.length ? items.map(render).join("\n") : `<p class="empty">${emptyText}</p>`;
  return `<section aria-labelledby="${id}">\n<h2 id="${id}">${title}</h2>\n${body}\n</section>`;
}

const CSS = `:root {
  --paper: #f3f1ea; --ink: #1c2321; --faded: #5b635f; --rule: #c9c5b8; --struck: #a3281f; --proven: #22613f;
}
* { box-sizing: border-box; }
html { background: var(--paper); color: var(--ink); }
body { margin: 0; font: 1rem/1.55 system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
main { max-width: 46rem; margin: 0 auto; padding: 1.5rem 1rem 3rem; }
h1 { font: 700 clamp(2rem, 6vw, 3.4rem)/1.08 Georgia, "Times New Roman", serif; margin: 0.5rem 0 1rem; overflow-wrap: break-word; }
h2 { font: 400 1.35rem/1.3 Georgia, "Times New Roman", serif; margin: 2.5rem 0 0.5rem; }
.facts { color: var(--faded); margin: 0; }
.entry { display: block; border-top: 1px solid var(--rule); padding: 0.9rem 0; }
.margin { margin: 0 0 0.25rem; color: var(--faded); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace; font-size: 0.85rem; }
.body > p { margin: 0.3rem 0; }
.checks { margin: 0.3rem 0; padding-left: 1.25rem; }
code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace; font-size: 0.9em; white-space: pre-wrap; overflow-wrap: anywhere; }
del { color: var(--struck); }
ins { color: var(--ink); text-decoration: underline; }
.passed { color: var(--proven); font-weight: 600; }
.empty { color: var(--faded); }
a { color: var(--ink); }
a:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }
@media (min-width: 60rem) {
  main { max-width: 56rem; }
  .entry { display: grid; grid-template-columns: 9rem minmax(0, 1fr); gap: 1rem; }
  .margin { margin: 0; padding-top: 0.2rem; }
}
@media print {
  html, body { background: #fff; }
  a { color: #000; }
  .entry, h2 { break-inside: avoid; }
}`;

export function renderReport(model) {
  const g = model.groups;
  const needs = section("needs-you", "Needs you", g.needsYou, ({ survivor, record }) => entry(survivor, needsBody(record)), null);
  const killed = section("killed", "Killed", g.killed, ({ survivor, record }) => entry(survivor, killedBody(record)), "No survivor is dead yet.");
  const equivalent = section("equivalent", "No test can catch these", g.equivalent, ({ survivor, record }) => entry(survivor, equivalentBody(record)), "No equivalent mutants.");
  const pending = section("pending", "Not reached", g.pending, ({ survivor, record }) => entry(survivor, pendingBody(record)), null);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(`Morning report, ${model.runId}`)}</title>
<style>
${CSS}
</style>
</head>
<body>
<main>
<header>
<h1>${esc(headline(model))}</h1>
<p class="facts">${factsLine(model)}</p>
</header>
${needs}
${killed}
${equivalent}
${pending}
</main>
</body>
</html>
`;
}
