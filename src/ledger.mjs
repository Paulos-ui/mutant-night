import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { config } from "./config.mjs";

/** Write via a temp file and rename, so a kill mid-write never leaves half a JSON file. */
export function writeJsonAtomic(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2));
  renameSync(tmp, path);
}

export function readJson(path, fallback) {
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : fallback;
}

/**
 * Per-mutant record. Status moves forward only:
 * pending -> verified -> published -> done | gate-failed, or pending -> needs-human.
 */
export const TERMINAL = new Set(["done", "gate-failed", "needs-human", "equivalent", "verified-local"]);

const mutantPath = (key) => join(config.stateDir, "mutants", `${key}.json`);

export function loadMutant(s) {
  return readJson(mutantPath(s.key), { key: s.key, file: s.file, line: s.start.line, status: "pending", attempts: [], costUsd: 0 });
}

export function saveMutant(rec) {
  rec.updatedAt = new Date().toISOString();
  writeJsonAtomic(mutantPath(rec.key), rec);
  return rec;
}

/**
 * Note that a mutant was left behind after repeated errors. Its status stays where it was,
 * so a later night picks it up from the same stage; the report lists it under "Needs you".
 */
export function setAside(s, err) {
  const rec = loadMutant(s);
  rec.failure = { at: new Date().toISOString(), message: String(err?.message ?? err).slice(0, 1000) };
  return saveMutant(rec);
}

/** Append-only event log for one night, kept in runs/ as the record of what the agents did. */
export function runLog(runId) {
  const path = join(config.runsDir, `${runId}.jsonl`);
  mkdirSync(config.runsDir, { recursive: true });
  return {
    path,
    event(kind, data = {}) {
      appendFileSync(path, JSON.stringify({ t: new Date().toISOString(), pid: process.pid, kind, ...data }) + "\n");
    },
  };
}
