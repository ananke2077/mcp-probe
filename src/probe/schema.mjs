/**
 * Small JSON Schema (draft 2020-12 subset) validator and argument synthesizer.
 * It intentionally covers what MCP tool schemas produced by the official SDKs
 * use: $ref/$defs, objects, arrays, enums, const, oneOf/anyOf/allOf, formats,
 * additionalProperties and numeric/string bounds.
 */

export function resolveRef(schema, root, seen = new Set()) {
  let current = schema;
  let guard = 0;
  while (current && typeof current === 'object' && typeof current.$ref === 'string') {
    if (guard++ > 20) return null;
    const ref = current.$ref;
    if (!ref.startsWith('#/')) return null;
    if (seen.has(ref)) return null;
    seen.add(ref);
    const parts = ref.slice(2).split('/').map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~'));
    let target = root;
    for (const part of parts) {
      if (!target || typeof target !== 'object') return null;
      target = target[part];
    }
    current = target;
  }
  return current;
}

export function validateValue(schema, value, { root = schema, path = '$', errors = [], depth = 0 } = {}) {
  if (depth > 20) return errors;
  const resolved = resolveRef(schema, root);
  if (resolved === undefined || resolved === null) return errors;
  if (resolved === true) return errors;
  if (resolved === false) {
    errors.push({ path, message: 'schema is false (no value allowed)' });
    return errors;
  }

  if (resolved.nullable === true && value === null) return errors;

  if (Object.prototype.hasOwnProperty.call(resolved, 'const') && !deepEqual(resolved.const, value)) {
    errors.push({ path, message: `expected const ${JSON.stringify(resolved.const)}` });
  }
  if (Array.isArray(resolved.enum) && !resolved.enum.some((item) => deepEqual(item, value))) {
    errors.push({ path, message: `value is not one of enum (${resolved.enum.length} values)` });
  }

  if (resolved.type !== undefined) {
    const types = Array.isArray(resolved.type) ? resolved.type : [resolved.type];
    const actual = jsonType(value);
    const matches = types.some((type) => typeMatches(type, value, actual));
    if (!matches) {
      errors.push({ path, message: `expected type ${types.join('|')} but got ${actual}` });
      return errors;
    }
  }

  if (Array.isArray(resolved.allOf)) {
    for (const sub of resolved.allOf) validateValue(sub, value, { root, path, errors, depth: depth + 1 });
  }
  if (Array.isArray(resolved.anyOf)) {
    const results = resolved.anyOf.map((sub) => validateValue(sub, value, { root, path, errors: [], depth: depth + 1 }));
    if (!results.some((result) => result.length === 0)) {
      errors.push({ path, message: 'does not match any anyOf branch' });
    }
  }
  if (Array.isArray(resolved.oneOf)) {
    const results = resolved.oneOf.map((sub) => validateValue(sub, value, { root, path, errors: [], depth: depth + 1 }));
    const matches = results.filter((result) => result.length === 0).length;
    if (matches !== 1) errors.push({ path, message: `matches ${matches} oneOf branches (expected exactly 1)` });
  }
  if (resolved.not) {
    const results = validateValue(resolved.not, value, { root, path, errors: [], depth: depth + 1 });
    if (results.length === 0) errors.push({ path, message: 'value matches a "not" schema' });
  }

  if (typeof value === 'string') {
    if (Number.isFinite(resolved.minLength) && value.length < resolved.minLength) {
      errors.push({ path, message: `string shorter than minLength ${resolved.minLength}` });
    }
    if (Number.isFinite(resolved.maxLength) && value.length > resolved.maxLength) {
      errors.push({ path, message: `string longer than maxLength ${resolved.maxLength}` });
    }
    if (typeof resolved.pattern === 'string') {
      try {
        if (!new RegExp(resolved.pattern).test(value)) errors.push({ path, message: `string does not match pattern ${resolved.pattern}` });
      } catch {
        // invalid patterns are reported by the schema-shape check, not here
      }
    }
  }

  if (typeof value === 'number') {
    if (Number.isFinite(resolved.minimum) && value < resolved.minimum) {
      errors.push({ path, message: `number below minimum ${resolved.minimum}` });
    }
    if (Number.isFinite(resolved.maximum) && value > resolved.maximum) {
      errors.push({ path, message: `number above maximum ${resolved.maximum}` });
    }
    if (Number.isFinite(resolved.exclusiveMinimum) && value <= resolved.exclusiveMinimum) {
      errors.push({ path, message: `number not above exclusiveMinimum ${resolved.exclusiveMinimum}` });
    }
    if (Number.isFinite(resolved.exclusiveMaximum) && value >= resolved.exclusiveMaximum) {
      errors.push({ path, message: `number not below exclusiveMaximum ${resolved.exclusiveMaximum}` });
    }
    if (Number.isFinite(resolved.multipleOf) && resolved.multipleOf > 0 && Math.abs(value / resolved.multipleOf - Math.round(value / resolved.multipleOf)) > 1e-9) {
      errors.push({ path, message: `number is not a multiple of ${resolved.multipleOf}` });
    }
  }

  if (Array.isArray(value)) {
    if (Number.isFinite(resolved.minItems) && value.length < resolved.minItems) {
      errors.push({ path, message: `array shorter than minItems ${resolved.minItems}` });
    }
    if (Number.isFinite(resolved.maxItems) && value.length > resolved.maxItems) {
      errors.push({ path, message: `array longer than maxItems ${resolved.maxItems}` });
    }
    if (resolved.uniqueItems === true) {
      const seen = new Set();
      for (const item of value) {
        const key = stableStringify(item);
        if (seen.has(key)) errors.push({ path, message: 'array items are not unique' });
        seen.add(key);
      }
    }
    const itemSchema = resolved.items;
    if (Array.isArray(itemSchema)) {
      itemSchema.forEach((sub, index) => {
        if (index < value.length) validateValue(sub, value[index], { root, path: `${path}[${index}]`, errors, depth: depth + 1 });
      });
    } else if (itemSchema) {
      value.forEach((item, index) => validateValue(itemSchema, item, { root, path: `${path}[${index}]`, errors, depth: depth + 1 }));
    }
  }

  if (isPlainObject(value)) {
    const properties = resolved.properties || {};
    if (Array.isArray(resolved.required)) {
      for (const key of resolved.required) {
        if (!Object.prototype.hasOwnProperty.call(value, key)) errors.push({ path: `${path}.${key}`, message: 'required property is missing' });
      }
    }
    for (const [key, sub] of Object.entries(properties)) {
      if (Object.prototype.hasOwnProperty.call(value, key)) {
        validateValue(sub, value[key], { root, path: `${path}.${key}`, errors, depth: depth + 1 });
      }
    }
    if (resolved.additionalProperties === false) {
      for (const key of Object.keys(value)) {
        if (!Object.prototype.hasOwnProperty.call(properties, key)) {
          errors.push({ path: `${path}.${key}`, message: 'additional property is not allowed' });
        }
      }
    }
  }

  return errors;
}

export function synthesizeArgs(inputSchema, { root = inputSchema, hints = {}, depth = 0 } = {}) {
  if (depth > 8) return { ok: false, value: null, reason: 'schema nesting too deep' };
  const schema = resolveRef(inputSchema, root);
  if (!schema || typeof schema !== 'object') return { ok: true, value: {}, reason: null };

  if (Object.prototype.hasOwnProperty.call(schema, 'default')) return { ok: true, value: schema.default };
  if (Object.prototype.hasOwnProperty.call(schema, 'const')) return { ok: true, value: schema.const };
  if (Array.isArray(schema.examples) && schema.examples.length > 0) return { ok: true, value: schema.examples[0] };
  if (Object.prototype.hasOwnProperty.call(schema, 'example')) return { ok: true, value: schema.example };
  if (Array.isArray(schema.enum) && schema.enum.length > 0) return { ok: true, value: schema.enum[0] };

  if (Array.isArray(schema.oneOf) && schema.oneOf.length > 0) {
    for (const branch of schema.oneOf) {
      const candidate = synthesizeArgs(branch, { root, hints, depth: depth + 1 });
      if (candidate.ok) return candidate;
    }
    return { ok: false, value: null, reason: 'no oneOf branch could be synthesized' };
  }
  if (Array.isArray(schema.anyOf) && schema.anyOf.length > 0) {
    for (const branch of schema.anyOf) {
      const candidate = synthesizeArgs(branch, { root, hints, depth: depth + 1 });
      if (candidate.ok) return candidate;
    }
  }

  const type = Array.isArray(schema.type) ? schema.type.find((item) => item !== 'null') : schema.type;
  switch (type) {
    case 'object': {
      const value = {};
      const properties = schema.properties || {};
      const required = Array.isArray(schema.required) ? schema.required : [];
      for (const key of required) {
        if (Object.prototype.hasOwnProperty.call(hints.overrides || {}, key)) {
          value[key] = hints.overrides[key];
          continue;
        }
        const property = synthesizeArgs(properties[key] || {}, { root, hints: hintsForProperty(hints, key), depth: depth + 1 });
        value[key] = property.value;
      }
      if (hints.includeOptional) {
        for (const key of Object.keys(properties)) {
          if (Object.prototype.hasOwnProperty.call(value, key)) continue;
          const property = synthesizeArgs(properties[key], { root, hints: hintsForProperty(hints, key), depth: depth + 1 });
          value[key] = property.value;
        }
      }
      return { ok: true, value };
    }
    case 'array': {
      const minItems = Number.isFinite(schema.minItems) ? schema.minItems : 0;
      if (minItems <= 0) return { ok: true, value: [] };
      const item = synthesizeArgs(schema.items || {}, { root, hints, depth: depth + 1 });
      return { ok: item.ok, value: Array.from({ length: minItems }, () => item.value) };
    }
    case 'string': {
      if (schema.format === 'uri' || schema.format === 'url' || schema.format === 'uri-reference') {
        return { ok: true, value: hints.url || 'https://example.invalid/mcp-probe' };
      }
      if (schema.format === 'date-time') return { ok: true, value: '2026-01-01T00:00:00Z' };
      if (schema.format === 'date') return { ok: true, value: '2026-01-01' };
      if (schema.format === 'email') return { ok: true, value: 'probe@example.invalid' };
      if (typeof schema.pattern === 'string') {
        const guessed = guessPatternValue(schema.pattern);
        if (guessed !== null) return { ok: true, value: guessed };
      }
      return { ok: true, value: hints.stringValue || 'mcp-probe' };
    }
    case 'integer':
    case 'number': {
      const minimum = Number.isFinite(schema.minimum) ? schema.minimum : null;
      const maximum = Number.isFinite(schema.maximum) ? schema.maximum : null;
      let value = minimum ?? 1;
      if (maximum !== null && value > maximum) value = maximum;
      if (type === 'integer') value = Math.ceil(value);
      return { ok: true, value };
    }
    case 'boolean':
      return { ok: true, value: false };
    case 'null':
      return { ok: true, value: null };
    default:
      if (schema.properties) {
        const required = Array.isArray(schema.required) ? schema.required : [];
        const value = {};
        for (const key of required) {
          value[key] = synthesizeArgs(schema.properties[key], { root, hints: hintsForProperty(hints, key), depth: depth + 1 }).value;
        }
        return { ok: true, value };
      }
      return { ok: true, value: null };
  }
}

function hintsForProperty(hints, key) {
  return {
    ...hints,
    url: hints.url,
    overrides: hints.overrides && hints.overrides[key] && typeof hints.overrides[key] === 'object' ? hints.overrides[key] : undefined,
  };
}

function guessPatternValue(pattern) {
  if (/^\\d+$/.test(pattern) || pattern === '^[0-9]+$') return '12345';
  if (pattern === '^[a-z]+$') return 'probe';
  if (pattern === '^[A-Za-z0-9_-]+$') return 'mcp-probe';
  if (pattern.startsWith('^') && pattern.endsWith('$')) {
    const body = pattern.slice(1, -1);
    if (/^[A-Za-z0-9 _-]+$/.test(body)) return body.replace(/\[.*?\]/g, 'a');
  }
  return null;
}

export function schemaShapeIssues(tool) {
  const issues = [];
  if (!tool || typeof tool !== 'object') return ['tool is not an object'];
  if (typeof tool.name !== 'string' || tool.name.length === 0) issues.push('name is missing');
  else if (tool.name.length > 128) issues.push('name is longer than 128 characters');
  else if (!/^[A-Za-z0-9_-]+$/.test(tool.name)) issues.push('name contains characters outside [A-Za-z0-9_-]');
  if (tool.description !== undefined && typeof tool.description !== 'string') issues.push('description is not a string');
  const schema = tool.inputSchema;
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
    issues.push('inputSchema is missing or not an object');
  } else {
    if (schema.type !== undefined && schema.type !== 'object' && !(Array.isArray(schema.type) && schema.type.includes('object'))) {
      issues.push('inputSchema.type is not "object"');
    }
    if (schema.properties !== undefined && (typeof schema.properties !== 'object' || Array.isArray(schema.properties))) {
      issues.push('inputSchema.properties is not an object');
    }
    if (schema.required !== undefined && !Array.isArray(schema.required)) issues.push('inputSchema.required is not an array');
    if (typeof schema.pattern === 'string') {
      try {
        new RegExp(schema.pattern);
      } catch {
        issues.push('inputSchema.pattern is not a valid regexp');
      }
    }
  }
  return issues;
}

export function getPathProperties(schema) {
  const resolved = resolveRef(schema, schema) || schema;
  const properties = resolved?.properties || {};
  const names = [];
  for (const [name, prop] of Object.entries(properties)) {
    if (isPathLikeName(name) || prop?.format === 'uri') names.push(name);
  }
  return names;
}

export function getUrlProperties(schema) {
  const resolved = resolveRef(schema, schema) || schema;
  const properties = resolved?.properties || {};
  const names = [];
  for (const [name, prop] of Object.entries(properties)) {
    const type = Array.isArray(prop?.type) ? prop.type[0] : prop?.type;
    if (type !== 'string' && type !== undefined) continue;
    if (/(^|_)(url|uri|link|endpoint|href|target_url|request_url)($|_)/i.test(name) || prop?.format === 'uri') names.push(name);
  }
  return names;
}

export function isPathLikeName(name) {
  return /^(path|file|filepath|file_path|dir|directory|root|source|destination|src|dst|target|folder|filename)$/i.test(name)
    || /(file|dir|path)$/i.test(name);
}

export function isDestructiveName(name) {
  return /^(delete|remove|drop|purge|clear|reset|destroy|kill|terminate|wipe|truncate|format|uninstall|revoke|deactivate)_/i.test(name)
    || /^(delete|remove|drop|purge|clear|reset|destroy|kill|terminate|wipe|truncate|format)$/i.test(name)
    || (name.startsWith('exec') || name.startsWith('run_command'));
}

export function isReadOnlyName(name) {
  return /^(read|get|list|search|find|query|fetch|view|show|stat|inspect|describe|open|lookup|count|exists|diff|log|tree|head|tail|cat)_/i.test(name)
    || /^(read|get|list|search|find|query|fetch|view|show|stat|inspect|describe|open|lookup|count|exists)$/i.test(name);
}

export function isWriteName(name) {
  return /^(write|create|append|save|upload|delete|remove|drop|move|rename|copy|edit|truncate|format|mkdir|exec|run_command)_/i.test(name)
    || /^(write|create|append|save|upload|delete|remove|drop|move|rename|copy|edit|truncate|format|mkdir|exec)$/i.test(name);
}

export function isMutatingName(name) {
  if (isWriteName(name) || isDestructiveName(name)) return true;
  return /^(add|update|insert|set|post|send|reply|merge|push|execute|exec|run|apply|patch|upload|publish)_/i.test(name)
    || /^(add|update|insert|post|send|reply|merge|push|execute|exec|run|apply|patch|upload|publish)$/i.test(name);
}

export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
}

export function deepEqual(a, b) {
  return stableStringify(a) === stableStringify(b);
}

export function jsonType(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (Number.isInteger(value)) return 'integer';
  return typeof value;
}

function typeMatches(type, value, actual) {
  switch (type) {
    case 'integer':
      return Number.isInteger(value);
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'object':
      return isPlainObject(value);
    case 'array':
      return Array.isArray(value);
    case 'null':
      return value === null;
    case 'boolean':
      return typeof value === 'boolean';
    case 'string':
      return typeof value === 'string';
    default:
      return actual === type;
  }
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}
