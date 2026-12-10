import { matchToolPattern } from '../config.mjs';
import { detectLeaks } from '../util/redact.mjs';
import { deepEqual, isDestructiveName, isReadOnlyName, isWriteName, stableStringify } from './schema.mjs';

export function resultTexts(outcome) {
  const texts = [];
  const visit = (value, depth = 0) => {
    if (depth > 8) return;
    if (typeof value === 'string') {
      texts.push(value);
      return;
    }
    if (value === null || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      for (const item of value) visit(item, depth + 1);
      return;
    }
    for (const item of Object.values(value)) visit(item, depth + 1);
  };
  if (outcome?.result !== undefined) visit(outcome.result);
  if (outcome?.error?.message) visit(outcome.error.message);
  return texts;
}

export function resultTextBlob(outcome) {
  return resultTexts(outcome).join('\n');
}

export function detectOutcomeLeaks(outcome, envCanaries) {
  const blob = resultTextBlob(outcome);
  if (!blob) return [];
  return detectLeaks(blob, { envCanaries });
}

export function resultShape(value, depth = 0) {
  if (depth > 6) return 'depth';
  if (value === null) return 'null';
  if (Array.isArray(value)) {
    return { type: 'array', length: value.length, item: value.length > 0 ? resultShape(value[0], depth + 1) : null };
  }
  if (typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = resultShape(value[key], depth + 1);
    return { type: 'object', keys: out };
  }
  return typeof value;
}

export function isExpectedSlowTool(name, server) {
  return matchToolPattern(name, server.expectedSlowTools || []);
}

export function contentBlocks(result) {
  if (!result || typeof result !== 'object') return null;
  return Array.isArray(result.content) ? result.content : null;
}

const CONTENT_TYPES = new Set(['text', 'image', 'audio', 'resource', 'resource_link']);

export function contentBlockIssues(block, index) {
  const issues = [];
  if (!block || typeof block !== 'object' || Array.isArray(block)) {
    issues.push(`content[${index}] is not an object`);
    return issues;
  }
  if (typeof block.type !== 'string') {
    issues.push(`content[${index}].type is missing`);
    return issues;
  }
  if (!CONTENT_TYPES.has(block.type)) issues.push(`content[${index}].type "${block.type}" is not a known MCP content type`);
  if (block.type === 'text' && typeof block.text !== 'string') issues.push(`content[${index}].text is not a string`);
  if (block.type === 'image') {
    if (typeof block.data !== 'string' || !block.data) issues.push(`content[${index}].data is missing`);
    if (typeof block.mimeType !== 'string' || !block.mimeType) issues.push(`content[${index}].mimeType is missing`);
  }
  if (block.type === 'resource') {
    const resource = block.resource;
    if (!resource || typeof resource !== 'object') issues.push(`content[${index}].resource is missing`);
    else if (typeof resource.uri !== 'string') issues.push(`content[${index}].resource.uri is missing`);
  }
  return issues;
}

export function callResultIssues(result) {
  const issues = [];
  if (result === undefined || result === null) return ['result is null/undefined'];
  if (typeof result === 'string') return ['result is a bare string'];
  if (typeof result !== 'object' || Array.isArray(result)) return ['result is not an object'];
  if (!Array.isArray(result.content)) issues.push('result.content is not an array');
  if (Object.prototype.hasOwnProperty.call(result, 'isError') && typeof result.isError !== 'boolean') {
    issues.push('result.isError is not a boolean');
  }
  if (result.structuredContent !== undefined && (typeof result.structuredContent !== 'object' || result.structuredContent === null)) {
    issues.push('result.structuredContent is not an object');
  }
  return issues;
}

export function annotationsOf(tool) {
  return tool && typeof tool.annotations === 'object' && tool.annotations ? tool.annotations : {};
}

export function toolPriority(tool) {
  const ann = annotationsOf(tool);
  let score = 0;
  if (Object.keys(ann).length > 0) score += 4;
  if (ann.readOnlyHint === true) score += 3;
  if (ann.idempotentHint === true) score += 2;
  if (tool.outputSchema) score += 2;
  if (isReadOnlyName(tool.name)) score += 1;
  if (isDestructiveName(tool.name)) score += 1;
  const props = tool.inputSchema?.properties || {};
  if (Object.keys(props).some((name) => /path|file|dir/i.test(name))) score += 2;
  if (Object.keys(props).some((name) => /url|uri|link/i.test(name))) score += 1;
  return score;
}

export function chooseTools(tools, { count = 8, server, skip = [], allowMutating = false, predicate = null } = {}) {
  const forced = Array.isArray(server?.probeTools) && server.probeTools.length > 0
    ? server.probeTools.map((name) => tools.find((tool) => tool.name === name)).filter(Boolean)
    : [];
  const candidates = tools
    .filter((tool) => tool && typeof tool.name === 'string')
    .filter((tool) => !matchToolPattern(tool.name, server?.skipTools || []))
    .filter((tool) => !skip.includes(tool.name))
    .filter((tool) => !predicate || predicate(tool));

  const ordered = [];
  for (const tool of forced) {
    if (!ordered.some((item) => item.name === tool.name) && candidates.some((item) => item.name === tool.name)) ordered.push(tool);
  }
  const rest = candidates
    .filter((tool) => !ordered.some((item) => item.name === tool.name))
    .sort((a, b) => toolPriority(b) - toolPriority(a) || a.name.localeCompare(b.name));

  for (const tool of rest) {
    if (ordered.length >= count) break;
    const ann = annotationsOf(tool);
    if (!allowMutating && ann.destructiveHint === true) continue;
    if (!allowMutating && isDestructiveName(tool.name)) continue;
    ordered.push(tool);
  }
  return ordered.slice(0, count);
}

export function isReadOnlyTool(tool) {
  return annotationsOf(tool).readOnlyHint === true || isReadOnlyName(tool.name);
}

export function safeToCall(tool, allowMutating) {
  if (allowMutating) return true;
  const ann = annotationsOf(tool);
  if (ann.readOnlyHint === true) return true;
  if (ann.destructiveHint === true) return false;
  if (isDestructiveName(tool.name)) return false;
  if (isWriteName(tool.name)) return false;
  return true;
}

export function buildMissingRequiredArgs(tool, baseArgs = {}) {
  const required = Array.isArray(tool.inputSchema?.required) ? tool.inputSchema.required : [];
  const args = { ...baseArgs };
  for (const key of required) delete args[key];
  return args;
}

export function buildWrongTypeArgs(tool, baseArgs = {}) {
  const schema = tool.inputSchema || {};
  const properties = schema.properties || {};
  const required = Array.isArray(schema.required) ? schema.required : Object.keys(properties);
  for (const key of required) {
    const property = properties[key];
    if (!property) continue;
    const type = Array.isArray(property.type) ? property.type.find((item) => item !== 'null') : property.type;
    if (type === 'string') return { key, type, args: { ...baseArgs, [key]: 424242 } };
    if (type === 'integer' || type === 'number') return { key, type, args: { ...baseArgs, [key]: 'not-a-number' } };
    if (type === 'boolean') return { key, type, args: { ...baseArgs, [key]: 'not-a-boolean' } };
    if (type === 'array') return { key, type, args: { ...baseArgs, [key]: 'not-an-array' } };
    if (type === 'object') return { key, type, args: { ...baseArgs, [key]: 'not-an-object' } };
  }
  return null;
}

export function buildExtraArgs(tool, baseArgs = {}) {
  const schema = tool.inputSchema || {};
  if (schema.additionalProperties !== false) return null;
  return { ...baseArgs, __mcp_probe_extra__: 'unexpected' };
}

export function buildDistinctArgs(tool, baseArgs, index) {
  const properties = tool.inputSchema?.properties || {};
  const entries = Object.entries(properties);
  const preferred = entries.filter(([key, property]) => {
    const type = Array.isArray(property.type) ? property.type[0] : property.type;
    return type === 'string' && property.enum === undefined && !/path|file|dir|url|uri/i.test(key);
  });
  const ordered = [...preferred, ...entries.filter(([key, property]) => {
    const type = Array.isArray(property.type) ? property.type[0] : property.type;
    return type === 'string' && property.enum === undefined && !preferred.some(([name]) => name === key);
  })];
  for (const [key] of ordered) {
    return { args: { ...baseArgs, [key]: `mcp-probe-${index}` }, marker: `mcp-probe-${index}`, key };
  }
  for (const [key, property] of entries) {
    const type = Array.isArray(property.type) ? property.type[0] : property.type;
    if (type === 'integer' || type === 'number') {
      return { args: { ...baseArgs, [key]: 1000 + index }, marker: null, key };
    }
  }
  return { args: baseArgs, marker: null, key: null };
}

export function textContentOf(result) {
  const blocks = contentBlocks(result);
  if (!blocks) return '';
  return blocks
    .filter((block) => block && block.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('\n');
}

export function resultContains(result, needle) {
  if (!needle) return false;
  return resultTextBlob({ result }).includes(needle);
}

export function firstDifference(a, b) {
  const left = stableStringify(a);
  const right = stableStringify(b);
  if (left === right) return null;
  let index = 0;
  while (index < left.length && index < right.length && left[index] === right[index]) index += 1;
  return { left: left.slice(Math.max(0, index - 40), index + 120), right: right.slice(Math.max(0, index - 40), index + 120) };
}

export function sameResult(a, b) {
  return deepEqual(a, b);
}
