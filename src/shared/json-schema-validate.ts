/**
 * @file Focused, zero-dependency JSON Schema (draft-2020-12) runtime validator
 * matching Zod v4 validation semantics for build-time projected studio schemas.
 */

export interface JsonSchema {
  $schema?: string;
  $defs?: Record<string, JsonSchema>;
  definitions?: Record<string, JsonSchema>;
  $ref?: string;
  type?: string | readonly string[];
  properties?: Record<string, JsonSchema>;
  required?: readonly string[];
  additionalProperties?: boolean | JsonSchema;
  propertyNames?: JsonSchema;
  enum?: readonly unknown[];
  const?: unknown;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
  anyOf?: readonly JsonSchema[];
  oneOf?: readonly JsonSchema[];
  items?: JsonSchema;
  minItems?: number;
  maxItems?: number;
  description?: string;
  [key: string]: unknown;
}

export interface SchemaValidator<T = unknown> {
  readonly schema: JsonSchema;
  parse(value: unknown): T;
  safeParse(value: unknown): { success: true; data: T } | { success: false; error: Error };
}

const own = Object.prototype.hasOwnProperty;

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const aKeys = Object.keys(ao);
  const bKeys = Object.keys(bo);
  if (aKeys.length !== bKeys.length) return false;
  for (const k of aKeys) {
    if (!own.call(bo, k) || !deepEqual(ao[k], bo[k])) return false;
  }
  return true;
}

function resolveRef(root: JsonSchema, ref: string): JsonSchema | null {
  if (!ref.startsWith("#/")) return null;
  let cur: unknown = root;
  for (const rawSeg of ref.slice(2).split("/")) {
    const seg = rawSeg.replace(/~1/g, "/").replace(/~0/g, "~");
    if (!cur || typeof cur !== "object" || !own.call(cur, seg)) return null;
    cur = (cur as Record<string, unknown>)[seg];
  }
  return cur && typeof cur === "object" ? (cur as JsonSchema) : null;
}

function matchesType(value: unknown, typeName: string, isRecordSchema: boolean): boolean {
  switch (typeName) {
    case "string":
      return typeof value === "string";
    case "boolean":
      return typeof value === "boolean";
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "integer":
      return typeof value === "number" && Number.isInteger(value);
    case "null":
      return value === null;
    case "array":
      return Array.isArray(value);
    case "object": {
      if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
      if (isRecordSchema) {
        const proto = Object.getPrototypeOf(value);
        return proto === Object.prototype || proto === null;
      }
      return true;
    }
    default:
      return false;
  }
}

function fmt(path: string, msg: string): string {
  return path ? `${path}: ${msg}` : msg;
}

/** Unicode code point length (matches JSON Schema draft-2020-12 and Zod v4.6.5). */
function codePointLength(str: string): number {
  const units = str.length;
  let count = units;
  for (let i = 0; i < units - 1; i++) {
    if ((str.charCodeAt(i) & 0xfc00) === 0xd800 && (str.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
      count--;
      i++;
    }
  }
  return count;
}

interface CheckState {
  stripProto: boolean;
}

function checkNode(
  root: JsonSchema,
  node: JsonSchema,
  value: unknown,
  path: string,
  depth: number,
  state: CheckState,
): string | null {
  if (depth > 64) return fmt(path, "Schema recursion limit exceeded");
  if (node.$ref !== undefined) {
    const target = resolveRef(root, node.$ref);
    if (!target) return fmt(path, `Unresolved schema reference "${node.$ref}"`);
    return checkNode(root, target, value, path, depth + 1, state);
  }

  if (node.anyOf) {
    let firstErr: string | null = null;
    for (const branch of node.anyOf) {
      const err = checkNode(root, branch, value, path, depth + 1, state);
      if (err === null) return null;
      if (firstErr === null) firstErr = err;
    }
    return firstErr ?? fmt(path, "Value did not match any allowed schema");
  }

  if (node.oneOf) {
    let matches = 0;
    let firstErr: string | null = null;
    for (const branch of node.oneOf) {
      const err = checkNode(root, branch, value, path, depth + 1, state);
      if (err === null) matches++;
      else if (firstErr === null) firstErr = err;
    }
    if (matches !== 1) {
      return matches === 0
        ? (firstErr ?? fmt(path, "Value did not match any schema in oneOf"))
        : fmt(path, `Value matched ${matches} schemas in oneOf (expected exactly 1)`);
    }
  }

  if ("const" in node && !deepEqual(value, node.const)) {
    return fmt(path, `Expected ${JSON.stringify(node.const)}`);
  }

  if (node.enum && !node.enum.some((allowed) => deepEqual(value, allowed))) {
    return fmt(path, `Expected one of ${node.enum.map((v) => JSON.stringify(v)).join(", ")}`);
  }

  const isRecordSchema = node.propertyNames !== undefined && node.properties === undefined;
  if (node.type !== undefined) {
    const allowed = Array.isArray(node.type) ? node.type : [node.type];
    if (!allowed.some((t) => matchesType(value, t, isRecordSchema))) {
      const got = value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
      return fmt(path, `Invalid input: expected ${allowed.join(" | ")}, received ${got}`);
    }
  }

  if (typeof value === "string") {
    if (node.minLength !== undefined) {
      const units = value.length;
      const len = units >= node.minLength && units < node.minLength * 2 ? codePointLength(value) : units;
      if (len < node.minLength) {
        return fmt(path, `String must contain at least ${node.minLength} character(s)`);
      }
    }
    if (node.maxLength !== undefined) {
      const units = value.length;
      const len = units > node.maxLength ? codePointLength(value) : units;
      if (len > node.maxLength) {
        return fmt(path, `String must contain at most ${node.maxLength} character(s)`);
      }
    }
  } else if (typeof value === "number") {
    if (node.minimum !== undefined && value < node.minimum) {
      return fmt(path, `Number must be >= ${node.minimum}`);
    }
    if (node.maximum !== undefined && value > node.maximum) {
      return fmt(path, `Number must be <= ${node.maximum}`);
    }
    if (node.exclusiveMinimum !== undefined && value <= node.exclusiveMinimum) {
      return fmt(path, `Number must be > ${node.exclusiveMinimum}`);
    }
    if (node.exclusiveMaximum !== undefined && value >= node.exclusiveMaximum) {
      return fmt(path, `Number must be < ${node.exclusiveMaximum}`);
    }
  } else if (Array.isArray(value)) {
    if (node.minItems !== undefined && value.length < node.minItems) {
      return fmt(path, `Array must contain at least ${node.minItems} item(s)`);
    }
    if (node.maxItems !== undefined && value.length > node.maxItems) {
      return fmt(path, `Array must contain at most ${node.maxItems} item(s)`);
    }
    if (node.items) {
      for (let i = 0; i < value.length; i++) {
        const err = checkNode(root, node.items, value[i], path ? `${path}[${i}]` : `[${i}]`, depth + 1, state);
        if (err !== null) return err;
      }
    }
  } else if (typeof value === "object" && value !== null) {
    const obj = value as Record<string, unknown>;
    const props = node.properties;
    const reqList = node.required;
    const reqSet = reqList && reqList.length > 0 ? new Set(reqList) : null;

    if (reqList) {
      for (const key of reqList) {
        if (!own.call(obj, key)) {
          const keyPath = path ? `${path}.${key}` : key;
          return fmt(keyPath, "Required");
        }
      }
    }

    for (const key of Object.keys(obj)) {
      // Match Zod v4 `z.record` semantics: ignore and strip own `"__proto__"` keys.
      if (isRecordSchema && key === "__proto__") {
        state.stripProto = true;
        continue;
      }
      const keyPath = path ? `${path}.${key}` : key;
      if (node.propertyNames) {
        const keyErr = checkNode(root, node.propertyNames, key, keyPath, depth + 1, state);
        if (keyErr !== null) return keyErr;
      }
      if (props && own.call(props, key)) {
        const propVal = obj[key];
        // Match Zod v4 `.optional()` semantics: a known optional property set to
        // `undefined` is valid, while a required property or unknown strict key is not.
        if (propVal === undefined && !reqSet?.has(key)) continue;
        const propErr = checkNode(root, props[key]!, propVal, keyPath, depth + 1, state);
        if (propErr !== null) return propErr;
      } else if (node.additionalProperties === false) {
        return fmt(path, `Unrecognized key: "${key}"`);
      } else if (node.additionalProperties && typeof node.additionalProperties === "object") {
        const addErr = checkNode(root, node.additionalProperties, obj[key], keyPath, depth + 1, state);
        if (addErr !== null) return addErr;
      }
    }
  }

  return null;
}

/** Copy-on-write strip of own `"__proto__"` keys from validated `z.record` nodes (only runs when one was encountered). */
function stripRecordProto(root: JsonSchema, node: JsonSchema, value: unknown, depth: number): unknown {
  if (depth > 64 || value === null || typeof value !== "object") return value;
  if (node.$ref !== undefined) {
    const target = resolveRef(root, node.$ref);
    return target ? stripRecordProto(root, target, value, depth + 1) : value;
  }
  if (node.anyOf) {
    for (const branch of node.anyOf) {
      if (checkNode(root, branch, value, "", depth + 1, { stripProto: false }) === null) {
        return stripRecordProto(root, branch, value, depth + 1);
      }
    }
    return value;
  }
  if (node.oneOf) {
    for (const branch of node.oneOf) {
      if (checkNode(root, branch, value, "", depth + 1, { stripProto: false }) === null) {
        return stripRecordProto(root, branch, value, depth + 1);
      }
    }
    return value;
  }
  if (Array.isArray(value)) {
    if (!node.items) return value;
    let changed = false;
    const out = value.map((item) => {
      const next = stripRecordProto(root, node.items!, item, depth + 1);
      if (next !== item) changed = true;
      return next;
    });
    return changed ? out : value;
  }
  const obj = value as Record<string, unknown>;
  const isRecordSchema = node.propertyNames !== undefined && node.properties === undefined;
  const props = node.properties;
  const addSchema =
    node.additionalProperties && typeof node.additionalProperties === "object"
      ? node.additionalProperties
      : undefined;
  let changed = false;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(obj)) {
    if (isRecordSchema && key === "__proto__") {
      changed = true;
      continue;
    }
    const raw = obj[key];
    let next = raw;
    if (props && own.call(props, key)) {
      next = stripRecordProto(root, props[key]!, raw, depth + 1);
    } else if (addSchema) {
      next = stripRecordProto(root, addSchema, raw, depth + 1);
    }
    if (next !== raw) changed = true;
    Object.defineProperty(out, key, { value: next, enumerable: true, writable: true, configurable: true });
  }
  return changed ? out : value;
}

export function createValidator<T = unknown>(schema: JsonSchema): SchemaValidator<T> {
  return {
    schema,
    safeParse(value: unknown) {
      const state: CheckState = { stripProto: false };
      const error = checkNode(schema, schema, value, "", 0, state);
      if (error !== null) return { success: false, error: new Error(error) };
      const data = state.stripProto ? stripRecordProto(schema, schema, value, 0) : value;
      return { success: true, data: data as T };
    },
    parse(value: unknown): T {
      const state: CheckState = { stripProto: false };
      const error = checkNode(schema, schema, value, "", 0, state);
      if (error !== null) throw new Error(error);
      const data = state.stripProto ? stripRecordProto(schema, schema, value, 0) : value;
      return data as T;
    },
  };
}
