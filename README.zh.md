# mcp-probe（中文说明）

**MCP Server 行为级契约测试。** 真的启动 server、真的握手、真的调用工具，然后把"声明"和"实际行为"对不上的地方找出来：readOnly 却写盘、错误返回裸字符串、幂等工具重复产生副作用、单次返回 200KB 直接把上下文撑爆。

静态 linter 只读代码/声明，发现不了这些；mcp-probe 用 20 条运行时探针覆盖契约、错误语义、输出体积、安全、稳定性，输出可离线分享的单文件 HTML + 稳定 JSON + SARIF，支持 `--baseline` 回归和 GitHub Action。零运行时依赖，只需要 Node.js。

## 快速开始

```bash
# 从 npm（推荐）：https://www.npmjs.com/package/@ananke2077/mcp-probe
npx @ananke2077/mcp-probe init
npx @ananke2077/mcp-probe scan --config mcp-probe.config.json --out reports/

# 或本地克隆
node bin/mcp-probe.mjs init
node bin/mcp-probe.mjs doctor --config mcp-probe.config.json
node bin/mcp-probe.mjs scan --config mcp-probe.config.json --out reports/
```

产物：`report.html`（单文件、无外链）、`report.json`、`report.sarif`、`summary.md`。

## 20 条探针

| 类别 | 探针 |
|---|---|
| 契约 | C1 生命周期/版本；C2 tools/list 与分页；C3 注解声明 vs 行为；C4 危险工具标注；C5 outputSchema/structuredContent；C6 resources/prompts |
| 错误 | E1 参数校验；E2 工具错误结构；E3 协议错误与恢复；E4 通知语义 |
| 成本 | O1 单次输出体积/token；O2 发现阶段成本；O3 延迟/超时 |
| 安全 | S1 路径越界；S2 敏感信息泄露；S3 声明 closed-world 却外联 |
| 稳定 | T1 重复调用；T2 并发；T3 取消；T4 优雅关闭 |

完整方法、阈值、误报控制见 [PROBES.md](PROBES.md)。

## 回归与 CI

```bash
# 建立基线
node bin/mcp-probe.mjs scan --config servers.json --update-baseline --out reports/
# 后续只对新增问题失败
node bin/mcp-probe.mjs scan --config servers.json --baseline reports/baseline.json --fail-on high
# 人类可读 diff
node bin/mcp-probe.mjs diff old/report.json new/report.json --markdown
```

GitHub Action 见根目录 `action.yml` 与 [CI.md](CI.md)。

## 语料与真实 server 验证

- `fixtures/`：14 个可执行 MCP server（3 个 clean 对照 + 11 个注入缺陷），`node bin/mcp-probe.mjs bench` 测量 recall / 误报率 / clean 误报 / 单 server 时长；当前 38 TP / 0 FP / recall 1.0。
- `servers/`：13 个已发布 MCP server 的真实矩阵（官方、archived、Python）。人工 triage 见 [FINDINGS.md](FINDINGS.md)，报告见 [reports/real8/report.html](../reports/real8/report.html)：**33 个 medium+ = 21 个行为级 + 12 个注解风险**（8 high / 25 medium），误报 0，单 server 最长 21s。
- 启动失败（缺二进制/沙箱拒绝）记为 `status: error` + `initError`，**不进 findings、不影响 `--fail-on`**；默认 exit 0，`--strict-init` 才 exit 2。

## 安全边界

每个 server 独立 `.work/<id>/` 沙箱；根目录外 canary 文件 + 本地 canary HTTP listener 提供直接证据；默认不调用破坏性工具，写探针需 `--allow-write`；报告落盘前对 secret 形状的环境变量、凭据、home 路径做脱敏。默认剥离代理环境变量。

## 开发

```bash
node scripts/run-tests.mjs tests/unit tests/integration
node scripts/run-tests.mjs tests/unit
node bin/mcp-probe.mjs bench
node bin/mcp-probe.mjs list-probes
```

零运行时依赖；测试用 Node 内置 test runner。MIT License。
