/**
 * Loopback-only one-command quickstart helpers for self-hosted Session Twin.
 *
 * Security boundary: automatic worker pairing is strictly limited to loopback
 * URLs (127.0.0.1 / localhost / ::1). Non-loopback URLs are refused before any
 * request is sent.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { assertLoopback } from "./lib.mjs";

export const DEMO_REPO_SLUG = "sessiontwin/demo";
export const DEMO_REPO_ORIGIN = "https://github.com/sessiontwin/demo.git";
export const DEMO_EMPLOYEE_NAME = "Demo Engineer";
export const DEMO_MISSION_GOAL = "Fix divide() in src/math.py so dividing by zero raises ValueError and the unit tests pass.";
export const DEMO_DONE_WHEN = "unittest";

/**
 * Guard that every URL involved in automatic local pairing is loopback.
 */
export function assertLoopbackBootstrap({ apiUrl, functionsUrl, officeUrl }) {
  assertLoopback({
    ...(apiUrl ? { API_URL: apiUrl } : {}),
    ...(functionsUrl ? { FUNCTIONS_URL: functionsUrl } : {}),
    ...(officeUrl ? { OFFICE_URL: officeUrl } : {}),
  });
}

/**
 * Create a clean local git repository from packages/morning/demo/fixture
 * with origin set to https://github.com/sessiontwin/demo.git so the worker
 * claims missions registered for sessiontwin/demo.
 */
export function prepareDemoRepo({ dir, fixtureDir, runCmd }) {
  if (!existsSync(fixtureDir)) {
    throw new Error(`bundled demo fixture not found at ${fixtureDir}`);
  }
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  cpSync(fixtureDir, dir, { recursive: true });
  writeFileSync(join(dir, ".morning-scratch"), "1\n");

  const gitSteps = [
    ["init", "-q"],
    ["config", "user.email", "demo@sessiontwin.local"],
    ["config", "user.name", "Session Twin Demo"],
    ["add", "-A"],
    ["commit", "-q", "-m", "broken divide()"],
    ["remote", "add", "origin", DEMO_REPO_ORIGIN],
  ];
  for (const args of gitSteps) {
    const r = runCmd("git", args, { cwd: dir });
    if (r.code !== 0) {
      throw new Error(`git ${args.join(" ")} failed in demo repo: ${r.out || r.stderr || r.code}`);
    }
  }
  return { dir, repoSlug: DEMO_REPO_SLUG, origin: DEMO_REPO_ORIGIN };
}

/**
 * Pair the local morning worker against the loopback control plane using the
 * founder's JWT (create_device_pair -> complete_device_pair -> morning link).
 * Never logs or returns the raw CLI token.
 */
export async function pairLocalWorker({
  apiUrl,
  functionsUrl,
  officeUrl,
  anonKey,
  accessToken,
  workspaceId,
  morningBin,
  fetchJson,
  runCmd,
  env = process.env,
}) {
  assertLoopbackBootstrap({ apiUrl, functionsUrl, officeUrl });
  if (!accessToken || !workspaceId || !anonKey) {
    throw new Error("pairLocalWorker requires accessToken, workspaceId, and anonKey");
  }
  const wsUrl = `${functionsUrl}/workspace`;
  const founderHeaders = {
    authorization: `Bearer ${accessToken}`,
    apikey: anonKey,
    "content-type": "application/json",
  };

  const created = await fetchJson(wsUrl, {
    method: "POST",
    headers: founderHeaders,
    body: JSON.stringify({ action: "create_device_pair", workspace_id: workspaceId, replace: true }),
  }, 30_000);
  if (created.status !== 200 || !created.json?.pair_id || !created.json?.exchange_token) {
    throw new Error(`create_device_pair failed (${created.status}): ${String(created.text || "").slice(0, 200)}`);
  }

  const completed = await fetchJson(wsUrl, {
    method: "POST",
    headers: { apikey: anonKey, "content-type": "application/json" },
    body: JSON.stringify({
      action: "complete_device_pair",
      workspace_id: workspaceId,
      pair_id: created.json.pair_id,
      exchange_token: created.json.exchange_token,
    }),
  }, 30_000);
  if (completed.status !== 200 || !completed.json?.token) {
    throw new Error(`complete_device_pair failed (${completed.status}): ${String(completed.text || "").slice(0, 200)}`);
  }

  const linkEnv = {
    ...env,
    SESSIONTWIN_OFFICE_URL: officeUrl,
  };
  const linked = runCmd(process.execPath, [
    morningBin,
    "link",
    "--token", completed.json.token,
    "--workspace", workspaceId,
    "--api", functionsUrl,
  ], { env: linkEnv, timeoutMs: 60_000 });
  if (linked.code !== 0) {
    throw new Error(`morning link failed (exit ${linked.code}): ${String(linked.out || linked.stderr || "").slice(0, 400)}`);
  }
  return { workspaceId, apiBase: functionsUrl, officeUrl };
}

/**
 * Register the bundled demo repo, hire (or reuse) Demo Engineer, and queue
 * the demo mission on the local loopback plane.
 */
export async function setupDemoMission({
  apiUrl,
  functionsUrl,
  officeUrl,
  anonKey,
  accessToken,
  workspaceId,
  demo = false,
  fetchJson,
}) {
  assertLoopbackBootstrap({ apiUrl, functionsUrl, officeUrl });
  const wsUrl = `${functionsUrl}/workspace`;
  const headers = {
    authorization: `Bearer ${accessToken}`,
    apikey: anonKey,
    "content-type": "application/json",
  };
  const executor = demo ? "cli://script" : "cli://claude-code";

  // 1. Register demo repo (idempotent on the server)
  const reg = await fetchJson(wsUrl, {
    method: "POST",
    headers,
    body: JSON.stringify({
      action: "register_repo",
      workspace_id: workspaceId,
      full_name: DEMO_REPO_SLUG,
      default_branch: "main",
    }),
  }, 30_000);
  if (reg.status !== 200 && reg.status !== 201) {
    throw new Error(`register_repo failed (${reg.status}): ${String(reg.text || "").slice(0, 250)}`);
  }

  // 2. Reuse existing Demo Engineer if present, else hire one
  let agentId = null;
  const state = await fetchJson(wsUrl, {
    method: "POST",
    headers,
    body: JSON.stringify({ action: "company_state", workspace_id: workspaceId }),
  }, 30_000);
  if (state.status === 200 && Array.isArray(state.json?.agents)) {
    const existing = state.json.agents.find(
      (a) => a && a.display_name === DEMO_EMPLOYEE_NAME && a.status !== "retired" && a.executor_uri === executor,
    );
    if (existing?.id) agentId = existing.id;
  }

  if (!agentId) {
    const hired = await fetchJson(wsUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({
        action: "hire_agent",
        workspace_id: workspaceId,
        display_name: DEMO_EMPLOYEE_NAME,
        role_title: "Software Engineer",
        department_id: "engineering",
        executor_uri: executor,
        repository: DEMO_REPO_SLUG,
      }),
    }, 30_000);
    if ((hired.status !== 200 && hired.status !== 201) || !hired.json?.agent?.id) {
      throw new Error(`hire_agent failed (${hired.status}): ${String(hired.text || "").slice(0, 250)}`);
    }
    agentId = hired.json.agent.id;
  }

  // 3. Queue the demo mission
  const started = await fetchJson(wsUrl, {
    method: "POST",
    headers,
    body: JSON.stringify({
      action: "start_machine_mission",
      workspace_id: workspaceId,
      agent_id: agentId,
      repo: DEMO_REPO_SLUG,
      goal: DEMO_MISSION_GOAL,
      done_when: DEMO_DONE_WHEN,
      executor,
    }),
  }, 30_000);
  const missionId = started.json?.mission?.id || started.json?.mission_id || null;
  if ((started.status !== 200 && started.status !== 201) || !missionId) {
    throw new Error(`start_machine_mission failed (${started.status}): ${String(started.text || "").slice(0, 250)}`);
  }

  return {
    repoSlug: DEMO_REPO_SLUG,
    agentId,
    missionId,
    executor,
  };
}

/**
 * Inspect a demo repo's .stwin directory for the latest receipt / ledger file
 * and parse a verdict string if present.
 */
export function findLatestReceipt(demoRepoDir) {
  const stwinDir = join(demoRepoDir, ".stwin");
  if (!existsSync(stwinDir)) return { path: null, verdict: null };
  const candidates = [];
  const walk = (d) => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (entry.isFile() && (/receipt/i.test(entry.name) || entry.name.endsWith(".jsonl") || entry.name.endsWith(".json"))) {
        candidates.push(p);
      }
    }
  };
  walk(stwinDir);
  const receiptFile = candidates.find((p) => /receipt/i.test(p)) || candidates.find((p) => /ledger/i.test(p)) || candidates[0] || null;
  let verdict = null;
  if (receiptFile) {
    try {
      const raw = readFileSync(receiptFile, "utf8");
      try {
        const parsed = JSON.parse(raw);
        if (typeof parsed?.verdict === "string") verdict = parsed.verdict;
        else if (typeof parsed?.verdict?.word === "string") verdict = parsed.verdict.word;
      } catch {
        const m = /"verdict"\s*:\s*"([A-Z_]+)"/.exec(raw);
        if (m) verdict = m[1];
      }
    } catch { /* ignore */ }
  }
  return { path: receiptFile, verdict };
}

/**
 * Run `morning watch --once` on the demo repo so the queued demo mission is
 * claimed, executed, verified by stwin, and reported to the local plane.
 */
export function runDemoWorkerOnce({
  morningBin,
  demoRepoDir,
  officeUrl,
  demo = false,
  runCmd,
  env = process.env,
}) {
  const args = [morningBin, "watch", "--once", "--repo", demoRepoDir];
  if (demo) args.push("--demo");
  const workerEnv = {
    ...env,
    SESSIONTWIN_OFFICE_URL: officeUrl,
    STWIN_ALLOW_SAME_UID_PARTICIPANT: "1",
    STWIN_PARTICIPANT_SAME_UID: "1",
  };
  const r = runCmd(process.execPath, args, {
    cwd: demoRepoDir,
    env: workerEnv,
    timeoutMs: 300_000,
  });
  const found = findLatestReceipt(demoRepoDir);
  const out = r.out || `${r.stdout || ""}${r.stderr || ""}`;
  const verdictFromOut = /\bINCONCLUSIVE\b/.test(out) ? "INCONCLUSIVE" : (/\bPASS\b/.test(out) ? "PASS" : (/\bFAIL\b/.test(out) ? "FAIL" : null));
  return {
    ok: r.code === 0,
    exitCode: r.code,
    output: out,
    receiptPath: found.path,
    verdict: found.verdict || verdictFromOut,
  };
}
