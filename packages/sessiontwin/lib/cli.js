/**
 * Pure CLI argument parsing, prerequisite checking, and install planning for
 * `npx sessiontwin`.
 */
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

export const DEFAULT_REPO_URL = "https://github.com/sessiontwin/sessiontwin.git";
export const DEFAULT_BRANCH = "main";
export const MIN_NODE_MAJOR = 22;

export function nodeMajor(version) {
  const m = /^v?(\d+)\./.exec(String(version || "").trim());
  return m ? Number(m[1]) : NaN;
}

export function claudeSignedIn(stdout) {
  try {
    const v = JSON.parse(String(stdout ?? "").trim())?.loggedIn;
    return typeof v === "boolean" ? v : null;
  } catch {
    return null;
  }
}

export function parseArgs(argv) {
  const opts = {
    cmd: "up",
    dir: null,
    repoUrl: DEFAULT_REPO_URL,
    branch: DEFAULT_BRANCH,
    founderEmail: "founder@example.com",
    demo: false,
    noDemoMission: false,
    preflightOnly: false,
    vendorDeps: false,
    allowLan: false,
    apiPort: null,
    dbPort: null,
  };
  const rest = [...argv];
  if (rest[0] && !rest[0].startsWith("-")) opts.cmd = rest.shift();
  while (rest.length) {
    const a = rest.shift();
    if (a === "--dir") opts.dir = String(rest.shift() || "");
    else if (a.startsWith("--dir=")) opts.dir = a.slice("--dir=".length);
    else if (a === "--repo-url") opts.repoUrl = String(rest.shift() || "");
    else if (a.startsWith("--repo-url=")) opts.repoUrl = a.slice("--repo-url=".length);
    else if (a === "--branch") opts.branch = String(rest.shift() || "");
    else if (a.startsWith("--branch=")) opts.branch = a.slice("--branch=".length);
    else if (a === "--founder-email") opts.founderEmail = String(rest.shift() || "");
    else if (a.startsWith("--founder-email=")) opts.founderEmail = a.slice("--founder-email=".length);
    else if (a === "--api-port") opts.apiPort = String(rest.shift() || "");
    else if (a.startsWith("--api-port=")) opts.apiPort = a.slice("--api-port=".length);
    else if (a === "--db-port") opts.dbPort = String(rest.shift() || "");
    else if (a.startsWith("--db-port=")) opts.dbPort = a.slice("--db-port=".length);
    else if (a === "--demo") opts.demo = true;
    else if (a === "--no-demo-mission") opts.noDemoMission = true;
    else if (a === "--preflight-only") opts.preflightOnly = true;
    else if (a === "--vendor-deps") opts.vendorDeps = true;
    else if (a === "--allow-lan") opts.allowLan = true;
    else if (a === "-h" || a === "--help") opts.cmd = "help";
    else throw new Error(`unknown argument ${JSON.stringify(a)} — run \`npx sessiontwin --help\``);
  }
  if (!["up", "status", "down", "reset", "help"].includes(opts.cmd)) {
    throw new Error(`unknown command ${JSON.stringify(opts.cmd)} — expected up, status, down, reset, or help`);
  }
  return opts;
}

/**
 * Check prerequisites before cloning or starting anything.
 * Returns an array of { what, why, fix } where each fix is one clear line.
 */
export function checkPrereqs(probe, { demo = false } = {}) {
  const out = [];
  const major = nodeMajor(probe?.nodeVersion);
  if (!Number.isFinite(major) || major < MIN_NODE_MAJOR) {
    out.push({
      what: "node",
      why: `Node ${MIN_NODE_MAJOR}+ is required (found ${probe?.nodeVersion || "unknown"}).`,
      fix: `Install Node ${MIN_NODE_MAJOR}+ from https://nodejs.org and retry.`,
    });
  }
  if (!probe?.npm?.found) {
    out.push({
      what: "npm",
      why: "npm is not on PATH.",
      fix: "Install Node 22+ (npm ships with Node) and retry.",
    });
  }
  if (!probe?.git?.found) {
    out.push({
      what: "git",
      why: "git is not on PATH.",
      fix: "Install git (https://git-scm.com/downloads) and retry.",
    });
  }
  if (!probe?.docker?.found) {
    out.push({
      what: "docker",
      why: "Docker is not installed (no `docker` on PATH).",
      fix: "Install Docker Desktop (macOS) or Docker Engine (Linux), start it, and retry.",
    });
  } else if (probe.docker.daemon !== true) {
    out.push({
      what: "docker",
      why: `Docker is installed, but its daemon is not running (${probe.docker.detail || "docker info failed"}).`,
      fix: "Start Docker Desktop (macOS) or run `sudo systemctl start docker` (Linux) and retry.",
    });
  }
  if (!demo) {
    if (!probe?.claude?.found) {
      out.push({
        what: "claude",
        why: "Claude Code is not on PATH.",
        fix: "Install Claude Code (`npm install -g @anthropic-ai/claude-code`) and sign in with `claude auth login` (or pass `--demo` to run the bundled scripted demo without Claude).",
      });
    } else if (probe.claude.signedIn === false) {
      out.push({
        what: "claude",
        why: "Claude Code is installed but not signed in (`claude auth status` reports loggedIn: false).",
        fix: "Run `claude auth login` (or pass `--demo` to run the bundled scripted demo without Claude).",
      });
    }
  } else if (probe?.python3 && probe.python3.found === false) {
    out.push({
      what: "python3",
      why: "python3 is not on PATH (needed by the bundled unittest demo repository).",
      fix: "Install Python 3, or pass `--no-demo-mission` to skip the bundled demo mission.",
    });
  }
  return out;
}

/**
 * Determine where the Session Twin repository checkout should live.
 */
export function resolveInstallDir({
  cwd = process.cwd(),
  explicitDir = null,
  env = process.env,
  home = homedir(),
  exists = existsSync,
} = {}) {
  if (explicitDir) return resolve(cwd, explicitDir);
  if (env.SESSIONTWIN_DIR) return resolve(cwd, env.SESSIONTWIN_DIR);
  if (exists(join(cwd, "bin", "selfhost.mjs")) && exists(join(cwd, "packages", "morning", "bin", "morning.js"))) {
    return cwd;
  }
  return join(home, ".sessiontwin", "app");
}

/**
 * Build the argument list forwarded to `node bin/selfhost.mjs`.
 */
export function buildSelfhostArgs(opts) {
  if (opts.cmd === "status" || opts.cmd === "down" || opts.cmd === "reset") {
    return [opts.cmd];
  }
  const args = ["quickstart"];
  if (opts.founderEmail) args.push("--founder-email", opts.founderEmail);
  if (opts.demo) args.push("--demo");
  if (opts.noDemoMission) args.push("--no-demo-mission");
  if (opts.preflightOnly) args.push("--preflight-only");
  if (opts.vendorDeps) args.push("--vendor-deps");
  if (opts.allowLan) args.push("--allow-lan");
  if (opts.apiPort) args.push("--api-port", String(opts.apiPort));
  if (opts.dbPort) args.push("--db-port", String(opts.dbPort));
  return args;
}
