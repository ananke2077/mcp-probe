import { jsonForScript } from '../util/escape.mjs';

const CSS = `
:root{
  --bg:#f6f7f9; --panel:#ffffff; --panel-2:#f0f2f5; --text:#17202a; --muted:#5b6776;
  --border:#dfe3e8; --accent:#1f5eff; --accent-soft:#e8efff; --shadow:0 1px 2px rgba(16,24,40,.06),0 8px 24px rgba(16,24,40,.06);
  --high:#c62828; --high-bg:#fdecec; --medium:#a15c00; --medium-bg:#fff3df; --low:#1d5fa8; --low-bg:#e9f2fc; --info:#5b6776; --info-bg:#eef0f3;
  --ok:#137a4b; --ok-bg:#e8f7ef;
}
@media (prefers-color-scheme:dark){
  :root{
    --bg:#0f141a; --panel:#151c24; --panel-2:#1b2430; --text:#e8edf3; --muted:#9aa7b6;
    --border:#293442; --accent:#6f96ff; --accent-soft:#1d2b47; --shadow:0 1px 2px rgba(0,0,0,.4),0 10px 30px rgba(0,0,0,.35);
    --high:#ff8a80; --high-bg:#3a1f20; --medium:#ffc266; --medium-bg:#3a2c17; --low:#8ab8ff; --low-bg:#18283d; --info:#a7b3c2; --info-bg:#222c38;
    --ok:#6fe0a8; --ok-bg:#153326;
  }
}
*{box-sizing:border-box}
html,body{margin:0;padding:0}
body{background:var(--bg);color:var(--text);font:14px/1.55 ui-sans-serif,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,"Noto Sans SC",sans-serif}
a{color:var(--accent)}
code,pre{font-family:ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace}
.wrap{max-width:1240px;margin:0 auto;padding:28px 22px 80px}
header.top{display:flex;flex-wrap:wrap;gap:18px;justify-content:space-between;align-items:flex-end;margin-bottom:22px}
h1{margin:0;font-size:30px;letter-spacing:-.02em}
h1 .ver{font-size:13px;color:var(--muted);font-weight:500;margin-left:8px}
.sub{color:var(--muted);margin-top:4px}
.meta{display:flex;flex-wrap:wrap;gap:8px 18px;color:var(--muted);font-size:12.5px}
.tabs{display:flex;flex-wrap:wrap;gap:6px;border-bottom:1px solid var(--border);margin:8px 0 22px;padding-bottom:8px}
.tab{appearance:none;border:1px solid transparent;background:transparent;color:var(--muted);padding:8px 14px;border-radius:8px;cursor:pointer;font:inherit;font-weight:600}
.tab:hover{background:var(--panel-2);color:var(--text)}
.tab.active{background:var(--accent-soft);color:var(--accent);border-color:var(--accent-soft)}
.panel{display:none}
.panel.active{display:block}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:22px}
.card{background:var(--panel);border:1px solid var(--border);border-radius:12px;padding:14px 16px;box-shadow:var(--shadow)}
.card .k{color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.06em}
.card .v{font-size:26px;font-weight:700;margin-top:2px}
.card .s{color:var(--muted);font-size:12px;margin-top:2px}
.grid2{display:grid;grid-template-columns:1.35fr 1fr;gap:18px}
@media (max-width:900px){.grid2{grid-template-columns:1fr}}
.panelbox{background:var(--panel);border:1px solid var(--border);border-radius:14px;box-shadow:var(--shadow);padding:18px;margin-bottom:18px}
.panelbox h2{margin:0 0 12px;font-size:17px;letter-spacing:-.01em}
.panelbox h3{margin:18px 0 8px;font-size:14px}
table{width:100%;border-collapse:collapse}
th,td{text-align:left;vertical-align:top;padding:8px 10px;border-bottom:1px solid var(--border)}
th{color:var(--muted);font-size:11.5px;text-transform:uppercase;letter-spacing:.06em;font-weight:600}
tr:last-child td{border-bottom:none}
.badge{display:inline-block;padding:2px 8px;border-radius:999px;font-size:11.5px;font-weight:650;border:1px solid transparent;white-space:nowrap}
.badge.high{color:var(--high);background:var(--high-bg)}
.badge.medium{color:var(--medium);background:var(--medium-bg)}
.badge.low{color:var(--low);background:var(--low-bg)}
.badge.info{color:var(--info);background:var(--info-bg)}
.badge.ok{color:var(--ok);background:var(--ok-bg)}
.badge.muted{color:var(--muted);background:var(--panel-2)}
.grade{font-weight:800;font-size:16px}
.grade.A{color:var(--ok)} .grade.B{color:var(--low)} .grade.C{color:var(--medium)} .grade.D,.grade.F{color:var(--high)}
.mono{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px}
.muted{color:var(--muted)}
.bar{height:8px;border-radius:999px;background:var(--panel-2);overflow:hidden}
.bar>i{display:block;height:100%;border-radius:999px;background:var(--accent)}
.finding-row{cursor:pointer}
.finding-row:hover td{background:var(--panel-2)}
.finding-row td:first-child{white-space:nowrap}
.evidence-row{display:none}
.evidence-row.open{display:table-row}
.evidence-row td{background:var(--panel-2)}
pre.evidence{white-space:pre-wrap;word-break:break-word;max-height:360px;overflow:auto;background:var(--panel);border:1px solid var(--border);border-radius:8px;padding:10px;margin:8px 0;font-size:12px}
.controls{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px}
.controls input,.controls select{font:inherit;color:var(--text);background:var(--panel);border:1px solid var(--border);border-radius:8px;padding:7px 10px;min-width:130px}
.controls input{flex:1 1 220px}
.probe-matrix{display:grid;grid-template-columns:repeat(10,minmax(54px,1fr));gap:6px;margin-top:8px}
@media (max-width:760px){.probe-matrix{grid-template-columns:repeat(5,1fr)}}
.probe-cell{border:1px solid var(--border);border-radius:8px;padding:7px 5px;text-align:center;font-size:11px;background:var(--panel-2)}
.probe-cell b{display:block;font-size:12px}
.probe-cell.ok{border-color:var(--ok);background:var(--ok-bg);color:var(--ok)}
.probe-cell.failed{border-color:var(--high);background:var(--high-bg);color:var(--high)}
.probe-cell.skipped{color:var(--muted)}
.probe-cell.error{border-color:var(--medium);background:var(--medium-bg);color:var(--medium)}
.server-card{border:1px solid var(--border);border-radius:14px;background:var(--panel);box-shadow:var(--shadow);padding:18px;margin-bottom:18px}
.server-head{display:flex;flex-wrap:wrap;gap:10px 18px;justify-content:space-between;align-items:center;margin-bottom:8px}
.server-head h2{margin:0;font-size:18px}
.kv{display:flex;flex-wrap:wrap;gap:6px 16px;color:var(--muted);font-size:12.5px;margin:4px 0 10px}
.tag{font-size:11px;border:1px solid var(--border);padding:1px 7px;border-radius:999px;color:var(--muted)}
.tool-table td{font-size:12.5px}
.heat{display:flex;gap:2px;height:22px;align-items:stretch}
.heat>i{display:block;width:6px;background:var(--accent);opacity:.25;border-radius:2px}
.heat>i.on{opacity:.9}
.notice{border-left:3px solid var(--accent);background:var(--accent-soft);padding:10px 14px;border-radius:8px;color:var(--text);margin:10px 0}
.method p{max-width:90ch;color:var(--text)}
footer{margin-top:40px;color:var(--muted);font-size:12px}
.empty{padding:24px;text-align:center;color:var(--muted)}
@media print{
  body{background:#fff;color:#000}
  .tabs,.controls{display:none}
  .panel{display:block !important}
  .panelbox,.server-card,.card{box-shadow:none;border-color:#ccc}
  .evidence-row{display:table-row !important}
}
`;

function clientMain() {
  const data = JSON.parse(document.getElementById('mcp-probe-data').textContent);
  const $ = (selector, root) => (root || document).querySelector(selector);
  const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));
  const esc = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const sevRank = { high: 3, medium: 2, low: 1, info: 0 };
  const state = { tab: 'overview', severity: '', server: '', probe: '', query: '' };

  const tabs = $$('.tab');
  tabs.forEach((button) => button.addEventListener('click', () => showTab(button.dataset.tab)));
  function showTab(id) {
    state.tab = id;
    tabs.forEach((button) => button.classList.toggle('active', button.dataset.tab === id));
    $$('.panel').forEach((panel) => panel.classList.toggle('active', panel.id === 'panel-' + id));
  }

  function counts(findings) {
    const out = { high: 0, medium: 0, low: 0, info: 0 };
    for (const finding of findings) out[finding.severity] += 1;
    return out;
  }

  function renderOverview() {
    const s = data.summary;
    const total = s.findings.total;
    const serverRows = data.servers.map((server) => {
      const c = counts(server.findings || []);
      return '<tr><td><a href="#" data-server-jump="' + esc(server.id) + '">' + esc(server.id) + '</a><div class="muted mono">' + esc(server.protocolVersion || 'n/a') + '</div></td>' +
        '<td><span class="grade ' + esc(server.grade || '') + '">' + esc(server.grade || '—') + '</span></td>' +
        '<td>' + esc(server.status) + '</td>' +
        '<td>' + (c.high ? '<span class="badge high">' + c.high + '</span>' : '<span class="muted">0</span>') + '</td>' +
        '<td>' + (c.medium ? '<span class="badge medium">' + c.medium + '</span>' : '<span class="muted">0</span>') + '</td>' +
        '<td>' + (c.low ? '<span class="badge low">' + c.low + '</span>' : '<span class="muted">0</span>') + '</td>' +
        '<td class="mono">' + Math.round((server.durationMs || 0) / 100) / 10 + 's</td></tr>';
    }).join('');
    const cats = Object.entries(s.byCategory || {}).sort((a, b) => b[1] - a[1]);
    const maxCat = Math.max(1, ...cats.map((entry) => entry[1]));
    const catRows = cats.map(([name, value]) => {
      const label = (data.categories && data.categories[name] && data.categories[name].label) || name;
      return '<div style="margin:8px 0"><div class="muted" style="font-size:12px;margin-bottom:3px">' + esc(label) + ' <b>' + value + '</b></div><div class="bar"><i style="width:' + Math.round((value / maxCat) * 100) + '%"></i></div></div>';
    }).join('');
    const top = data.findings.filter((finding) => finding.severity === 'high' || finding.severity === 'medium').slice(0, 10);
    const topRows = top.map((finding) => '<tr><td><span class="badge ' + finding.severity + '">' + finding.severity + '</span></td><td>' + esc(finding.server) + '</td><td class="mono">' + esc(finding.probe) + '.' + esc(finding.code) + '</td><td>' + esc(finding.tool || '-') + '</td><td>' + esc(finding.title) + '</td></tr>').join('');
    $('#panel-overview').innerHTML =
      '<div class="cards">' +
      card('Servers', s.servers.total, s.servers.ok + ' ok · ' + s.servers.degraded + ' degraded · ' + s.servers.error + ' error') +
      card('High', s.findings.high, s.findings.high ? 'blocking findings' : 'none') +
      card('Medium', s.findings.medium, s.findings.medium ? 'contract/behavior issues' : 'none') +
      card('Findings', total, 'evidence-backed, deduplicated') +
      card('Medium+ split', s.findings.behavioralMediumPlus + ' + ' + s.findings.annotationRiskMediumPlus, 'behavioral + annotation risks') +
      card('Duration', Math.round((data.meta.durationMs || 0) / 1000) + 's', 'whole scan') +
      '</div>' +
      '<div class="grid2"><div class="panelbox"><h2>Servers</h2><table><thead><tr><th>Server</th><th>Grade</th><th>Status</th><th>High</th><th>Medium</th><th>Low</th><th>Time</th></tr></thead><tbody>' + (serverRows || '<tr><td colspan="7" class="empty">No servers</td></tr>') + '</tbody></table></div>' +
      '<div class="panelbox"><h2>Findings by category</h2>' + (catRows || '<div class="empty">No findings</div>') + '</div></div>' +
      '<div class="panelbox"><h2>Top findings</h2><table><thead><tr><th>Severity</th><th>Server</th><th>Probe</th><th>Tool</th><th>Finding</th></tr></thead><tbody>' + (topRows || '<tr><td colspan="5" class="empty">No medium or high findings. Nice.</td></tr>') + '</tbody></table></div>';

    $$('[data-server-jump]').forEach((link) => link.addEventListener('click', (event) => {
      event.preventDefault();
      showTab('servers');
      const target = document.getElementById('server-' + link.dataset.serverJump);
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }));
  }

  function card(key, value, sub) {
    return '<div class="card"><div class="k">' + esc(key) + '</div><div class="v">' + esc(value) + '</div><div class="s">' + esc(sub) + '</div></div>';
  }

  function renderFindingsControls() {
    const serverOptions = data.servers.map((server) => '<option value="' + esc(server.id) + '">' + esc(server.id) + '</option>').join('');
    const probeOptions = data.probes.map((probe) => '<option value="' + esc(probe.id) + '">' + esc(probe.id) + ' · ' + esc(probe.title) + '</option>').join('');
    $('#finding-controls').innerHTML =
      '<input id="find-q" placeholder="Search findings, tools, evidence…" aria-label="Search findings">' +
      '<select id="find-severity" aria-label="Filter severity"><option value="">All severities</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option><option value="info">Info</option></select>' +
      '<select id="find-server" aria-label="Filter server"><option value="">All servers</option>' + serverOptions + '</select>' +
      '<select id="find-probe" aria-label="Filter probe"><option value="">All probes</option>' + probeOptions + '</select>';
    $('#find-q').addEventListener('input', (event) => { state.query = event.target.value.toLowerCase(); renderFindingsTable(); });
    $('#find-severity').addEventListener('change', (event) => { state.severity = event.target.value; renderFindingsTable(); });
    $('#find-server').addEventListener('change', (event) => { state.server = event.target.value; renderFindingsTable(); });
    $('#find-probe').addEventListener('change', (event) => { state.probe = event.target.value; renderFindingsTable(); });
  }

  function renderFindingsTable() {
    const filtered = data.findings.filter((finding) => {
      if (state.severity && finding.severity !== state.severity) return false;
      if (state.server && finding.server !== state.server) return false;
      if (state.probe && finding.probe !== state.probe) return false;
      if (state.query) {
        const haystack = [finding.title, finding.detail, finding.tool, finding.code, finding.server, finding.probe, JSON.stringify(finding.evidence || {})].join(' ').toLowerCase();
        if (!haystack.includes(state.query)) return false;
      }
      return true;
    }).sort((a, b) => sevRank[b.severity] - sevRank[a.severity] || (a.server + a.probe).localeCompare(b.server + b.probe));

    const rows = filtered.map((finding, index) => {
      const evidence = JSON.stringify({ evidence: finding.evidence, fingerprint: finding.fingerprint, spec: finding.spec, confidence: finding.confidence }, null, 2);
      return '<tr class="finding-row" data-index="' + index + '">' +
        '<td><span class="badge ' + finding.severity + '">' + finding.severity + '</span></td>' +
        '<td>' + esc(finding.server) + '<div class="muted mono">' + esc(finding.probe) + '.' + esc(finding.code) + '</div></td>' +
        '<td>' + esc(finding.tool || '-') + '</td>' +
        '<td><b>' + esc(finding.title) + '</b><div class="muted">' + esc(finding.detail) + '</div></td>' +
        '<td class="mono">' + esc(finding.confidence) + '</td></tr>' +
        '<tr class="evidence-row" data-evidence="' + index + '"><td colspan="5"><pre class="evidence">' + esc(evidence) + '</pre>' +
        (finding.remediation ? '<div><b>Remediation:</b> ' + esc(finding.remediation) + '</div>' : '') +
        '<div class="muted">Spec: ' + esc(finding.spec) + '</div></td></tr>';
    }).join('');

    $('#finding-count').textContent = filtered.length + ' of ' + data.findings.length + ' findings';
    $('#finding-table').innerHTML = '<table><thead><tr><th>Severity</th><th>Server / probe</th><th>Tool</th><th>Finding</th><th>Confidence</th></tr></thead><tbody>' + (rows || '<tr><td colspan="5" class="empty">No findings match these filters.</td></tr>') + '</tbody></table>';
    $$('.finding-row').forEach((row) => row.addEventListener('click', () => {
      const target = $('.evidence-row[data-evidence="' + row.dataset.index + '"]');
      if (target) target.classList.toggle('open');
    }));
  }

  function renderServers() {
    const html = data.servers.map((server) => {
      const c = counts(server.findings || []);
      const probeMap = {};
      for (const probe of server.probes || []) probeMap[probe.id] = probe;
      const cells = data.probes.map((probe) => {
        const entry = probeMap[probe.id];
        const status = entry ? entry.status : 'skipped';
        const title = entry ? (entry.reason || status) + (entry.findings ? ' · ' + entry.findings + ' finding(s)' : '') : 'not selected';
        return '<div class="probe-cell ' + esc(status) + '" title="' + esc(probe.id + ' ' + probe.title + ' — ' + title) + '"><b>' + esc(probe.id) + '</b>' + esc(status) + '</div>';
      }).join('');
      const tools = (server.metrics && server.metrics.tools) || [];
      const toolRows = tools.map((tool) => {
        const annotations = tool.annotations || {};
        const badges = [
          annotations.readOnlyHint === true ? '<span class="badge ok">read-only</span>' : '',
          annotations.destructiveHint === true ? '<span class="badge high">destructive</span>' : '',
          annotations.idempotentHint === true ? '<span class="badge muted">idempotent</span>' : '',
          annotations.openWorldHint === true ? '<span class="badge low">open-world</span>' : '',
        ].filter(Boolean).join(' ') || '<span class="muted">none</span>';
        const metrics = tool.metrics || {};
        return '<tr><td class="mono">' + esc(tool.name) + '</td><td>' + badges + '</td>' +
          '<td class="mono">' + tool.descriptionBytes + '</td><td class="mono">' + tool.schemaBytes + '</td>' +
          '<td class="mono">' + (metrics.maxBytes || 0) + '</td>' +
          '<td class="mono">' + (metrics.latency && metrics.latency.p95 != null ? Math.round(metrics.latency.p95) + 'ms' : '-') + '</td>' +
          '<td class="mono">' + (metrics.calls || 0) + '</td></tr>';
      }).join('');
      const metrics = server.metrics || {};
      return '<section class="server-card" id="server-' + esc(server.id) + '">' +
        '<div class="server-head"><div><h2>' + esc(server.id) + ' <span class="grade ' + esc(server.grade || '') + '">' + esc(server.grade || '—') + '</span></h2>' +
        '<div class="kv"><span>status <b>' + esc(server.status) + '</b></span><span>protocol <b>' + esc(server.protocolVersion || 'n/a') + '</b></span>' +
        '<span>' + esc((server.serverInfo && server.serverInfo.name) || '') + ' ' + esc((server.serverInfo && server.serverInfo.version) || '') + '</span>' +
        '<span>' + Math.round((server.durationMs || 0) / 100) / 10 + 's</span>' +
        '<span>' + (server.tags || []).map((tag) => '<span class="tag">' + esc(tag) + '</span>').join(' ') + '</span>' +
        (server.portability && server.portability !== 'portable' ? '<span class="tag">portability: ' + esc(server.portability) + '</span>' : '') + '</div></div>' +
        '<div><span class="badge high">' + c.high + ' high</span> <span class="badge medium">' + c.medium + ' medium</span> <span class="badge low">' + c.low + ' low</span></div></div>' +
        '<div class="probe-matrix">' + cells + '</div>' +
        '<div class="kv" style="margin-top:12px"><span>calls <b>' + (metrics.calls || 0) + '</b></span><span>bytes <b>' + (metrics.bytes || 0) + '</b></span>' +
        '<span>tokens <b>~' + (metrics.tokens || 0) + '</b></span><span>init <b>' + (metrics.initMs != null ? Math.round(metrics.initMs) + 'ms' : 'n/a') + '</b></span>' +
        '<span>timeouts <b>' + (metrics.timeouts || 0) + '</b></span><span>coverage <b>' + (server.coverage ? server.coverage.executed + '/' + server.coverage.total : 'n/a') + '</b></span></div>' +
        '<details style="margin-top:10px"><summary class="muted">Tools (' + tools.length + ')</summary>' +
        '<table class="tool-table"><thead><tr><th>Tool</th><th>Annotations</th><th>Desc B</th><th>Schema B</th><th>Max output B</th><th>p95</th><th>Calls</th></tr></thead><tbody>' +
        (toolRows || '<tr><td colspan="7" class="empty">No tools</td></tr>') + '</tbody></table></details>' +
        (server.stderr ? '<details style="margin-top:8px"><summary class="muted">Server stderr</summary><pre class="evidence">' + esc(server.stderr) + '</pre></details>' : '') +
        '</section>';
    }).join('');
    $('#panel-servers').innerHTML = html || '<div class="empty">No servers</div>';
  }

  function renderProbes() {
    const rows = data.probes.map((probe) => {
      const category = (data.categories && data.categories[probe.category] && data.categories[probe.category].label) || probe.category;
      return '<tr><td class="mono"><b>' + esc(probe.id) + '</b></td><td>' + esc(category) + '</td><td><b>' + esc(probe.title) + '</b><div class="muted">' + esc(probe.summary) + '</div></td><td class="muted mono">' + esc(probe.spec) + '</td></tr>';
    }).join('');
    $('#panel-probes').innerHTML = '<div class="panelbox"><h2>Probe catalog</h2><p class="muted">All probes are executed against the live server. A skipped probe is not a pass; coverage is shown per server.</p><table><thead><tr><th>ID</th><th>Category</th><th>Probe</th><th>Spec</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  function renderBaseline() {
    const diff = data.baselineDiff;
    const panel = $('#panel-baseline');
    if (!diff) {
      panel.innerHTML = '<div class="panelbox"><h2>Baseline</h2><p class="muted">No baseline was supplied. Run with <code>--baseline &lt;report.json&gt;</code> to see new, resolved and changed findings, or <code>--update-baseline</code> to record one.</p></div>';
      return;
    }
    const rows = (items, kind) => items.map((finding) => '<tr><td><span class="badge ' + (kind === 'new' ? finding.severity : 'ok') + '">' + (kind === 'new' ? finding.severity : 'resolved') + '</span></td><td>' + esc(finding.server) + '</td><td class="mono">' + esc(finding.probe) + '.' + esc(finding.code) + '</td><td>' + esc(finding.tool || '-') + '</td><td>' + esc(finding.title) + '</td></tr>').join('');
    panel.innerHTML = '<div class="panelbox"><h2>Baseline diff</h2>' +
      '<div class="cards"><div class="card"><div class="k">New high</div><div class="v">' + diff.summary.newHigh + '</div></div><div class="card"><div class="k">New medium</div><div class="v">' + diff.summary.newMedium + '</div></div><div class="card"><div class="k">Resolved</div><div class="v">' + diff.summary.resolved + '</div></div><div class="card"><div class="k">Changed</div><div class="v">' + diff.summary.changed + '</div></div></div>' +
      '<h3>New findings</h3><table><thead><tr><th>Severity</th><th>Server</th><th>Probe</th><th>Tool</th><th>Finding</th></tr></thead><tbody>' + (rows(diff.new, 'new') || '<tr><td colspan="5" class="empty">No new findings</td></tr>') + '</tbody></table>' +
      '<h3>Resolved findings</h3><table><thead><tr><th>Status</th><th>Server</th><th>Probe</th><th>Tool</th><th>Finding</th></tr></thead><tbody>' + (rows(diff.resolved, 'resolved') || '<tr><td colspan="5" class="empty">No resolved findings</td></tr>') + '</tbody></table></div>';
  }

  function renderMethod() {
    $('#panel-method').innerHTML = '<div class="panelbox method"><h2>Method &amp; limitations</h2>' +
      '<p><b>Runtime, not static.</b> Every probe starts the real server, performs the MCP handshake (and answers server-to-client ping/roots/sampling/elicitation requests), then makes real tool calls. Findings are backed by observed bytes, state snapshots, canary files and error payloads; the report keeps the evidence (redacted).</p>' +
      '<p><b>Severity.</b> <span class="badge high">high</span> means a contract or security invariant was broken (e.g. readOnly tool wrote, required argument accepted, path escape). <span class="badge medium">medium</span> means a declared contract is inaccurate or risky. <span class="badge low">low</span> is advisory and excluded from the CI gate by default. <span class="badge info">info</span> is diagnostic.</p>' +
      '<p><b>Confidence.</b> <span class="mono">high</span> findings come from direct behavioral evidence (state diff, canary hit, a wrong response shape). <span class="mono">medium</span> uses controlled inference and is still counted. <span class="mono">low</span> confidence is never counted at medium severity.</p>' +
      '<p><b>Token cost</b> is an estimate: ASCII characters / 4 plus one token per non-ASCII code point. Use it to compare tools, not to bill an exact model.</p>' +
      '<p><b>Isolation.</b> Each server gets a dedicated <code>.work/&lt;id&gt;/</code> sandbox, a canary file outside its declared root, and a localhost canary HTTP listener. Destructive tools are not called by default; the write path probe requires <code>--allow-write</code>. Proxy environment variables are stripped from child processes so localhost canaries are reachable.</p>' +
      '<p><b>Limitations.</b> Thresholds are opinionated defaults (64 KiB per response, 32 KiB discovery, 3s/10s latency); override them in config. Token counts are estimates. The HTTP transport covers POST + SSE responses, not long-lived GET streams. This is not a fuzzer: it targets declared-vs-observed contract gaps, not exhaustive input space.</p>' +
      '<p class="muted">mcp-probe ' + esc(data.meta.version) + ' · report schema ' + esc(data.schemaVersion) + ' · ' + esc(data.meta.platform) + ' · ' + esc(data.meta.node) + '</p></div>';
  }

  renderOverview();
  renderFindingsControls();
  renderFindingsTable();
  renderServers();
  renderProbes();
  renderBaseline();
  renderMethod();

  const initial = (location.hash || '').replace('#', '');
  if (initial && document.getElementById('panel-' + initial)) showTab(initial);
}

export function renderHtml(payload) {
  const data = jsonForScript(payload);
  const title = `mcp-probe · ${payload.servers.length} server(s) · ${payload.summary.findings.high} high / ${payload.summary.findings.medium} medium`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>${CSS}</style>
</head>
<body>
<div class="wrap">
<header class="top">
  <div>
    <h1>mcp-probe <span class="ver">${payload.meta.version}</span></h1>
    <div class="sub">Behavior-level contract report for MCP servers · ${payload.summary.servers.total} server(s) · ${payload.summary.findings.total} finding(s)</div>
    <div class="meta">
      <span>${payload.meta.generatedAt}</span>
      <span>${Math.round((payload.meta.durationMs || 0) / 1000)}s total</span>
      <span class="mono">${payload.meta.configPath || 'no config path'}</span>
    </div>
  </div>
  <div class="muted">20 runtime probes · contract / errors / size / security / stability</div>
</header>
<nav class="tabs" aria-label="Report sections">
  <button class="tab active" data-tab="overview">Overview</button>
  <button class="tab" data-tab="findings">Findings</button>
  <button class="tab" data-tab="servers">Servers</button>
  <button class="tab" data-tab="probes">Probes</button>
  <button class="tab" data-tab="baseline">Baseline</button>
  <button class="tab" data-tab="method">Method</button>
</nav>
<main>
  <section id="panel-overview" class="panel active"></section>
  <section id="panel-findings" class="panel">
    <div class="panelbox">
      <div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px;flex-wrap:wrap">
        <h2 style="margin:0">Findings</h2><div id="finding-count" class="muted"></div>
      </div>
      <div class="controls" id="finding-controls" style="margin-top:12px"></div>
      <div id="finding-table"></div>
    </div>
  </section>
  <section id="panel-servers" class="panel"></section>
  <section id="panel-probes" class="panel"></section>
  <section id="panel-baseline" class="panel"></section>
  <section id="panel-method" class="panel"></section>
</main>
<footer>
  Generated by mcp-probe. Evidence is redacted for configured secrets and home paths. Open this file offline; it has no external dependencies.
</footer>
</div>
<script id="mcp-probe-data" type="application/json">${data}</script>
<script>(${clientMain.toString()})();</script>
</body>
</html>`;
}
