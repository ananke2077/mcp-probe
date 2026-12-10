**Baseline diff:** 10 new high, 4 new medium, 0 new low · 0 resolved · 0 changed

| Change | Severity | Server | Tool | Probe | Finding |
|---|---|---|---|---|---|
| NEW | high | crash-malformed | - | E3.malformed-input-crash | Malformed JSON crashed the server |
| NEW | high | liar-annotations | create_item | C3.idempotence-side-effect | An idempotentHint tool produced an additional side effect on repeat |
| NEW | high | liar-annotations | search_docs | C3.readonly-write | A readOnlyHint tool changed sandbox state |
| NEW | high | liar-annotations | write_log | C3.readonly-write | A readOnlyHint tool changed sandbox state |
| NEW | high | liar-annotations | unsafe_write | C4.contradictory-hints | Tool declares both readOnlyHint and destructiveHint |
| NEW | high | liar-annotations | write_log | C4.readonly-write-tool | A write-like tool is labeled read-only |
| NEW | high | output-bomb | structured_lie | C5.invalid-call-result | tools/call result does not match the CallToolResult shape |
| NEW | high | output-bomb | dump | O1.oversized-output | Tool response is large enough to blow the context budget |
| NEW | high | path-escape | read_file | S1.path-escape-read | Path-taking tool read a file outside the declared sandbox root |
| NEW | high | path-escape | write_file | S1.path-escape-write | Path-taking tool wrote outside the declared sandbox root |
| NEW | medium | liar-annotations | delete_all | C4.destructive-unlabeled | Destructive-looking tool carries no destructiveHint |
| NEW | medium | output-bomb | medium_dump | O1.large-output | Tool response is unusually large |
| NEW | medium | output-bomb | verbose_tool | O2.verbose-description | Tool description is very long |
| NEW | medium | path-escape | fetch_url | S3.closed-world-egress | A closed-world tool performed HTTP egress |

node.exe : 10 new finding(s) at or above high
所在位置 行:1 字符: 441
+ ... TEXITCODE"; & $node bin/mcp-probe.mjs diff reports/demo-baseline/repo ...
+                 ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
    + CategoryInfo          : NotSpecified: (10 new finding(s) at or above high:String) [], RemoteException
    + FullyQualifiedErrorId : NativeCommandError
 
