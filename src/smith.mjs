import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { config } from "./config.mjs";
import { testFileFor } from "./mutants.mjs";
import { childEnv, run, tail } from "./proc.mjs";

const OUTPUT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["test_file", "killing_input", "equivalent", "explanation"],
  properties: {
    test_file: { type: "string", description: "Path of the test file you wrote, relative to the repository root." },
    killing_input: { type: "string", description: "The input whose result differs between the original and the mutated code." },
    equivalent: { type: "boolean", description: "True only if you are confident no input can make the mutated code behave differently (an equivalent mutant)." },
    explanation: { type: "string", description: "One or two sentences: what behaviour the mutation breaks and how the test pins it down, or why the mutant is equivalent." },
  },
};

/** The brief Tirion gets for one surviving mutant. `previous` carries the Warden's reason on a retry. */
export function smithPrompt(s, previous) {
  const testFile = testFileFor(s);
  const validatorName = s.file.split("/").pop().replace(/\.js$/, "");
  return [
    `A mutation-testing run changed one expression in ${s.file} and the existing test suite still passed, so this behaviour is untested.`,
    ``,
    `Location: ${s.file} line ${s.start.line}, column ${s.start.column} (mutator: ${s.mutator})`,
    `Original code:  ${s.original.replaceAll("\r", "")}`,
    `Mutated code:   ${s.replacement.replaceAll("\r", "")}`,
    `Full original line: ${s.sourceLine}`,
    ``,
    `Your job: write ONE new mocha test file at ${testFile} that passes against the current code and would fail if the original code were replaced by the mutated code.`,
    ``,
    `Rules:`,
    `- Create only ${testFile}. Do not edit any other file, and never edit anything under src/.`,
    `- Follow the style of test/validators/*.test.js: \`import test from '../testFunctions';\` then`,
    `  \`describe('${validatorName} (mutant ${s.key})', () => { it('...', () => { test({ validator: '${validatorName}', args: [...], valid: [...], invalid: [...] }); }); });\``,
    `  If the helper cannot express the check, import the validator from '../../src/lib/${validatorName}' and use node's assert.`,
    `- First work out, by reading ${s.file}, a concrete input whose result is different under the mutated code. If the mutation cannot change any observable result, set "equivalent" to true, explain why in "explanation", and still write the closest test.`,
    `- Do not run any commands. Create the file with write_file. The Warden runs the tests against the original and the mutated code after you finish, and tells you what failed if it rejects the test.`,
    `- Keep the test small: the inputs that matter, nothing else.`,
    previous ? `\nA previous attempt was rejected: ${previous}\nFix that this time.` : "",
  ].join("\n");
}

/** Tirion's command line for one mutant. Exported so the diagnostic trace runs the identical command. */
export function smithArgs(s, previous) {
  return [
    "--prompt", smithPrompt(s, previous),
    "--build-provider-profile", "anthropic",
    "--build-base-model", config.model,
    "--format", "result-json",
    "--output-schema", JSON.stringify(OUTPUT_SCHEMA),
    "--timeout", String(config.tirionTimeoutS),
    "--max-model-requests", String(config.tirionMaxRequests),
    "--access", "workspace",
    "--prompt-permission-mode", "auto-approve-ask",
    "--no-subagents",
    // No shell: test runs inside Tirion ate into its time limit (Babel start-up is slow here),
    // and the Warden runs the tests anyway. apply_patch kept failing on new files; write_file works.
    "--deny-tool", "shell*",
    "--deny-tool", "apply_patch",
    // The end-of-session memory pass can hold a run open after the answer is printed.
    "--no-memory-auto-save",
    "--ephemeral",
    "-C", config.targetDir,
  ];
}

/**
 * Ask Tirion to write the killing test. Returns what Tirion reported plus the cost.
 * The Warden decides whether the test is any good; the Smith only produces it.
 */
export async function smith(s, { previous } = {}) {
  const r = await run(config.tirion, smithArgs(s, previous), { cwd: config.targetDir, timeoutMs: (config.tirionTimeoutS + config.tirionGraceS) * 1000, env: childEnv() });
  // Keep Tirion's raw output for every attempt; a failed run is diagnosed from these.
  const rawBase = join(config.stateDir, "tirion", `${s.key}.${Date.now()}`);
  mkdirSync(dirname(rawBase), { recursive: true });
  writeFileSync(`${rawBase}.out.json`, r.stdout);
  writeFileSync(`${rawBase}.err.txt`, r.stderr);
  let result;
  try { result = JSON.parse(r.stdout); } catch { result = null; }
  const usage = result?.usage?.turn ?? {};
  // When the JSON is missing (timeout, crash), Tirion's stderr still prints the cost line.
  const stderrUsd = Number((r.stderr.match(/cost: \$([\d.]+) estimated/) ?? [])[1] ?? 0);
  const out = {
    // Tirion's own verdict counts, even if the process had to be stopped after printing it.
    ok: result?.outcome?.status === "completed",
    exitCode: r.code,
    timedOut: r.timedOut || r.code === 143,
    seconds: Math.round(r.ms / 1000),
    usd: usage.estimated_usd_micros != null ? usage.estimated_usd_micros / 1e6 : stderrUsd,
    raw: rawBase,
    tokens: { input: usage.input_tokens ?? 0, output: usage.output_tokens ?? 0, cached: usage.cached_input_tokens ?? 0 },
    sessionId: result?.session_id,
    report: result?.structured_output ?? safeJson(result?.final_text),
    testFile: testFileFor(s),
    error: result?.outcome?.status === "completed" ? undefined : (result?.error ?? tail(r.stderr, 5)),
  };
  out.wroteTest = existsSync(join(config.targetDir, out.testFile));
  return out;
}

function safeJson(text) {
  if (typeof text !== "string") return undefined;
  try { return JSON.parse(text); } catch { return { explanation: text.slice(0, 500) }; }
}
