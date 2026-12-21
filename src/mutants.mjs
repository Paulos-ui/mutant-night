import { createHash } from "node:crypto";

/**
 * A surviving mutant, independent of the Stryker run that found it.
 * @typedef {{ key: string, strykerId: string, file: string, mutator: string,
 *   start: {line: number, column: number}, end: {line: number, column: number},
 *   original: string, replacement: string, sourceLine: string }} Survivor
 */

/** Stryker locations are 1-based lines and 1-based columns; end is exclusive. */
export function offsetOf(source, { line, column }) {
  let offset = 0;
  for (let i = 1; i < line; i++) {
    const nl = source.indexOf("\n", offset);
    if (nl === -1) throw new RangeError(`line ${line} is past the end of the file`);
    offset = nl + 1;
  }
  return offset + column - 1;
}

/**
 * Stryker ids change between runs, so the key hashes what the mutant *is*:
 * file, position, operator and replacement. Branch names and state files use it.
 */
export function mutantKey(file, m) {
  const h = createHash("sha256")
    .update([file, m.location.start.line, m.location.start.column, m.location.end.line, m.location.end.column, m.mutatorName, m.replacement].join("\0"))
    .digest("hex");
  return h.slice(0, 10);
}

/** Survivors from a Stryker JSON report, in file order then source order. */
export function survivorsFrom(report) {
  const out = [];
  for (const [file, entry] of Object.entries(report.files ?? {})) {
    const lines = entry.source.split("\n");
    for (const m of entry.mutants ?? []) {
      if (m.status !== "Survived") continue;
      const from = offsetOf(entry.source, m.location.start);
      const to = offsetOf(entry.source, m.location.end);
      out.push({
        key: mutantKey(file, m),
        strykerId: m.id,
        file: file.replaceAll("\\", "/"),
        mutator: m.mutatorName,
        start: m.location.start,
        end: m.location.end,
        original: entry.source.slice(from, to),
        replacement: m.replacement,
        sourceLine: lines[m.location.start.line - 1].trim(),
      });
    }
  }
  return out.sort((a, b) => a.file.localeCompare(b.file) || a.start.line - b.start.line || a.start.column - b.start.column);
}

/**
 * Apply a mutant to the file text. Refuses if the text at that position is not
 * what Stryker saw, so a stale report can never corrupt a file.
 */
export function applyMutant(source, s) {
  const from = offsetOf(source, s.start);
  const to = offsetOf(source, s.end);
  const found = source.slice(from, to);
  if (found !== s.original) {
    throw new Error(`mutant ${s.key}: expected ${JSON.stringify(s.original)} at ${s.file}:${s.start.line}:${s.start.column}, found ${JSON.stringify(found)}`);
  }
  return source.slice(0, from) + s.replacement + source.slice(to);
}

/** Deterministic names so a retried step finds its own earlier work instead of duplicating it. */
export const branchFor = (s) => `mutant-night/${s.key}`;
export const testFileFor = (s) => `test/mutants/${s.file.split("/").pop().replace(/\.js$/, "")}.${s.key}.test.js`;
