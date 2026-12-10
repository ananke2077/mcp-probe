# Publishing without git

This machine has no `git`, `npm` or `pnpm` on `PATH` (bundled Node/pnpm exist inside DSH). The repository is complete on disk; publish it through the GitHub web UI.

## 1. Create the repository

Open <https://github.com/new> and use:

- **Repository name:** `mcp-probe`
- **Description:** `Behavior-level contract testing for MCP servers: 20 runtime probes, HTML/JSON reports, baseline regression`
- **Visibility:** Public
- **Initialize this repository:** leave all boxes unchecked (no README, no .gitignore, no license)

## 2. Upload the files

After creating the repository, open:

`https://github.com/<your-user>/mcp-probe/upload/main`

Drag the contents of `D:\dsh-workspace\mcp-probe` (not the folder itself) into the upload page. Do **not** upload:

- `servers/node_modules/`
- `servers/.venv/`
- `servers/.venv-legacy/`
- `.work/`
- `bench/.tmp/`
- `servers/servers.local.json` (host-specific, contains fake local credentials)

Upload `reports/real8/`, `reports/corpus/`, `bench/results/` and `docs/` so the report and triage are visible in the repo.

A zip with the upload set is at `D:\dsh-workspace\mcp-probe-release.zip`.

## 3. Verify CI

- Actions tab: `https://github.com/<your-user>/mcp-probe/actions`
- The `selftest` job runs `node --test` and `node bin/mcp-probe.mjs bench` on Ubuntu and Windows.
- The `dogfood` job runs the composite action against `fixtures/scan.config.json` and uploads an HTML report.
- Code scanning: **Settings → Code security → Code scanning** should show the SARIF upload from the dogfood job.

If SARIF upload fails on a fork, it is `continue-on-error` in the action.

## 4. Optional: publish to npm

The package is publishable (`bin`, `files`, zero dependencies, `mcp-probe` name is unused on npm as of 2026-12-10), but this project does not publish automatically.

1. Create an npm token: <https://www.npmjs.com/settings/<your-user>/tokens> (Automation token).
2. On a machine with npm: `npm login`, then `npm publish --access public`.
3. Users can then run `npx mcp-probe scan --config servers.json`.

## 5. Optional: real-server matrix

The `real-servers` workflow is manual (`workflow_dispatch`) because it installs third-party packages. It scans `servers/servers.example.json` (official servers) and uploads `reports/real`.

## Links

- New repository: <https://github.com/new>
- Upload page (after creation): `https://github.com/<your-user>/mcp-probe/upload/main`
- Actions: `https://github.com/<your-user>/mcp-probe/actions`
- Code scanning settings: `https://github.com/<your-user>/mcp-probe/settings/security_analysis`
- npm tokens: <https://www.npmjs.com/settings/<your-user>/tokens>
