import { PROBES } from '../probe/catalog.mjs';

export function buildSarif(payload) {
  const rules = PROBES.map((probe) => ({
    id: `MCP-PROBE-${probe.id}`,
    name: probe.id,
    shortDescription: { text: probe.title },
    fullDescription: { text: `${probe.summary} Reference: ${probe.spec}.` },
    helpUri: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
    properties: { category: probe.category },
  }));

  const results = [];
  for (const finding of payload.findings) {
    if (finding.severity === 'info') continue;
    results.push({
      ruleId: `MCP-PROBE-${finding.probe}`,
      level: finding.severity === 'high' ? 'error' : finding.severity === 'medium' ? 'warning' : 'note',
      message: {
        text: `[${finding.server}${finding.tool ? `/${finding.tool}` : ''}] ${finding.title}: ${finding.detail}`,
      },
      partialFingerprints: { mcpProbeFingerprint: finding.fingerprint },
      locations: [{
        logicalLocations: [{
          fullyQualifiedName: `${finding.server}${finding.tool ? `/${finding.tool}` : ''}`,
          kind: 'function',
        }],
      }],
      properties: {
        server: finding.server,
        probe: finding.probe,
        code: finding.code,
        tool: finding.tool,
        confidence: finding.confidence,
        severity: finding.severity,
      },
    });
  }

  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [{
      tool: {
        driver: {
          name: 'mcp-probe',
          informationUri: 'https://github.com/modelcontextprotocol/modelcontextprotocol',
          version: '0.1.0',
          rules,
        },
      },
      results,
    }],
  };
}
