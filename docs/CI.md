# CI integration

## GitHub Action

`action.yml` at the repository root is a composite action. It runs `mcp-probe scan`, writes the Markdown summary to `$GITHUB_STEP_SUMMARY`, uploads the report directory, optionally uploads SARIF to code scanning, and optionally posts the summary as a PR comment.

```yaml
permissions:
  contents: read
  pull-requests: write
  security-events: write

steps:
  - uses: actions/checkout@v4
  - uses: ./
    with:
      config: .mcp-probe/servers.json
      baseline: .mcp-probe/baseline.json
      fail-on: high
      output-dir: mcp-probe-report
      comment: 'true'
```

| Input | Default | Notes |
|---|---|---|
| `config` | `.mcp-probe/servers.json` | Server config (required) |
| `baseline` | empty | Report/baseline to diff against; with a baseline only new findings fail |
| `fail-on` | `high` | `high`, `medium`, `low`, `none` |
| `output-dir` | `mcp-probe-report` | Artifact directory |
| `format` | `json,html,sarif` | |
| `node-version` | `24` | |
| `install-command` | empty | Optional shell command to install servers under test |
| `sarif` | `true` | Upload SARIF when the workflow has `security-events: write` |
| `comment` | `false` | PR comment on `pull_request` events |

## Baseline maintenance

1. First run on a branch: `scan --update-baseline --out reports/`.
2. Commit `reports/baseline.json` (or a smaller copy) to `.mcp-probe/baseline.json`.
3. CI runs `scan --baseline .mcp-probe/baseline.json --fail-on high`.
4. Fix findings, then refresh the baseline deliberately in a separate commit.

`--fail-on none` is useful for a report-only rollout.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Gate passed (init errors are reported but do not fail the gate) |
| 1 | Findings at/above the threshold (or new findings vs baseline) |
| 2 | Init/harness error only when `--strict-init` is set |
| 3 | Configuration error |

A server that cannot start is `status: error` with `initError`; it is not a finding and does not affect `--fail-on`. Add `--strict-init` to the scan step if CI should fail on unable-to-test servers.

## Local dry-run

This machine may not have git or a GitHub runner. Reproduce every command the action runs:

```bash
node scripts/run-tests.mjs tests/unit tests/integration
node scripts/run-tests.mjs tests/unit
node bin/mcp-probe.mjs bench
node bin/mcp-probe.mjs scan --config fixtures/scan.config.json --out reports/ci --format json,html,sarif --fail-on none
```

Validate the workflow YAML:

```bash
python -c "import yaml,sys; yaml.safe_load(open('.github/workflows/mcp-probe.yml')); print('yaml ok')"
```

The composite action itself cannot be executed without GitHub Actions, so its command line is kept identical to the local dry-run above.

## Notes

- SARIF upload requires `security-events: write`; keep `continue-on-error: true` on the upload step for forks.
- On Windows runners composite steps use `shell: bash` (Git Bash is available on `windows-latest`).
- The optional `real-servers` job is `workflow_dispatch` only because it installs third-party packages and can be flaky on network.
