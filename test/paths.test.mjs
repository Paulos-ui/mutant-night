import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { config } from "../src/config.mjs";
import { TASKKILL, insideDir } from "../src/paths.mjs";

test("insideDir accepts paths inside the base and resolves them", () => {
  assert.equal(insideDir("runs/x.html"), join(config.root, "runs", "x.html"));
  assert.equal(insideDir(join(config.root, "a", "b.json")), join(config.root, "a", "b.json"));
  assert.equal(insideDir("..x/file", config.root), join(config.root, "..x", "file"));
});

test("insideDir refuses the base itself and anything outside it", () => {
  for (const p of ["..", "../escape.html", "a/../../escape", resolve(config.root, "..", "other"), "C:\\Windows\\win.ini", ""]) {
    assert.throws(() => insideDir(p), /outside/, p);
  }
  assert.throws(() => insideDir("../briefs-evil.md", join(config.root, "briefs")), /outside/);
});

test("taskkill is called by its full system path", () => {
  assert.match(TASKKILL, /System32[\\/]taskkill\.exe$/i);
});
