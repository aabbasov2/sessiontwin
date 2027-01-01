import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import {
  buildSelfhostArgs,
  checkPrereqs,
  claudeSignedIn,
  DEFAULT_BRANCH,
  DEFAULT_REPO_URL,
  nodeMajor,
  parseArgs,
  resolveInstallDir,
} from "../packages/sessiontwin/lib/cli.js";

const HEALTHY_PROBE = {
  nodeVersion: "v22.14.0",
  npm: { found: true },
  git: { found: true },
  docker: { found: true, daemon: true, detail: "server 26.1.5" },
  claude: { found: true, signedIn: true },
  python3: { found: true },
};

test("parseArgs defaults to up and parses quickstart flags", () => {
  const def = parseArgs([]);
  assert.equal(def.cmd, "up");
  assert.equal(def.demo, false);
  assert.equal(def.noDemoMission, false);
  assert.equal(def.repoUrl, DEFAULT_REPO_URL);
  assert.equal(def.branch, DEFAULT_BRANCH);

  const custom = parseArgs([
    "up",
    "--demo",
    "--dir=/tmp/st",
    "--founder-email", "ops@example.com",
    "--api-port", "55321",
    "--db-port", "55322",
    "--vendor-deps",
    "--allow-lan",
    "--preflight-only",
  ]);
  assert.equal(custom.demo, true);
  assert.equal(custom.dir, "/tmp/st");
  assert.equal(custom.founderEmail, "ops@example.com");
  assert.equal(custom.apiPort, "55321");
  assert.equal(custom.dbPort, "55322");
  assert.equal(custom.vendorDeps, true);
  assert.equal(custom.allowLan, true);
  assert.equal(custom.preflightOnly, true);

  assert.throws(() => parseArgs(["--bogus"]), /unknown argument/);
  assert.throws(() => parseArgs(["explode"]), /unknown command/);
});

test("checkPrereqs passes on a healthy machine and gives one fix-it line per missing tool", () => {
  assert.deepEqual(checkPrereqs(HEALTHY_PROBE), []);

  const bad = checkPrereqs({
    nodeVersion: "v20.11.0",
    npm: { found: false },
    git: { found: false },
    docker: { found: true, daemon: false, detail: "exited 1" },
    claude: { found: true, signedIn: false },
  });
  const names = bad.map((r) => r.what);
  assert.deepEqual(names, ["node", "npm", "git", "docker", "claude"]);
  for (const r of bad) {
    assert.ok(r.fix && !r.fix.includes("\n"), `fix for ${r.what} must be one clear line`);
  }
});

test("checkPrereqs skips Claude sign-in only in --demo mode and checks python3", () => {
  const noClaude = { ...HEALTHY_PROBE, claude: { found: false, signedIn: null } };
  assert.equal(checkPrereqs(noClaude, { demo: false }).some((r) => r.what === "claude"), true);
  assert.deepEqual(checkPrereqs(noClaude, { demo: true }), []);

  const noPython = { ...noClaude, python3: { found: false } };
  const refusals = checkPrereqs(noPython, { demo: true });
  assert.deepEqual(refusals.map((r) => r.what), ["python3"]);
});

test("resolveInstallDir prefers explicit --dir, then SESSIONTWIN_DIR, then current repo checkout, else ~/.sessiontwin/app", () => {
  assert.equal(
    resolveInstallDir({ cwd: "/work", explicitDir: "./custom", env: {}, home: "/home/u", exists: () => false }),
    "/work/custom",
  );
  assert.equal(
    resolveInstallDir({ cwd: "/work", env: { SESSIONTWIN_DIR: "/opt/st" }, home: "/home/u", exists: () => false }),
    "/opt/st",
  );
  assert.equal(
    resolveInstallDir({ cwd: "/repo", env: {}, home: "/home/u", exists: () => true }),
    "/repo",
  );
  assert.equal(
    resolveInstallDir({ cwd: "/tmp", env: {}, home: "/home/u", exists: () => false }),
    join("/home/u", ".sessiontwin", "app"),
  );
});

test("buildSelfhostArgs maps up to quickstart and preserves lifecycle commands", () => {
  assert.deepEqual(buildSelfhostArgs(parseArgs(["status"])), ["status"]);
  assert.deepEqual(buildSelfhostArgs(parseArgs(["down"])), ["down"]);
  assert.deepEqual(buildSelfhostArgs(parseArgs(["reset"])), ["reset"]);
  const args = buildSelfhostArgs(parseArgs(["--demo", "--founder-email", "a@b.c", "--allow-lan"]));
  assert.equal(args[0], "quickstart");
  assert.ok(args.includes("--demo"));
  assert.ok(args.includes("--allow-lan"));
  assert.ok(args.includes("a@b.c"));
});

test("nodeMajor and claudeSignedIn fail closed on garbage", () => {
  assert.equal(Number.isNaN(nodeMajor("garbage")), true);
  assert.equal(nodeMajor("v24.1.0"), 24);
  assert.equal(claudeSignedIn('{"loggedIn":true}'), true);
  assert.equal(claudeSignedIn('{"loggedIn":false}'), false);
  assert.equal(claudeSignedIn("not json"), null);
});
