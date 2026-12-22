import { spawn, spawnSync } from "node:child_process";
import { TASKKILL } from "./paths.mjs";

// Variables a parent tool may have set that would send Tirion's or npm's requests
// somewhere other than the real service. Children never inherit them.
const SCRUB = ["ANTHROPIC_BASE_URL", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_API_KEY"];

export function childEnv(extra = {}) {
  const env = { ...process.env, ...extra };
  for (const k of SCRUB) delete env[k];
  return env;
}

function killTree(child) {
  if (child.exitCode !== null) return;
  if (process.platform === "win32") spawnSync(TASKKILL, ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else child.kill("SIGKILL");
}

/**
 * Run a command to completion with a hard time limit.
 * Never throws for a non-zero exit; callers read `code`.
 * @returns {Promise<{code: number|null, stdout: string, stderr: string, timedOut: boolean, ms: number}>}
 */
export function run(cmd, args, { cwd, timeoutMs = 600_000, input, env } = {}) {
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const child = spawn(cmd, args, { cwd, env: env ?? childEnv(), windowsHide: true, shell: false });
    let stdout = "", stderr = "", timedOut = false;
    child.stdout.on("data", (d) => { stdout += d; });
    child.stderr.on("data", (d) => { stderr += d; });
    const timer = setTimeout(() => { timedOut = true; killTree(child); }, timeoutMs);
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => { clearTimeout(timer); resolve({ code, stdout, stderr, timedOut, ms: Date.now() - t0 }); });
    if (input !== undefined) child.stdin.end(input); else child.stdin.end();
  });
}

/** Last `n` lines, for logs that should stay short. */
export const tail = (s, n = 15) => s.trim().split("\n").slice(-n).join("\n");
