#!/usr/bin/env node
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { loadMutant, runLog, writeJsonAtomic } from "./ledger.mjs";
import { insideDir } from "./paths.mjs";
import { survivorsFrom } from "./mutants.mjs";
import { buildReport, renderReport } from "./report.mjs";
import { config } from "./config.mjs";
import { checkpointPath, loadCheckpoint, loadPlan, planPath } from "./plan.mjs";

const USAGE = `mutant-night <command>

  start  --report <stryker.json> [--limit N] [--only key1,key2] [--publish]
         Plan a night from a Stryker JSON report and run it.
  resume Continue the planned night from its last checkpoint (after a crash or kill).
  status Show every planned mutant and where it stands.
  report [--out <file>]
         Write the night as one HTML morning report (default: runs/<runId>.html).

Without --publish, tests are proven locally and nothing is pushed.`;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    report: { type: "string" }, limit: { type: "string" }, only: { type: "string" },
    publish: { type: "boolean", default: false }, out: { type: "string" }, help: { type: "boolean", short: "h" },
  },
});
const cmd = positionals[0];

// A killed process can leave a broken last line; skip any line that does not parse.
function readEvents(path) {
  let text;
  try { text = readFileSync(path, "utf8"); } catch (err) { if (err.code === "ENOENT") return []; throw err; }
  const events = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try { events.push(JSON.parse(line)); } catch { /* broken line */ }
  }
  return events;
}

function survivorsFor(plan) {
  const all = survivorsFrom(JSON.parse(readFileSync(insideDir(plan.report), "utf8")));
  const byKey = new Map(all.map((s) => [s.key, s]));
  return plan.keys.map((k) => {
    const s = byKey.get(k);
    if (!s) throw new Error(`mutant ${k} is no longer in ${plan.report}`);
    return s;
  });
}

async function runNight(plan, checkpoint) {
  // Loaded only to run a night: Omega takes minutes to load on a low-memory machine.
  const { handleMutant } = await import("./pipeline.mjs");
  const { nightRunner, nightWorkflow } = await import("./workflow.mjs");
  const byKey = new Map(survivorsFor(plan).map((s) => [s.key, s]));
  const log = runLog(plan.runId);
  log.event(checkpoint ? "night.resume" : "night.start", { mutants: plan.keys.length, publish: plan.publish, from: checkpoint?.completedNodeIds?.length ?? 0 });
  const runner = nightRunner((key) => handleMutant(byKey.get(key), { publish: plan.publish, log }).catch((err) => {
    // Omega records the failure, but keep the cause in the night's own log and on screen.
    log.event("mutant.error", { key, error: String(err?.stack ?? err).slice(0, 2000) });
    console.error(`mutant ${key} failed: ${err?.message ?? err}`);
    throw err;
  }));
  const wf = nightWorkflow(plan.keys);
  const input = { runId: plan.runId };
  const result = checkpoint ? await runner.resume(wf, { input }, { checkpoint }) : await runner.run(wf, { input });
  const recs = [...byKey.values()].map(loadMutant);
  const summary = Object.fromEntries([...new Set(recs.map((r) => r.status))].map((st) => [st, recs.filter((r) => r.status === st).length]));
  const costUsd = +recs.reduce((a, r) => a + (r.costUsd ?? 0), 0).toFixed(4);
  log.event("night.end", { workflowStatus: result.status, summary, costUsd });
  console.log(`night ${plan.runId}: workflow ${result.status}; ${JSON.stringify(summary)}; Tirion cost $${costUsd}; log ${log.path}`);
  return result.status === "succeeded" ? 0 : 1;
}

async function main() {
  if (values.help || !cmd) { console.log(USAGE); return 0; }

  if (cmd === "start") {
    if (!values.report) throw new Error("start needs --report <stryker.json>");
    const report = insideDir(values.report);
    let survivors = survivorsFrom(JSON.parse(readFileSync(report, "utf8")));
    if (values.only) { const want = new Set(values.only.split(",")); survivors = survivors.filter((s) => want.has(s.key)); }
    if (values.limit) survivors = survivors.slice(0, Number(values.limit));
    if (!survivors.length) throw new Error("no surviving mutants selected");
    const plan = { runId: new Date().toISOString().replace(/[:.]/g, "-"), report, keys: survivors.map((s) => s.key), publish: values.publish, createdAt: new Date().toISOString() };
    writeJsonAtomic(planPath(), plan);
    rmSync(checkpointPath(), { force: true });
    console.log(`planned ${plan.keys.length} mutant(s): ${plan.keys.join(", ")}`);
    return runNight(plan, null);
  }

  if (cmd === "resume") {
    const plan = loadPlan();
    if (!plan) throw new Error("nothing to resume: no planned night in .state/run.json");
    const cp = loadCheckpoint();
    console.log(cp ? `resuming ${plan.runId} after ${cp.completedNodeIds.length} finished step(s)` : `no checkpoint yet; restarting ${plan.runId} from the top (finished mutants are skipped by the ledger)`);
    return runNight(plan, cp);
  }

  if (cmd === "status") {
    const plan = loadPlan();
    if (!plan) { console.log("no planned night"); return 0; }
    for (const s of survivorsFor(plan)) {
      const r = loadMutant(s);
      console.log(`${s.key}  ${r.status.padEnd(13)} ${s.file}:${s.start.line}  ${s.mutator}  $${(r.costUsd ?? 0).toFixed(4)}${r.pr ? "  " + r.pr.url : ""}`);
    }
    return 0;
  }

  if (cmd === "report") {
    const plan = loadPlan();
    if (!plan) throw new Error("no planned night to report: no planned night in .state/run.json");
    const mutants = survivorsFor(plan).map((survivor) => ({ survivor, record: loadMutant(survivor) }));
    const events = readEvents(join(config.runsDir, `${plan.runId}.jsonl`));
    const out = values.out ? insideDir(values.out) : join(config.runsDir, `${plan.runId}.html`);
    writeFileSync(out, renderReport(buildReport({ plan, mutants, events })), "utf8");
    console.log(out);
    return 0;
  }

  console.log(USAGE);
  return 2;
}

main().then((code) => process.exit(code), (err) => { console.error(`mutant-night: ${err.message}`); process.exit(1); });
