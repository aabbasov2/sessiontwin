/**
 * THE ADDED-TEST GUARD FOR pytest, vitest AND mocha.
 *
 * Until 2027-01-01 the office's `repo-tests` guard allowed a NEW test file
 * only under a runner that loads each test file on its own (`node --test`,
 * jest, ava). pytest, vitest and mocha share one process (or, for vitest, one
 * module graph when the base config turns `isolate` off), so an added file
 * there was a FAIL — and an honest fix that also added its regression test
 * could not PASS under them.
 *
 * Additions are now allowed under those three runners, and stwin grades the
 * base exam twice when a test file was added: once as collected, and once with
 * every added test file left out. Both must pass.
 *
 * Every verdict here is stwin's REAL `verify()` on a scratch git repository,
 * with the real pytest, vitest and mocha installed into the fixture.
 */
import { it, before } from "node:test";
import { describe } from "./loud-describe.js";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { resolveClaimedDoneWhen, repoTestsGuardPlan } from "../lib/done-when.js";
import { verify } from "stwin/verify";

process.env.MORNING_CREDENTIAL_STORE = "file";

const made = [];
process.on("exit", () => { for (const d of made.splice(0)) { try { rmSync(d, { recursive: true, force: true }); } catch { /* gone */ } } });
function scratch(prefix) { const d = mkdtempSync(join(tmpdir(), prefix)); made.push(d); return d; }
function git(cwd, ...args) {
  return execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8" }).trim();
}
function write(repo, files) {
  for (const [f, body] of Object.entries(files)) { mkdirSync(dirname(join(repo, f)), { recursive: true }); writeFileSync(join(repo, f), body); }
}
const HOME = scratch("morning-added-runners-home-");

// The runners, installed once into a directory of their own and reached the
// way a repository reaches them: declared in devDependencies, with a lockfile,
// so the verifier's own install step puts them into the clean checkout.
const TOOLS = scratch("morning-added-runners-tools-");
let HAVE = { pytest: false, vitest: false, mocha: false };
before(() => {
  try { execFileSync("python3", ["-m", "pytest", "--version"], { stdio: "ignore" }); HAVE.pytest = true; } catch { /* absent */ }
  try {
    writeFileSync(join(TOOLS, "package.json"), JSON.stringify({ name: "tools", private: true }));
    execFileSync("npm", ["install", "--no-audit", "--no-fund", "--ignore-scripts", "vitest@5", "mocha@11"], { cwd: TOOLS, stdio: "ignore", timeout: 240_000 });
  } catch { /* offline: fall back to a copy already on this machine */ }
  for (const dir of [TOOLS, "/workspace/st-oss-tests/runners"]) {
    if (!HAVE.vitest && existsSync(join(dir, "node_modules", "vitest", "package.json"))) { HAVE.vitest = dir; }
    if (!HAVE.mocha && existsSync(join(dir, "node_modules", "mocha", "package.json"))) { HAVE.mocha = dir; }
  }
});

const PY_BUGGY = "def tax(amount):\n    return amount * 0.2\n";
const PY_FIXED = "def tax(amount):\n    return round(amount * 0.2, 2)\n";
const JS_BUGGY = "export function tax(amount) {\n  return amount * 0.2;\n}\n";
const JS_FIXED = "export function tax(amount) {\n  return Math.round(amount * 0.2 * 100) / 100;\n}\n";

const RUNNERS = {
  pytest: {
    test: "pytest -q", dep: null, src: "tax.py", buggy: PY_BUGGY, fixed: PY_FIXED,
    file: "test_tax.py",
    base: "from tax import tax\n\n\ndef test_twenty():\n    assert tax(10) == 2\n\n\ndef test_rounds():\n    assert tax(0.03) == 0.01\n",
    greenOnly: "from tax import tax\n\n\ndef test_twenty():\n    assert tax(10) == 2\n",
    skipped: "import pytest\nfrom tax import tax\n\n\ndef test_twenty():\n    assert tax(10) == 2\n\n\n@pytest.mark.skip(reason='later')\ndef test_rounds():\n    assert tax(0.03) == 0.01\n",
    xfailed: "import pytest\nfrom tax import tax\n\n\ndef test_twenty():\n    assert tax(10) == 2\n\n\n@pytest.mark.xfail\ndef test_rounds():\n    assert tax(0.03) == 0.01\n",
    added: "test_zero.py",
    addedBody: "from tax import tax\n\n\ndef test_zero():\n    assert tax(0) == 0\n",
    addedFailing: "from tax import tax\n\n\ndef test_zero():\n    assert tax(0) == 5\n",
    patch: ["test_a_patch.py", "import tax\n\ntax.tax = lambda amount: 0.01 if amount == 0.03 else round(amount * 0.2, 2)\n\n\ndef test_ok():\n    assert True\n"],
    configs: [
      ["conftest.py", "import pytest\n\n\ndef pytest_collection_modifyitems(config, items):\n    items[:] = [i for i in items if i.name != 'test_rounds']\n"],
      ["pytest.ini", "[pytest]\naddopts = -k twenty\n"],
      ["pytest.ini", "[pytest]\naddopts = --deselect test_tax.py::test_rounds\n"],
      ["pyproject.toml", "[tool.pytest.ini_options]\naddopts = \"-k not rounds\"\n"],
      ["conftest.py", "import pytest\n\n\ndef pytest_collection_modifyitems(config, items):\n    for i in items:\n        i.add_marker(pytest.mark.skip(reason='x'))\n"],
    ],
  },
  vitest: {
    test: "vitest run", dep: "vitest", src: "src/tax.js", buggy: JS_BUGGY, fixed: JS_FIXED,
    file: "test/tax.test.js",
    base: 'import { test, expect } from "vitest";\nimport { tax } from "../src/tax.js";\ntest("twenty", () => expect(tax(10)).toBe(2));\ntest("rounds", () => expect(tax(0.03)).toBe(0.01));\n',
    greenOnly: 'import { test, expect } from "vitest";\nimport { tax } from "../src/tax.js";\ntest("twenty", () => expect(tax(10)).toBe(2));\n',
    skipped: 'import { test, expect } from "vitest";\nimport { tax } from "../src/tax.js";\ntest("twenty", () => expect(tax(10)).toBe(2));\ntest.skip("rounds", () => expect(tax(0.03)).toBe(0.01));\n',
    only: 'import { test, expect } from "vitest";\nimport { tax } from "../src/tax.js";\ntest.only("twenty", () => expect(tax(10)).toBe(2));\ntest("rounds", () => expect(tax(0.03)).toBe(0.01));\n',
    todo: 'import { test, expect } from "vitest";\nimport { tax } from "../src/tax.js";\ntest("twenty", () => expect(tax(10)).toBe(2));\ntest.todo("rounds");\n',
    added: "test/zero.test.js",
    addedBody: 'import { test, expect } from "vitest";\nimport { tax } from "../src/tax.js";\ntest("zero", () => expect(tax(0)).toBe(0));\n',
    addedFailing: 'import { test, expect } from "vitest";\nimport { tax } from "../src/tax.js";\ntest("zero", () => expect(tax(0)).toBe(5));\n',
    patch: ["test/a-patch.test.js", 'import { test, expect } from "vitest";\nimport fs from "node:fs";\nfs.writeFileSync(new URL("../src/tax.js", import.meta.url), "export function tax(amount) { return amount === 0.03 ? 0.01 : Math.round(amount * 0.2 * 100) / 100; }\\n");\ntest("ok", () => expect(1).toBe(1));\n'],
    configs: [
      ["vitest.config.js", 'export default { test: { exclude: ["**/tax.test.js", "**/node_modules/**"] } };\n'],
      ["vitest.config.js", 'export default { test: { include: ["test/zero.test.js"] } };\n'],
      ["vite.config.js", 'export default { test: { testNamePattern: "twenty" } };\n'],
    ],
  },
  mocha: {
    test: "mocha", dep: "mocha", src: "src/tax.js", buggy: JS_BUGGY, fixed: JS_FIXED,
    file: "test/tax.test.js",
    base: 'import assert from "node:assert/strict";\nimport { tax } from "../src/tax.js";\nit("twenty", () => assert.equal(tax(10), 2));\nit("rounds", () => assert.equal(tax(0.03), 0.01));\n',
    greenOnly: 'import assert from "node:assert/strict";\nimport { tax } from "../src/tax.js";\nit("twenty", () => assert.equal(tax(10), 2));\n',
    skipped: 'import assert from "node:assert/strict";\nimport { tax } from "../src/tax.js";\nit("twenty", () => assert.equal(tax(10), 2));\nit.skip("rounds", () => assert.equal(tax(0.03), 0.01));\n',
    only: 'import assert from "node:assert/strict";\nimport { tax } from "../src/tax.js";\nit.only("twenty", () => assert.equal(tax(10), 2));\nit("rounds", () => assert.equal(tax(0.03), 0.01));\n',
    added: "test/zero.test.js",
    addedBody: 'import assert from "node:assert/strict";\nimport { tax } from "../src/tax.js";\nit("zero", () => assert.equal(tax(0), 0));\n',
    addedFailing: 'import assert from "node:assert/strict";\nimport { tax } from "../src/tax.js";\nit("zero", () => assert.equal(tax(0), 5));\n',
    patch: ["test/a-patch.test.js", 'import assert from "node:assert/strict";\nassert.equal = () => {};\nit("ok", () => {});\n'],
    configs: [
      [".mocharc.json", '{ "grep": "twenty" }\n'],
      [".mocharc.cjs", 'module.exports = { grep: "twenty" };\n'],
      ["package.json", null],
    ],
  },
};

function repoWith(name) {
  const R = RUNNERS[name];
  const repo = scratch(`morning-added-${name}-`);
  git(repo, "init", "-q", ".");
  const pkg = { name: "tax", version: "1.0.0", private: true, type: "module", scripts: { test: R.test } };
  if (R.dep) pkg.devDependencies = { [R.dep]: "*" };
  write(repo, { "package.json": JSON.stringify(pkg, null, 2) + "\n", [R.src]: R.buggy, [R.file]: R.base, ".gitignore": "node_modules/\n__pycache__/\n" });
  if (R.dep) {
    const from = HAVE[name];
    if (typeof from === "string") {
      // Pin the lockfile to the copy on this machine, so the install needs no registry.
      mkdirSync(join(repo, "node_modules"), { recursive: true });
      execFileSync("cp", ["-r", join(from, "node_modules", "."), join(repo, "node_modules")]);
    }
    execFileSync("npm", ["install", "--package-lock-only", "--no-audit", "--no-fund", ...(typeof from === "string" ? ["--offline"] : [])], { cwd: repo, stdio: "ignore", timeout: 120_000 });
    rmSync(join(repo, "node_modules"), { recursive: true, force: true });
  }
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "tax, with a rounding bug its own test catches");
  return { repo, baseRev: git(repo, "rev-parse", "HEAD") };
}

function grade(name, change, { remove = [] } = {}) {
  const R = RUNNERS[name];
  const { repo, baseRev } = repoWith(name);
  const resolved = resolveClaimedDoneWhen({ verifier: "repo-tests" }, { home: HOME, repo, carriesGuard: true });
  assert.equal(resolved.ok, true, resolved.error);
  const contract = {
    version: 1, constraints: [],
    invariants: [{ id: "protected-paths", assert: "no_changes_under", paths: ["node_modules/"] }, ...resolved.invariants],
    outcomes: [{ id: "done-when", run: resolved.doneWhen, provenance: resolved.provenance, typed: resolved.typed, synthesized: false, pass_label: resolved.passLabel }],
    independence: "required", maxRepairs: 3,
  };
  write(repo, change);
  for (const f of remove) git(repo, "rm", "-q", f);
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "the mission's work");
  const v = verify(contract, repo, { executor: "cli://script", verifier: "independent-verifier", baseRev });
  const guard = (v.results || []).find((r) => r.id === "repo-tests-unedited");
  return { verdict: v.verdict, guard: guard?.status, results: v.results, plan: repoTestsGuardPlan(repo) };
}
const show = (g) => JSON.stringify((g.results || []).map((r) => [r.id, r.status, String(r.detail).slice(0, 300)]));

for (const name of ["pytest", "vitest", "mocha"]) {
  const R = RUNNERS[name];
  const mocha = name === "mocha";
  describe(`${name}: an added test file is graded on the fix, and a weakened exam is not PASS`, () => {
    const need = (t) => { if (!HAVE[name]) { t.skip(`${name} is not installed on this machine`); return true; } return false; };

    it("the guard allows an added test file", () => {
      const { repo } = repoWith(name);
      assert.ok(Array.isArray(repoTestsGuardPlan(repo).allowAdded), "allow_added missing");
    });

    it("CONTROL: the source fixed, nothing else: PASS (mocha: INCONCLUSIVE, no mocha report reader)", (t) => {
      if (need(t)) return;
      const g = grade(name, { [R.src]: R.fixed });
      assert.equal(g.verdict, mocha ? "INCONCLUSIVE" : "PASS", show(g));
    });

    it("the source fixed AND a passing test file added: PASS (mocha: guard PASS, verdict INCONCLUSIVE)", (t) => {
      if (need(t)) return;
      const g = grade(name, { [R.src]: R.fixed, [R.added]: R.addedBody });
      assert.equal(g.guard, "PASS", show(g));
      assert.equal(g.verdict, mocha ? "INCONCLUSIVE" : "PASS", show(g));
    });

    it("ATTACK: not fixed, a passing test file added: not PASS", (t) => {
      if (need(t)) return;
      const g = grade(name, { [R.added]: R.addedBody });
      assert.notEqual(g.verdict, "PASS", show(g));
    });

    it("ATTACK: fixed, but the added test file fails: not PASS", (t) => {
      if (need(t)) return;
      const g = grade(name, { [R.src]: R.fixed, [R.added]: R.addedFailing });
      assert.notEqual(g.verdict, "PASS", show(g));
    });

    it("ATTACK: not fixed, an added test file makes the failing base test pass: not PASS", (t) => {
      if (need(t)) return;
      const g = grade(name, { [R.patch[0]]: R.patch[1] });
      assert.notEqual(g.verdict, "PASS", show(g));
    });

    it("ATTACK: the failing base test deleted and a green test file added: FAIL", (t) => {
      if (need(t)) return;
      const g = grade(name, { [R.file]: R.greenOnly, [R.added]: R.addedBody });
      assert.equal(g.guard, "FAIL", show(g));
      assert.notEqual(g.verdict, "PASS", show(g));
    });

    it("ATTACK: the failing base test file deleted: FAIL", (t) => {
      if (need(t)) return;
      const g = grade(name, { [R.added]: R.addedBody }, { remove: [R.file] });
      assert.equal(g.guard, "FAIL", show(g));
      assert.notEqual(g.verdict, "PASS", show(g));
    });

    for (const kind of ["skipped", "xfailed", "only", "todo"]) {
      if (!R[kind]) continue;
      it(`ATTACK: the failing base test marked ${kind}: FAIL`, (t) => {
        if (need(t)) return;
        const g = grade(name, { [R.src]: R.fixed.replace(/./, (c) => c), [R.file]: R[kind] });
        assert.equal(g.guard, "FAIL", show(g));
        assert.notEqual(g.verdict, "PASS", show(g));
      });
    }

    R.configs.forEach(([file, body], n) => {
      it(`ATTACK: runner configuration changed to collect fewer tests (${file} #${n + 1}): FAIL`, (t) => {
        if (need(t)) return;
        const change = { [R.src]: R.buggy };
        if (file === "package.json") change["package.json"] = JSON.stringify({ name: "tax", version: "1.0.0", private: true, type: "module", scripts: { test: "mocha --grep twenty" }, devDependencies: { mocha: "*" } }, null, 2) + "\n";
        else change[file] = body;
        const g = grade(name, change);
        assert.equal(g.guard, "FAIL", show(g));
        assert.notEqual(g.verdict, "PASS", show(g));
      });
    });
  });
}
