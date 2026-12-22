import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { config } from "./config.mjs";
import { applyMutant, branchFor } from "./mutants.mjs";
import { childEnv, run, tail } from "./proc.mjs";

const T = () => config.targetDir;
const git = (...args) => run("git", args, { cwd: T(), timeoutMs: 120_000 });
const gh = (...args) => run("gh", args, { cwd: T(), timeoutMs: 120_000 });

async function mustGit(...args) {
  const r = await git(...args);
  if (r.code !== 0) throw new Error(`git ${args.join(" ")} failed: ${tail(r.stderr || r.stdout, 5)}`);
  return r.stdout.trim();
}

function runTests(specs) {
  const [cmd, ...rest] = config.testCmd;
  // Babel's on-disk cache stays on: it keys on each file's mtime, and writing or restoring a
  // mutant changes the mtime, so stale code is never served. Without it every run recompiles
  // all of src/, which took minutes per run on a low-memory machine.
  return run(cmd === "node" ? process.execPath : cmd, [...rest, ...specs], {
    cwd: T(), timeoutMs: config.testTimeoutMs, env: childEnv(),
  });
}

/**
 * Put the source file back to the committed version. Runs before every check, so a
 * crash in the middle of a mutation (the pull-the-plug case) can never leave a mutant behind.
 */
export async function restoreSource(s) {
  clearStaleGitLock();
  await mustGit("checkout", "--", s.file);
}

/** Best-effort clean-up after an error: nothing staged, no mutant in the source. Never throws. */
export async function recoverTarget(s) {
  try {
    clearStaleGitLock();
    await git("reset", "-q");
    await restoreSource(s);
  } catch (err) {
    console.error(`could not clean the target yet: ${err.message}`);
  }
}

/**
 * A git process killed mid-command (ours on a pull-the-plug, or one Tirion runs) leaves
 * .git/index.lock behind, and every later git call fails. Nothing of ours holds git for
 * minutes, so a lock older than two minutes is stale.
 */
export function clearStaleGitLock(maxAgeMs = 120_000) {
  const lock = join(T(), ".git", "index.lock");
  if (!existsSync(lock)) return false;
  if (Date.now() - statSync(lock).mtimeMs < maxAgeMs) return false;
  rmSync(lock, { force: true });
  return true;
}

/**
 * Decide whether the Smith's test really kills the mutant.
 * @returns {Promise<{verdict: "killed"|"rejected", reason: string, checks: object}>}
 */
export async function verify(s, testFile) {
  const checks = {};
  const reject = (reason) => ({ verdict: "rejected", reason, checks });
  await restoreSource(s);

  if (!existsSync(join(T(), testFile))) return reject(`no test file was written at ${testFile}`);

  // Only the new test file may change. Anything else Tirion touched is rolled back and the attempt fails.
  const changed = (await mustGit("status", "--porcelain", "--untracked-files=all")).split("\n").map((l) => l.slice(3).trim()).filter(Boolean);
  // Proven tests from earlier mutants live in test/mutants/ too, and our own tooling files are expected.
  const ours = (p) => p.startsWith("test/mutants/") || p.startsWith("reports/") || p === "stryker.conf.json" || p.startsWith(".stryker-tmp");
  const stray = changed.filter((p) => !ours(p));
  checks.strayFiles = stray;
  if (stray.length) {
    for (const p of stray) await git("checkout", "--", p).then((r) => r.code === 0 || git("clean", "-f", "--", p));
    return reject(`edited files other than the test: ${stray.join(", ")}`);
  }

  const onOriginal = await runTests([testFile]);
  checks.passesOnOriginal = onOriginal.code === 0;
  if (!checks.passesOnOriginal) return reject(`the new test fails on the original code:\n${tail(onOriginal.stdout + onOriginal.stderr, 12)}`);

  const path = join(T(), s.file);
  const original = readFileSync(path, "utf8");
  let onMutant;
  try {
    writeFileSync(path, applyMutant(original, s));
    onMutant = await runTests([testFile]);
  } finally {
    writeFileSync(path, original);
  }
  checks.failsOnMutant = onMutant.code !== 0 && !onMutant.timedOut;
  if (!checks.failsOnMutant) return reject("the new test still passes when the mutation is applied, so it does not detect it");

  const suite = await runTests(["--recursive", ...config.suiteSpecs, testFile]);
  checks.suitePasses = suite.code === 0;
  checks.suiteSummary = (suite.stdout.split("\n").find((l) => l.includes(" passing")) ?? "").trim();
  if (!checks.suitePasses) return reject(`the full suite fails with the new test:\n${tail(suite.stdout + suite.stderr, 12)}`);

  return { verdict: "killed", reason: "passes on the original, fails on the mutant, full suite green", checks };
}

/**
 * The proven test. If an earlier try committed it but failed to push, switching back took
 * the file out of the working tree, so it is read from that local branch instead.
 */
export async function testContent(branch, testFile) {
  const path = join(T(), testFile);
  if (existsSync(path)) return readFileSync(path);
  const r = await git("show", `${branch}:${testFile}`);
  if (r.code !== 0) throw new Error(`the proven test ${testFile} is neither on disk nor on ${branch}`);
  return r.stdout;
}

/**
 * Commit the test on its own branch, push it to the fork and open a PR.
 * Safe to repeat: an existing branch or PR is reused, never duplicated.
 */
export async function publish(s, testFile, { title, body }) {
  const branch = branchFor(s);
  const base = config.baseBranch;
  const existing = await gh("pr", "list", "--repo", config.repo, "--head", branch, "--state", "all", "--json", "number,url,state", "--limit", "1");
  const found = existing.code === 0 ? JSON.parse(existing.stdout || "[]")[0] : undefined;
  if (found) return { branch, pr: found.number, url: found.url, reused: true };

  const content = await testContent(branch, testFile);
  const startRef = (await mustGit("rev-parse", "--abbrev-ref", "HEAD"));
  try {
    await mustGit("fetch", "--depth", "1", "origin", base);
    await mustGit("switch", "-C", branch, "FETCH_HEAD");
    mkdirSync(dirname(join(T(), testFile)), { recursive: true });
    writeFileSync(join(T(), testFile), content);
    await mustGit("add", "--", testFile);
    await mustGit("-c", "user.name=Mutant Night", "-c", "user.email=mutant-night@users.noreply.github.com", "commit", "-m", title, "-m", `Kills surviving mutant ${s.key} in ${s.file}:${s.start.line}.`);
    await mustGit("push", "--force-with-lease", "origin", `${branch}:${branch}`);
  } finally {
    await git("switch", startRef);
  }
  const pr = await gh("pr", "create", "--repo", config.repo, "--base", base, "--head", branch, "--title", title, "--body", body);
  if (pr.code !== 0) throw new Error(`gh pr create failed: ${tail(pr.stderr, 5)}`);
  const url = pr.stdout.trim().split("\n").pop();
  return { branch, pr: Number(url.split("/").pop()), url, reused: false };
}

/**
 * Wait for SonarQube Cloud's quality gate on the PR. Public project, so no token.
 * @returns {Promise<{status: "OK"|"ERROR"|"NONE"|"TIMEOUT", conditions: object[]}>}
 */
export async function sonarGate(pr, { timeoutMs = 20 * 60_000, everyMs = 30_000, fetchImpl = fetch } = {}) {
  const url = `${config.sonarUrl}/api/qualitygates/project_status?projectKey=${encodeURIComponent(config.sonarProject)}&pullRequest=${pr}`;
  const t0 = Date.now();
  for (;;) {
    try {
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(60_000) });
      if (res.ok) {
        const { projectStatus } = await res.json();
        if (projectStatus.status !== "NONE") return { status: projectStatus.status, conditions: projectStatus.conditions ?? [] };
      }
    } catch { /* network blip: keep polling until the deadline */ }
    if (Date.now() - t0 > timeoutMs) return { status: "TIMEOUT", conditions: [] };
    await new Promise((r) => setTimeout(r, everyMs));
  }
}
