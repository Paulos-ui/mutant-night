import { isAbsolute, relative, resolve, sep } from "node:path";
import { config } from "./config.mjs";

/**
 * Resolve a path given on the command line (or read back from saved state) and refuse
 * anything outside `base`, so a bad or crafted argument can't read or write elsewhere.
 */
export function insideDir(p, base = config.root) {
  const root = resolve(base);
  const full = resolve(root, String(p));
  const rel = relative(root, full);
  if (rel === "" || rel.startsWith(`..${sep}`) || rel === ".." || isAbsolute(rel)) {
    throw new Error(`${p} is outside ${root}`);
  }
  return full;
}

/** Git by full path (override with MN_GIT), for the same reason. */
export const GIT = process.env.MN_GIT ?? resolve(process.env.ProgramFiles ?? "C:\\Program Files", "Git", "cmd", "git.exe");

/** Windows' own taskkill, by full path, so a lookalike earlier on PATH is never run. */
export const TASKKILL = resolve(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe");
