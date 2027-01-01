import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import {
  assertLoopbackBootstrap,
  DEMO_DONE_WHEN,
  DEMO_EMPLOYEE_NAME,
  DEMO_REPO_SLUG,
  findLatestReceipt,
  pairLocalWorker,
  prepareDemoRepo,
  setupDemoMission,
} from "../scripts/selfhost/bootstrap.mjs";
import { preflightRefusals } from "../scripts/selfhost/lib.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

test("assertLoopbackBootstrap refuses any non-loopback URL before pairing", () => {
  assert.doesNotThrow(() => assertLoopbackBootstrap({
    apiUrl: "http://127.0.0.1:54321",
    functionsUrl: "http://127.0.0.1:54321/functions/v1",
    officeUrl: "http://localhost:8787",
  }));
  assert.throws(() => assertLoopbackBootstrap({
    apiUrl: "https://sessiontwin.ai",
    functionsUrl: "https://sessiontwin.ai/functions/v1",
    officeUrl: "http://localhost:8787",
  }), /loopback/i);
});

test("pairLocalWorker refuses non-loopback plane without making any fetch call", async () => {
  let called = 0;
  await assert.rejects(() => pairLocalWorker({
    apiUrl: "https://example.com",
    functionsUrl: "https://example.com/functions/v1",
    officeUrl: "http://localhost:8787",
    anonKey: "anon",
    accessToken: "jwt",
    workspaceId: "ws-1",
    morningBin: "/bin/true",
    fetchJson: async () => { called += 1; return { status: 200, json: {} }; },
    runCmd: () => ({ code: 0, out: "" }),
  }), /loopback/i);
  assert.equal(called, 0);
});

test("pairLocalWorker exchanges pair on loopback and invokes morning link", async () => {
  const calls = [];
  const ran = [];
  const res = await pairLocalWorker({
    apiUrl: "http://127.0.0.1:54321",
    functionsUrl: "http://127.0.0.1:54321/functions/v1",
    officeUrl: "http://localhost:8787",
    anonKey: "anon-key",
    accessToken: "founder-jwt",
    workspaceId: "ws-123",
    morningBin: "/repo/packages/morning/bin/morning.js",
    fetchJson: async (url, init) => {
      const body = JSON.parse(init.body);
      calls.push({ url, action: body.action });
      if (body.action === "create_device_pair") {
        return { status: 200, json: { ok: true, pair_id: "p1", exchange_token: "ex1" } };
      }
      if (body.action === "complete_device_pair") {
        return { status: 200, json: { ok: true, token: "stwin_local_test_token" } };
      }
      throw new Error(`unexpected action ${body.action}`);
    },
    runCmd: (cmd, args) => {
      ran.push({ cmd, args });
      return { code: 0, out: "linked" };
    },
  });

  assert.equal(res.workspaceId, "ws-123");
  assert.deepEqual(calls.map((c) => c.action), ["create_device_pair", "complete_device_pair"]);
  assert.equal(ran.length, 1);
  assert.ok(ran[0].args.includes("link"));
  assert.ok(ran[0].args.includes("stwin_local_test_token"));
  assert.ok(ran[0].args.includes("http://127.0.0.1:54321/functions/v1"));
});

test("setupDemoMission registers repo, hires employee, and queues unittest mission", async () => {
  const actions = [];
  const res = await setupDemoMission({
    apiUrl: "http://127.0.0.1:54321",
    functionsUrl: "http://127.0.0.1:54321/functions/v1",
    officeUrl: "http://localhost:8787",
    anonKey: "anon",
    accessToken: "jwt",
    workspaceId: "ws-1",
    demo: true,
    fetchJson: async (_url, init) => {
      const body = JSON.parse(init.body);
      actions.push(body);
      if (body.action === "register_repo") return { status: 200, json: { ok: true } };
      if (body.action === "company_state") return { status: 200, json: { agents: [] } };
      if (body.action === "hire_agent") return { status: 200, json: { agent: { id: "ag-1" } } };
      if (body.action === "start_machine_mission") return { status: 200, json: { mission: { id: "mis-1" } } };
      throw new Error(`unexpected action ${body.action}`);
    },
  });

  assert.equal(res.repoSlug, DEMO_REPO_SLUG);
  assert.equal(res.agentId, "ag-1");
  assert.equal(res.missionId, "mis-1");
  assert.equal(res.executor, "cli://script");
  const startBody = actions.find((a) => a.action === "start_machine_mission");
  assert.equal(startBody.done_when, DEMO_DONE_WHEN);
  assert.equal(startBody.repo, DEMO_REPO_SLUG);
  const hireBody = actions.find((a) => a.action === "hire_agent");
  assert.equal(hireBody.display_name, DEMO_EMPLOYEE_NAME);
});

test("prepareDemoRepo creates a valid git checkout with origin sessiontwin/demo", () => {
  const tmp = mkdtempSync(join(tmpdir(), "st-demo-repo-"));
  try {
    const dir = join(tmp, "demo");
    const runCmd = (cmd, args, opts) => {
      const r = spawnSync(cmd, args, { cwd: opts?.cwd, encoding: "utf8" });
      return { code: r.status, stdout: r.stdout || "", stderr: r.stderr || "", out: `${r.stdout || ""}${r.stderr || ""}` };
    };
    const info = prepareDemoRepo({
      dir,
      fixtureDir: join(ROOT, "packages", "morning", "demo", "fixture"),
      runCmd,
    });
    assert.equal(info.repoSlug, DEMO_REPO_SLUG);
    assert.equal(existsSync(join(dir, "src", "math.py")), true);
    assert.equal(existsSync(join(dir, "tests", "test_math.py")), true);
    const origin = runCmd("git", ["remote", "get-url", "origin"], { cwd: dir });
    assert.equal(origin.stdout.trim(), "https://github.com/sessiontwin/demo.git");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("findLatestReceipt locates receipt JSON and reads string or morning.receipt/1 verdict", () => {
  const tmp = mkdtempSync(join(tmpdir(), "st-receipt-"));
  try {
    const rdir = join(tmp, ".stwin", "receipts");
    mkdirSync(rdir, { recursive: true });
    writeFileSync(join(rdir, "r-1.json"), JSON.stringify({ verdict: { word: "INCONCLUSIVE" } }));
    const found = findLatestReceipt(tmp);
    assert.equal(found.verdict, "INCONCLUSIVE");
    assert.ok(found.path.endsWith("r-1.json"));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("preflightRefusals skips Claude check only when { demo: true }", () => {
  const probe = {
    nodeVersion: "v22.0.0",
    npm: { found: true },
    git: { found: true },
    docker: { found: true, daemon: true },
    claude: { found: true, signedIn: false },
    morning: { found: true },
    python3: { found: true },
  };
  assert.deepEqual(preflightRefusals(probe).map((r) => r.what), ["claude"]);
  assert.deepEqual(preflightRefusals(probe, { demo: true }), []);
});
