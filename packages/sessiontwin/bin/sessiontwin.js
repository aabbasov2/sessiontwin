#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, statSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import {
  buildSelfhostArgs,
  checkPrereqs,
  claudeSignedIn,
  DEFAULT_BRANCH,
  DEFAULT_REPO_URL,
  parseArgs,
  resolveInstallDir,
} from "../lib/cli.js";

const say = (s = "") => process.stdout.write(`${s}\n`);

const HELP = `npx sessiontwin [command] [options]

One-command local setup for the Session Twin self-hosted Company OS.

Commands:
  up (default)     Start the local stack + office, pair the local worker, and run a first demo mission
  status           Show whether the local stack and office are running
  down             Stop the office and Docker stack (keeps your data)
  reset            Stop everything and delete local data + database volume

Options:
  --demo                   Use the bundled scripted demo participant (no Claude sign-in required)
  --no-demo-mission        Start the office and pair the worker, without queueing a demo mission
  --founder-email <addr>   Founder account email (default: founder@example.com)
  --dir <path>             Directory for the Session Twin checkout (default: ~/.sessiontwin/app)
  --preflight-only         Check prerequisites and exit without starting anything
  --api-port <n>           Local Supabase API port (default: 54321)
  --db-port <n>            Local Postgres port (default: 54322)
  --vendor-deps            Bundle edge-function imports locally (for restricted networks)
  --allow-lan              Allow Docker ports bound to 0.0.0.0 (see SELF-HOST.md)
  --repo-url <url>         Git URL to clone (default: ${DEFAULT_REPO_URL})
  --branch <name>          Git branch to clone (default: ${DEFAULT_BRANCH})
  -h, --help               Show this help
`;

function which(cmd) {
  for (const dir of String(process.env.PATH || "").split(delimiter)) {
    if (!dir) continue;
    const p = join(dir, cmd);
    try {
      const st = statSync(p);
      if (st.isFile() && (st.mode & 0o111)) return p;
    } catch { /* ignore */ }
  }
  return null;
}

function capture(cmd, args, timeoutMs = 20_000) {
  const r = spawnSync(cmd, args, { encoding: "utf8", timeout: timeoutMs });
  return { code: r.status, stdout: r.stdout || "", stderr: r.stderr || "", error: r.error };
}

function cleanChildEnv(env = process.env) {
  const out = {};
  for (const [k, v] of Object.entries(env)) {
    if (/^npm_/i.test(k)) continue;
    out[k] = v;
  }
  return out;
}

function runInherited(cmd, args, cwd) {
  const r = spawnSync(cmd, args, { cwd, stdio: "inherit", env: cleanChildEnv() });
  if (r.error) throw r.error;
  return r.status ?? 1;
}

function probeMachine() {
  const probe = {
    nodeVersion: process.version,
    npm: { found: Boolean(which("npm")) },
    git: { found: Boolean(which("git")) },
    docker: { found: Boolean(which("docker")), daemon: false, detail: "" },
    claude: { found: false, signedIn: null },
    python3: { found: Boolean(which("python3")) },
  };
  if (probe.docker.found) {
    const r = capture("docker", ["info", "--format", "{{.ServerVersion}}"], 20_000);
    probe.docker.daemon = r.code === 0 && r.stdout.trim() !== "";
    probe.docker.detail = probe.docker.daemon ? `server ${r.stdout.trim()}` : `exited ${r.code ?? "error"}`;
  }
  const claude = which("claude");
  if (claude) {
    const v = capture(claude, ["--version"], 20_000);
    probe.claude.found = v.code === 0;
    if (probe.claude.found) {
      probe.claude.signedIn = claudeSignedIn(capture(claude, ["auth", "status", "--json"], 20_000).stdout);
    }
  }
  return probe;
}

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (e) {
    process.stderr.write(`✗ sessiontwin: ${e.message}\n`);
    return 2;
  }
  if (opts.cmd === "help") {
    say(HELP);
    return 0;
  }

  if (opts.cmd === "up") {
    say("sessiontwin: checking prerequisites");
    const refusals = checkPrereqs(probeMachine(), { demo: opts.demo });
    if (refusals.length) {
      for (const r of refusals) {
        say(`  ✗ ${r.what}: ${r.why}`);
        say(`    → ${r.fix}`);
      }
      return 3;
    }
    say("  ✓ prerequisites ok");
    if (opts.preflightOnly) {
      say("sessiontwin: preflight ok (--preflight-only)");
      return 0;
    }
  }

  const installDir = resolveInstallDir({ explicitDir: opts.dir });
  const selfhostScript = join(installDir, "bin", "selfhost.mjs");

  if (!existsSync(selfhostScript)) {
    if (opts.cmd !== "up") {
      process.stderr.write(`✗ sessiontwin: no checkout found at ${installDir} — run \`npx sessiontwin\` first\n`);
      return 1;
    }
    say(`sessiontwin: cloning ${opts.repoUrl} (branch ${opts.branch}) into ${installDir}`);
    mkdirSync(dirname(installDir), { recursive: true });
    const cloneCode = runInherited(
      "git",
      ["clone", "--depth", "1", "--branch", opts.branch, opts.repoUrl, installDir],
      process.cwd(),
    );
    if (cloneCode !== 0) return cloneCode;
  }

  if (opts.cmd === "up") {
    if (!existsSync(join(installDir, "node_modules", "vite"))) {
      say("sessiontwin: installing office dependencies (npm ci)");
      const code = runInherited("npm", ["ci", "--no-audit", "--no-fund"], installDir);
      if (code !== 0) return code;
    }
    const morningDir = join(installDir, "packages", "morning");
    if (!existsSync(join(morningDir, "node_modules"))) {
      say("sessiontwin: installing worker dependencies (npm ci --prefix packages/morning)");
      const code = runInherited("npm", ["ci", "--no-audit", "--no-fund", "--prefix", morningDir], installDir);
      if (code !== 0) return code;
    }
  }

  return runInherited(process.execPath, [selfhostScript, ...buildSelfhostArgs(opts)], installDir);
}

process.exitCode = main();
