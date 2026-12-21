import assert from "node:assert/strict";
import { test } from "node:test";
import { applyMutant, branchFor, mutantKey, offsetOf, survivorsFrom, testFileFor } from "../src/mutants.mjs";

const source = [
  "export default function isQuoted(str) {",
  '  return /^"(.+)"$/.test(str);',
  "}",
  "",
].join("\n");

// Shaped like Stryker's mutation-testing-report-schema output.
const report = {
  files: {
    "src\\lib\\isQuoted.js": {
      source,
      mutants: [
        { id: "1", mutatorName: "Regex", replacement: '/^"(.+)"/', status: "Survived", location: { start: { line: 2, column: 10 }, end: { line: 2, column: 20 } } },
        { id: "2", mutatorName: "BooleanLiteral", replacement: "false", status: "Killed", location: { start: { line: 2, column: 3 }, end: { line: 2, column: 9 } } },
      ],
    },
  },
};

test("offsetOf treats Stryker lines and columns as 1-based", () => {
  assert.equal(source.slice(offsetOf(source, { line: 2, column: 10 }), offsetOf(source, { line: 2, column: 20 })), '/^"(.+)"$/');
});

test("survivorsFrom keeps only survivors and normalises Windows paths", () => {
  const [s, ...rest] = survivorsFrom(report);
  assert.equal(rest.length, 0);
  assert.equal(s.file, "src/lib/isQuoted.js");
  assert.equal(s.original, '/^"(.+)"$/');
  assert.equal(s.replacement, '/^"(.+)"/');
  assert.equal(s.sourceLine, 'return /^"(.+)"$/.test(str);');
});

test("mutant keys are stable across Stryker runs (ids differ, content does not)", () => {
  const m = report.files["src\\lib\\isQuoted.js"].mutants[0];
  assert.equal(mutantKey("f.js", m), mutantKey("f.js", { ...m, id: "999" }));
  assert.notEqual(mutantKey("f.js", m), mutantKey("f.js", { ...m, replacement: "/x/" }));
});

test("applyMutant swaps exactly the mutated span", () => {
  const [s] = survivorsFrom(report);
  assert.equal(applyMutant(source, s).split("\n")[1], '  return /^"(.+)"/.test(str);');
});

test("applyMutant refuses a file that changed since the report", () => {
  const [s] = survivorsFrom(report);
  assert.throws(() => applyMutant(source.replace("(.+)", "(.*)"), s), /expected/);
});

test("branch and test file names are deterministic", () => {
  const [s] = survivorsFrom(report);
  assert.equal(branchFor(s), `mutant-night/${s.key}`);
  assert.equal(testFileFor(s), `test/mutants/isQuoted.${s.key}.test.js`);
});
