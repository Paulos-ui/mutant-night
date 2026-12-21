// Diagnostic: run the Smith's exact Tirion command with --format jsonl and timestamp every
// event, to see where a slow run spends its time. Usage: node scripts/trace-tirion.mjs <mutantKey> <report.json>
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { config } from "../src/config.mjs";
import { survivorsFrom } from "../src/mutants.mjs";
import { childEnv } from "../src/proc.mjs";
import { smithArgs } from "../src/smith.mjs";

const [key, report] = process.argv.slice(2);
const s = survivorsFrom(JSON.parse(readFileSync(report, "utf8"))).find((m) => m.key === key);
if (!s) throw new Error(`no survivor ${key}`);
const args = smithArgs(s).map((a) => (a === "result-json" ? "jsonl" : a));
const t0 = Date.now();
const lines = [];
const stamp = (src, text) => {
  for (const l of text.split("\n").filter(Boolean)) {
    let kind = l;
    try { const j = JSON.parse(l); kind = [j.type, j.event?.type, j.item?.type, j.kind].filter(Boolean).join(" ") || l.slice(0, 120); } catch { /* stderr text */ }
    const row = `${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s ${src} ${String(kind).slice(0, 160)}`;
    lines.push(row + "\n    " + l.slice(0, 400));
    console.log(row);
  }
};
const child = spawn(config.tirion, args, { cwd: config.targetDir, env: childEnv() });
child.stdout.on("data", (d) => stamp("out", String(d)));
child.stderr.on("data", (d) => stamp("err", String(d)));
const limit = setTimeout(() => { console.log("trace: 600 s limit, killing"); child.kill(); }, 600_000);
child.on("close", (code) => {
  clearTimeout(limit);
  console.log(`exit ${code} after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  writeFileSync(join(config.stateDir, `trace-${key}.txt`), lines.join("\n"));
});
