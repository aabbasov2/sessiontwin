# sessiontwin

> **Not yet published to npm.** Until it is, use `curl -fsSL https://raw.githubusercontent.com/sessiontwin/sessiontwin/main/install.sh | sh` (add `-s -- --demo` for the demo). Do not run `npx sessiontwin` yet.

One-command local setup for the Session Twin self-hosted Company OS.

## Usage

```bash
npx sessiontwin
```

What it does:
1. Checks prerequisites (Node 22+, npm, git, Docker running, and Claude Code signed in — or `--demo` to run the bundled scripted demo without Claude).
2. Clones `sessiontwin/sessiontwin` into `~/.sessiontwin/app` (or uses the current checkout) and installs dependencies.
3. Starts the local Supabase stack in Docker and the local office at `http://localhost:8787`.
4. Creates your founder account (password saved in `.selfhost/founder-password`), pairs the local `morning` worker on loopback, registers the bundled demo repo, hires a demo employee, and queues a demo mission to produce a hash-chained, tamper-evident (not tamper-proof) receipt.

## Commands

```bash
npx sessiontwin                # start + auto-pair + first demo mission
npx sessiontwin --demo         # same, using the bundled scripted demo participant (no Claude sign-in required)
npx sessiontwin status         # check running stack and office
npx sessiontwin down           # stop stack and office (keeps data)
npx sessiontwin reset          # stop and wipe local data + database volume
```

License: AGPL-3.0-only.
