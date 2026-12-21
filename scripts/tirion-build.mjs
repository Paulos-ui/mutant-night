#!/usr/bin/env node
// Hand one brief to Tirion and let it build that piece of Mutant Night:
//   node scripts/tirion-build.mjs morning-report      (reads briefs/morning-report.md)
// Tirion gets file access only. Tests and review happen after it finishes.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { config } from "../src/config.mjs";
import { childEnv, run } from "../src/proc.mjs";

// The argument only picks a name; the path comes from the actual listing of briefs/.
const briefsDir = join(config.root, "briefs");
const name = readdirSync(briefsDir).find((f) => f === `${process.argv[2]}.md`);
if (!name) { console.error(`usage: node scripts/tirion-build.mjs <name>, one of: ${readdirSync(briefsDir).map((f) => f.replace(/\.md$/, "")).join(", ")}`); process.exit(2); }
const brief = join(briefsDir, name);

const timeoutS = 1500;
const r = await run(config.tirion, [
  "--prompt", readFileSync(brief, "utf8"),
  "--build-provider-profile", "anthropic",
  "--build-base-model", config.model,
  "--format", "result-json",
  "--timeout", String(timeoutS),
  "--max-model-requests", "40",
  "--access", "workspace",
  "--prompt-permission-mode", "auto-approve-ask",
  "--no-subagents",
  "--deny-tool", "shell*",
  "--no-memory-auto-save",
  "-C", config.root,
], { cwd: config.root, timeoutMs: (timeoutS + config.tirionGraceS) * 1000, env: childEnv() });

const base = join(config.stateDir, "tirion", `build-${basename(brief, ".md")}.${Date.now()}`);
mkdirSync(join(config.stateDir, "tirion"), { recursive: true });
writeFileSync(`${base}.out.json`, r.stdout);
writeFileSync(`${base}.err.txt`, r.stderr);

let result = null;
try { result = JSON.parse(r.stdout); } catch { /* reported below */ }
const usage = result?.usage?.turn ?? {};
console.log(JSON.stringify({
  exit: r.code, timedOut: r.timedOut, seconds: Math.round(r.ms / 1000),
  outcome: result?.outcome?.status ?? "no result JSON",
  usd: usage.estimated_usd_micros != null ? usage.estimated_usd_micros / 1e6 : null,
  tokens: { input: usage.input_tokens, cached: usage.cached_input_tokens, output: usage.output_tokens },
  raw: base,
}, null, 2));
console.log(result?.final_text ?? r.stderr.slice(-1500));
process.exit(result?.outcome?.status === "completed" ? 0 : 1);
