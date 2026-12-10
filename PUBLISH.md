# Publishing without git on PATH

This machine has no `git`, `npm` or `pnpm` on `PATH`. A portable MinGit is available at `D:\dsh-workspace\_tools\MinGit\cmd\git.exe`, and the repository already has a complete commit history (scaffold → protocol → probes → tests → CI → docs → release) plus a `v0.1.0` tag. Inspect it with:

```powershell
& "D:\dsh-workspace\_tools\MinGit\cmd\git.exe" -C D:\dsh-workspace\mcp-probe log --oneline --decorate
```

A `git bundle` with the complete history is at `D:\dsh-workspace\mcp-probe.bundle`.

## 1. Create the repository

Open <https://github.com/new> and use:

- **Repository name:** `mcp-probe`
- **Description:** `Behavior-level contract testing for MCP servers: 20 runtime probes, HTML/JSON reports, baseline regression`
- **Visibility:** Public
- **Initialize this repository:** leave all boxes unchecked (no README, no .gitignore, no license)

## 2. Push the existing history (recommended)

1. Create a token with `repo` scope: <https://github.com/settings/tokens/new?scopes=repo&description=mcp-probe>
2. From `D:\dsh-workspace\mcp-probe` run:

```powershell
node scripts/push-to-github.mjs https://github.com/<your-user>/mcp-probe.git
```

The script uses `D:\dsh-workspace\_tools\MinGit\cmd\git.exe`, adds `origin`, pushes `main` and `v0.1.0`. When Git asks for a password, paste the token (not your GitHub password).

Alternative with the bundle:

```powershell
& "D:\dsh-workspace\_tools\MinGit\cmd\git.exe" clone D:\dsh-workspace\mcp-probe.bundle mcp-probe-push
cd mcp-probe-push
& "D:\dsh-workspace\_tools\MinGit\cmd\git.exe" remote add origin https://github.com/<your-user>/mcp-probe.git
& "D:\dsh-workspace\_tools\MinGit\cmd\git.exe" push -u origin main
& "D:\dsh-workspace\_tools\MinGit\cmd\git.exe" push origin v0.1.0
```

## 3. Fallback: web upload (no history)

If pushing is not possible, upload via `https://github.com/<your-user>/mcp-probe/upload/main`. This preserves files but **not** commit history, so prefer step 2.

Do **not** upload:

- `servers/node_modules/`
- `servers/.venv/`
- `servers/.venv-legacy/`
- `.work/`
- `bench/.tmp/`
- `servers/servers.local.json` (host-specific, contains fake local credentials)

Upload `reports/real8/`, `reports/corpus/`, `bench/results/` and `docs/` so the report and triage are visible. A zip with the upload set is at `D:\dsh-workspace\mcp-probe-release.zip`.

## 4. Verify CI

- Actions tab: `https://github.com/<your-user>/mcp-probe/actions`
- `selftest` runs `node scripts/run-tests.mjs tests/unit tests/integration` and `node bin/mcp-probe.mjs bench` on Ubuntu and Windows.
- `dogfood` runs the composite action against `fixtures/scan.config.json` and uploads an HTML report.
- Code scanning: **Settings → Code security → Code scanning** shows the SARIF upload from the dogfood job.

If SARIF upload fails on a fork, it is `continue-on-error` in the action.

## 5. Optional: publish to npm

The package is publishable (`bin`, `files`, zero dependencies, `mcp-probe` name is unused on npm as of 2026-12-10), but this project does not publish automatically.

1. Create an npm token: <https://www.npmjs.com/settings/<your-user>/tokens> (Automation token).
2. On a machine with npm: `npm login`, then `npm publish --access public`.
3. Users can then run `npx mcp-probe scan --config servers.json`.

## 6. Optional: real-server matrix

The `real-servers` workflow is manual (`workflow_dispatch`) because it installs third-party packages. It scans `servers/servers.example.json` (official servers) and uploads `reports/real`.

## Links

- New repository: <https://github.com/new>
- Create a push token: <https://github.com/settings/tokens/new?scopes=repo&description=mcp-probe>
- Upload page (fallback): `https://github.com/<your-user>/mcp-probe/upload/main`
- Actions: `https://github.com/<your-user>/mcp-probe/actions`
- Code scanning settings: `https://github.com/<your-user>/mcp-probe/settings/security_analysis`
- npm tokens: <https://www.npmjs.com/settings/<your-user>/tokens>
