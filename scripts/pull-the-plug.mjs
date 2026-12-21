// Pull-the-plug drill on a real night.
// Starts a night, waits until the Warden has written a mutant into the target's source
// file (the most dangerous moment to die), kills the whole process tree, then resumes.
// Passes only if the resumed night finishes, the source file ends clean, and no
// mutant that was already finished ran again.
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { config } from "../src/config.mjs";
import { TASKKILL, insideDir } from "../src/paths.mjs";

const { values } = parseArgs({ options: { report: { type: "string" }, only: { type: "string" }, file: { type: "string" } } });
if (!values.report || !values.only || !values.file) {
  console.error("usage: node scripts/pull-the-plug.mjs --report <stryker.json> --only k1,k2 --file src/lib/x.js");
  process.exit(2);
}
// Checked before they reach git or the CLI: mutant keys are 10 hex digits, the file is a
// plain relative path inside the target, and the report lives inside this project.
if (!/^[0-9a-f]{10}(,[0-9a-f]{10})*$/.test(values.only)) throw new Error("--only takes mutant keys: 10 hex digits, comma separated");
if (!/^[\w.][\w./-]*$/.test(values.file)) throw new Error("--file must be a plain relative path");
insideDir(values.file, config.targetDir);
const report = insideDir(values.report);
const cli = join(config.root, "src", "cli.mjs");
const say = (m) => console.log(`[plug ${new Date().toISOString().slice(11, 19)}] ${m}`);
const dirty = () => spawnSync("git", ["diff", "--quiet", "--", values.file], { cwd: config.targetDir }).status !== 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const latestLog = () => readdirSync(config.runsDir).filter((f) => f.endsWith(".jsonl"))
  .map((f) => join(config.runsDir, f)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
const events = (path) => readFileSync(path, "utf8").trim().split("\n").map((l) => JSON.parse(l));

if (dirty()) throw new Error(`${values.file} already has uncommitted changes; refusing to start`);

say(`starting night on ${values.only}`);
const night = spawn(process.execPath, [cli, "start", "--report", report, "--only", values.only], { stdio: "inherit" });
const t0 = Date.now();
while (!dirty()) {
  if (night.exitCode !== null) throw new Error("night finished before a mutant was ever applied; nothing to kill");
  if (Date.now() - t0 > 60 * 60_000) throw new Error("waited an hour for the Warden to apply a mutant");
  await sleep(250);
}
say(`mutant is live in ${values.file}: killing the night (pid ${night.pid}) and everything under it`);
spawnSync(TASKKILL, ["/pid", String(night.pid), "/T", "/F"], { stdio: "ignore" });
await new Promise((r) => (night.exitCode !== null ? r() : night.once("exit", r)));
const leftDirty = dirty();
say(`killed. source file left mutated: ${leftDirty}`);

const log = latestLog();
const before = events(log);
const doneBefore = before.filter((e) => e.kind === "warden.verdict").map((e) => e.key);
say(`mutants finished before the kill: ${doneBefore.length ? doneBefore.join(", ") : "none"}`);

say("resuming");
const resume = spawnSync(process.execPath, [cli, "resume"], { stdio: "inherit" });
const after = events(log).slice(before.length);
const rerunFinished = after.filter((e) => e.kind === "smith.start" && doneBefore.includes(e.key)).map((e) => e.key);
const end = after.find((e) => e.kind === "night.end");
const clean = !dirty();

const ok = resume.status === 0 && end?.workflowStatus === "succeeded" && clean && rerunFinished.length === 0;
say(`resume exit ${resume.status}; workflow ${end?.workflowStatus}; summary ${JSON.stringify(end?.summary)}`);
say(`source clean after resume: ${clean}; finished mutants re-sent to Tirion: ${rerunFinished.length ? rerunFinished.join(", ") : "none"}`);
say(ok ? "PASS" : "FAIL");
process.exit(ok ? 0 : 1);
