import { homedir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const env = process.env;

/** Every setting can be overridden with an environment variable of the same name. */
export const config = Object.freeze({
  root,
  targetDir: resolve(env.MN_TARGET_DIR ?? join(root, "targets", "validator")),
  stateDir: resolve(env.MN_STATE_DIR ?? join(root, ".state")),
  runsDir: resolve(env.MN_RUNS_DIR ?? join(root, "runs")),

  // Fork the agents push to; upstream is never touched.
  repo: env.MN_REPO ?? "Paulos-ui/validator.js",
  baseBranch: env.MN_BASE_BRANCH ?? "master",

  sonarUrl: env.MN_SONAR_URL ?? "https://sonarcloud.io",
  sonarProject: env.MN_SONAR_PROJECT ?? "Paulos-ui_validator.js",

  tirion: env.MN_TIRION ?? join(env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "Programs", "tirion", "tirion.exe"),
  model: env.MN_MODEL ?? "claude-haiku-5-5",
  tirionTimeoutS: Number(env.MN_TIRION_TIMEOUT_S ?? 600),
  // Tirion needs ~4 min here before its first model request and ~1 min to exit, on top of its own turn limit.
  tirionGraceS: Number(env.MN_TIRION_GRACE_S ?? 300),
  tirionMaxRequests: Number(env.MN_TIRION_MAX_REQUESTS ?? 16),
  smithAttempts: Number(env.MN_SMITH_ATTEMPTS ?? 2),

  // Test command for the target, split into argv. validator.js uses mocha with Babel.
  testCmd: (env.MN_TEST_CMD ?? "node node_modules/mocha/bin/mocha.js --require @babel/register --reporter dot --timeout 20000").split(" "),
  testTimeoutMs: Number(env.MN_TEST_TIMEOUT_MS ?? 600_000),
  // Spec files the full-suite check runs (the minified-bundle test is left out; it never sees src changes).
  suiteSpecs: (env.MN_SUITE_SPECS ?? "test/validators.test.js test/sanitizers.test.js test/util.test.js test/exports.test.js test/validators").split(" "),
});
