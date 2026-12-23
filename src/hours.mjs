import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const RUNS_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "runs");
const SESSION_STARTS = new Set(["night.start", "night.resume"]);
const MINUTE_MS = 60_000;

function parseEvents(text) {
  const events = [];
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === "") continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue; // a killed process can leave a broken last line
    }
    if (event === null || typeof event !== "object") continue;
    if (typeof event.t !== "string" || Number.isNaN(Date.parse(event.t))) continue;
    events.push({ event, time: Date.parse(event.t) });
  }
  return events;
}

export function summarize(name, text) {
  const events = parseEvents(text);
  let workedMs = 0;
  let resumes = 0;
  const prs = new Set();
  let sessionStart = null;
  let lastTime = null;

  for (const { event, time } of events) {
    if (event.kind === "night.resume") resumes++;
    if (event.kind === "warden.gate" && event.status === "OK" && event.pr != null) {
      prs.add(event.pr);
    }
    if (SESSION_STARTS.has(event.kind)) {
      if (sessionStart !== null) workedMs += lastTime - sessionStart;
      sessionStart = time;
    }
    if (sessionStart !== null) lastTime = time;
  }
  if (sessionStart !== null) workedMs += lastTime - sessionStart;

  return {
    name,
    startedAt: events.length > 0 ? events[0].event.t : null,
    workedMs,
    resumes,
    prs: prs.size,
  };
}

function plural(count, one, many) {
  return `${count} ${count === 1 ? one : many}`;
}

export function formatLine({ name, workedMs, resumes, prs }) {
  const totalMinutes = Math.floor(workedMs / MINUTE_MS);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${name}  worked ${hours} h ${minutes} min  ${plural(resumes, "resume", "resumes")}  ${plural(prs, "PR", "PRs")} passed`;
}

function main() {
  const files = readdirSync(RUNS_DIR)
    .filter((file) => file.endsWith(".jsonl"))
    .sort();
  for (const file of files) {
    const text = readFileSync(join(RUNS_DIR, file), "utf8");
    console.log(formatLine(summarize(file.slice(0, -".jsonl".length), text)));
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  main();
}
