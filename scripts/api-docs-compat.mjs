import { isDeepStrictEqual } from "node:util";

const methods = ["get", "put", "post", "delete", "options", "head", "patch", "trace"];
const chatMethods = new Map([
  ["/api/chats/prepare", "post"],
  ["/api/chats/{id}/sync", "post"],
  ["/api/chats/stream", "get"],
]);
const verified = operation => operation?.["x-pearl-coverage"] === "verified";
const success = status => /^2(?:\d\d|XX)$/.test(status);
const annotations = new Set([
  "$comment", "title", "description", "example", "examples", "default", "deprecated", "readOnly", "writeOnly",
]);

function resolver(spec) {
  const is30 = spec.openapi?.startsWith("3.0.") ?? false;
  function resolve(value, schema = false) {
    const seen = new Set();
    while (value?.$ref) {
      const { $ref } = value;
      // Only local JSON Pointers. In 3.1, validation siblings of a schema
      // $ref are an intersection; don't silently drop their constraints.
      if (!$ref.startsWith("#/") || seen.has($ref) ||
        (schema && !is30 && Object.keys(value).some(key => key !== "$ref" && !annotations.has(key)))) {
        return undefined;
      }
      seen.add($ref);
      value = decodeURIComponent($ref.slice(2)).split("/").reduce((node, key) => {
        const name = key.replaceAll("~1", "/").replaceAll("~0", "~");
        return node != null && Object.hasOwn(node, name) ? node[name] : undefined;
      }, spec);
    }
    return value;
  }
  return { resolve, is30 };
}

function parameters(resolve, path, operation) {
  const result = new Map();
  for (const raw of [...(path.parameters ?? []), ...(operation.parameters ?? [])]) {
    const parameter = resolve(raw);
    if (!parameter) return undefined;
    const name = parameter.in === "header" ? parameter.name.toLowerCase() : parameter.name;
    if (parameter.in === "header" && ["accept", "content-type", "authorization"].includes(name)) continue;
    result.set(`${parameter.in} ${name}`, parameter);
  }
  return result;
}

function authAlternatives(spec, resolve, operation) {
  const security = operation.security ?? spec.security;
  return security?.length ? security.map(alternative =>
    Object.entries(alternative).map(([name, scopes]) => {
      const scheme = resolve(spec.components?.securitySchemes?.[name]);
      // A component label or bearerFormat change does not change the credential on the wire.
      const identity = scheme?.type === "apiKey"
        ? ["apiKey", scheme.in, scheme.in === "header" ? scheme.name.toLowerCase() : scheme.name]
        : scheme?.type === "http"
          ? ["http", scheme.scheme.toLowerCase()]
          : [scheme?.type, name];
      return { identity, scopes };
    })) : [[]];
}

function preservesAuth(before, after) {
  // OR between alternatives, AND between schemes/scopes within one alternative.
  return before.every(old => after.some(candidate => candidate.every(({ identity, scopes }) =>
    old.some(credential => isDeepStrictEqual(credential.identity, identity) &&
      scopes.every(scope => credential.scopes.includes(scope))))));
}

const jsonTypes = ["null", "boolean", "object", "array", "string", "integer", "number"];
function typeOf(value) {
  return value === null ? "null" : Array.isArray(value) ? "array" :
    Number.isInteger(value) ? "integer" : typeof value;
}
const allows = (types, type) => types.includes(type) || (type === "integer" && types.includes("number"));
const composed = schema => [
  "anyOf", "oneOf", "allOf", "not", "if", "$dynamicRef", "$recursiveRef", "$anchor", "$id",
].some(key => Object.hasOwn(schema, key));

function domain(schema, is30) {
  const types = schema.type === undefined ? jsonTypes :
    [...[schema.type].flat(), ...(is30 && schema.nullable === true ? ["null"] : [])];
  const values = (Object.hasOwn(schema, "const") ? [schema.const] : schema.enum)
    ?.filter(value => allows(types, typeOf(value)));
  return { types: values ? values.map(typeOf) : types, values };
}

function plainTypeUnion(schema, resolve) {
  if (!schema?.anyOf?.length || Object.keys(schema).some(key => key !== "anyOf" && !annotations.has(key))) return schema;
  const branches = schema.anyOf.map(branch => resolve(branch, true));
  if (!branches.every(branch => branch?.type &&
    Object.keys(branch).every(key => key === "type" || annotations.has(key)))) return schema;
  return { type: branches.flatMap(branch => branch.type) };
}

// Recognize the common, disjoint tagged union without assuming that arbitrary
// oneOf/anyOf branches can be paired by index or compared independently.
function taggedUnion(before, after, sides) {
  const branches = [before, after].map((schema, index) => {
    const kind = schema.anyOf ? "anyOf" : schema.oneOf ? "oneOf" : null;
    if (!kind || Object.keys(schema).some(key => key !== kind && !annotations.has(key) && key !== "discriminator")) return;
    return schema[kind].map(branch => sides[index].resolve(branch, true));
  });
  if (!branches.every(group => group?.length && group.every(branch =>
    branch?.type === "object" && !branch.nullable && !composed(branch)))) return;
  for (const key of branches[0][0].required ?? []) {
    const maps = branches.map((group, index) => {
      const tagged = new Map();
      for (const branch of group) {
        const property = branch.properties?.[key];
        const tag = sides[index].resolve(property, true);
        if (property?.readOnly || property?.writeOnly) return;
        if (!branch.required?.includes(key) || !tag || composed(tag) || tag.readOnly || tag.writeOnly) return;
        const values = domain(tag, sides[index].is30).values;
        if (values?.length !== 1 || !["string", "boolean"].includes(typeof values[0])) return;
        if (tagged.has(values[0])) return;
        tagged.set(values[0], branch);
      }
      return tagged;
    });
    if (maps.every(Boolean)) return maps;
  }
}

function compareSchema(before, after, sides, request, where, report, active = new Map()) {
  if (before === after && typeof before !== "object") return;
  const [old, next] = [before, after].map((schema, index) => {
    const { resolve } = sides[index];
    return plainTypeUnion(resolve(schema, true), resolve);
  });
  if (old === undefined || next === undefined || active.get(old)?.has(next)) return;
  const pairs = active.get(old) ?? new Set();
  active.set(old, pairs);
  pairs.add(next);
  const compare = (left, right, context) =>
    compareSchema(left, right, sides, request, context, report, active);
  const [offered, accepted] = request ? [old, next] : [next, old];
  const [offeredSide, acceptedSide] = request ? sides : [sides[1], sides[0]];
  try {
    if (offered === false || accepted === true) return;
    if (accepted === false) {
      if (!composed(offered)) report(`${where}: ${request ? "request schema rejects all values" : "success response now permits values"}`);
      return;
    }
    if (offered === true) {
      compare(request ? {} : old, request ? next : {}, where);
      return;
    }
    if (composed(old) || composed(next)) {
      const tagged = taggedUnion(old, next, sides);
      if (!tagged) return;
      const [oldBranches, nextBranches] = tagged;
      for (const [tag, branch] of (request ? oldBranches : nextBranches)) {
        const context = `${where} variant ${JSON.stringify(tag)}`;
        if (!(request ? nextBranches : oldBranches).has(tag)) {
          report(`${context}: ${request ? "request variant removed" : "new success response variant"}`);
        } else {
          compare(oldBranches.get(tag), nextBranches.get(tag), context);
        }
      }
      return;
    }
    const source = domain(offered, offeredSide.is30);
    const target = domain(accepted, acceptedSide.is30);
    if (source.types.some(type => !allows(target.types, type))) {
      report(`${where}: ${request ? "request type narrowed" : "success response type widened or changed"}`);
      return;
    }
    if (target.values && (!source.values ||
      source.values.some(value => !target.values.some(allowed => isDeepStrictEqual(value, allowed))))) {
      report(`${where}: ${request ? "request values narrowed" : "success response values widened or changed"}`);
      return;
    }
    const direction = request ? "readOnly" : "writeOnly";
    const visible = (property, resolve) => !property?.[direction] && !resolve(property, true)?.[direction];
    const required = (raw, resolve) => (raw.required ?? []).filter(name => visible(raw.properties?.[name], resolve));
    if (source.types.includes("object")) {
      const sourceRequired = required(offered, offeredSide.resolve);
      for (const name of required(accepted, acceptedSide.resolve)) {
        if (!sourceRequired.includes(name)) {
          report(`${where}.${name}: ${request ? "request field became required" : "success response field no longer guaranteed"}`);
        }
      }
      for (const [name, property] of Object.entries(old.properties ?? {})) {
        if (Object.hasOwn(next.properties ?? {}, name)) {
          const current = next.properties[name];
          if (visible(property, sides[0].resolve) && visible(current, sides[1].resolve)) {
            compare(property, current, `${where}.${name}`);
          }
        }
      }
    }
    if (source.types.includes("array") && !Array.isArray(old.items) && !Array.isArray(next.items)) {
      compare(old.items ?? true, next.items ?? true, `${where}[]`);
    }
  } finally {
    pairs.delete(next);
    if (!pairs.size) active.delete(old);
  }
}

function mediaMatch(content, media) {
  const normalize = value => value.replace(/^[^;]+/, mime => mime.trim().toLowerCase());
  const key = normalize(media);
  const type = key.split("/")[0];
  const range = candidate => [key, `${type}/*`, "*/*"].indexOf(normalize(candidate));
  return Object.keys(content).filter(candidate => range(candidate) >= 0)
    .sort((a, b) => range(a) - range(b))[0];
}

/**
 * Throw with the supported-contract regressions between two parsed OpenAPI documents.
 * The baseline can be null on rollout. This is a conservative structural check, not
 * JSON Schema implication or verification of actual handler behavior. It ignores
 * descriptive/default annotations, bounds/patterns/formats, tuple and open/closed-object
 * rules, and general schema composition. Validate the specs separately.
 */
export function checkCompatibility(previous, current) {
  if (!previous?.paths) return;
  const sides = [resolver(previous), resolver(current)];
  const [resolveOld, resolveNext] = sides.map(side => side.resolve);
  const errors = [];
  for (const [path, rawPath] of Object.entries(previous.paths)) {
    const protectedMethods = path.startsWith("/api/v1/") ? methods : [chatMethods.get(path)].filter(Boolean);
    if (!protectedMethods.length) continue;
    const oldPath = resolveOld(rawPath);
    const rawNextPath = current.paths?.[path];
    const newPath = resolveNext(rawNextPath);
    if (rawNextPath && !newPath) continue;
    for (const method of protectedMethods) {
      const old = oldPath?.[method];
      if (!verified(old)) continue;
      const next = newPath?.[method];
      const report = issue => errors.push(`${method.toUpperCase()} ${path}: ${issue}`);
      if (!verified(next)) {
        report(next ? "verified contract removed" : "operation removed");
        continue;
      }

      if (!preservesAuth(authAlternatives(previous, resolveOld, old), authAlternatives(current, resolveNext, next))) {
        report("authentication is stricter or changed");
      }
      const oldParameters = parameters(resolveOld, oldPath, old);
      if (oldParameters) {
        for (const [name, parameter] of parameters(resolveNext, newPath, next) ?? []) {
          const prior = oldParameters.get(name);
          if (parameter.required && !prior?.required) report(`${name}: parameter became required`);
          if (prior?.content && parameter.content) compareContent(prior, parameter, true, name);
          else if (prior && !prior.content && !parameter.content) {
            compareSchema(prior.schema ?? true, parameter.schema ?? true, sides, true, name, report);
          }
        }
      }

      function compareContent(before, after, request, where) {
        const oldContent = before?.content ?? {};
        const newContent = after?.content ?? {};
        const mediaTypes = new Set(Object.keys(oldContent));
        // A newly explicit media type can override a declared wildcard schema.
        for (const media of Object.keys(newContent)) if (mediaMatch(oldContent, media)) mediaTypes.add(media);
        for (const media of mediaTypes) {
          const prior = mediaMatch(oldContent, media);
          const next = mediaMatch(newContent, media);
          if (!next) report(`${where}: media type ${media} removed`);
          else compareSchema(oldContent[prior].schema ?? true, newContent[next].schema ?? true, sides, request, `${where} ${media}`, report);
        }
      }
      const oldBody = resolveOld(old.requestBody);
      const newBody = resolveNext(next.requestBody);
      if (!old.requestBody || oldBody) {
        if (newBody?.required && !oldBody?.required) report("request body became required");
        if (!next.requestBody || newBody) compareContent(oldBody, newBody, true, "request body");
      }

      const oldResponses = old.responses ?? {};
      const newResponses = next.responses ?? {};
      // Include new overrides of a previously documented 2XX range.
      const statuses = new Set(Object.keys(oldResponses).filter(success));
      if (oldResponses["2XX"]) Object.keys(newResponses).filter(success).forEach(code => statuses.add(code));
      for (const status of statuses) {
        const before = resolveOld(oldResponses[status] ?? oldResponses["2XX"]);
        const rawAfter = newResponses[status] ?? newResponses["2XX"];
        const after = resolveNext(rawAfter);
        if (!rawAfter) report(`success response ${status} removed`);
        else if (after) compareContent(before, after, false, `success response ${status}`);
      }
    }
  }
  if (errors.length) throw new Error(`Breaking Pearl API contract changes:\n${errors.join("\n")}`);
}
