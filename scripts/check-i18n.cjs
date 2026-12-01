#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const bundleBuilder = require("./build-i18n-bundle.cjs");

const PLACEHOLDER = /\{([A-Za-z][A-Za-z0-9_]*)\}/g;
const HTML_TEMPLATE = /<\/?[A-Za-z][^>]*>/;

function validationError(message){
  const error = new Error(message);
  error.name = "I18nValidationError";
  return error;
}

function isPlainObject(value){
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function scanStrictJson(text, label){
  let index = 0;

  function fail(message){
    throw validationError(`${label}:${index + 1}: ${message}`);
  }

  function whitespace(){
    while(/[\t\n\r ]/.test(text[index] || "")) index += 1;
  }

  function string(){
    if(text[index] !== '"') fail("expected a JSON string");
    const start = index;
    index += 1;
    while(index < text.length){
      const character = text[index];
      if(character === '"'){
        index += 1;
        const token = text.slice(start, index);
        try{
          return JSON.parse(token);
        }catch(error){
          fail(`invalid JSON string (${error.message})`);
        }
      }
      if(character === "\\"){
        index += 2;
        continue;
      }
      if(character.charCodeAt(0) < 0x20) fail("unescaped control character in string");
      index += 1;
    }
    fail("unterminated JSON string");
  }

  function value(){
    whitespace();
    const character = text[index];
    if(character === "{") return object();
    if(character === "[") return array();
    if(character === '"'){
      string();
      return;
    }
    for(const literal of ["true", "false", "null"]){
      if(text.startsWith(literal, index)){
        index += literal.length;
        return;
      }
    }
    const number = text.slice(index).match(/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/);
    if(number){
      index += number[0].length;
      return;
    }
    fail("invalid JSON value");
  }

  function object(){
    index += 1;
    whitespace();
    const keys = new Set();
    if(text[index] === "}"){
      index += 1;
      return;
    }
    while(index < text.length){
      const key = string();
      if(keys.has(key)) fail(`duplicate object key ${JSON.stringify(key)}`);
      keys.add(key);
      whitespace();
      if(text[index] !== ":") fail("expected ':' after object key");
      index += 1;
      value();
      whitespace();
      if(text[index] === "}"){
        index += 1;
        return;
      }
      if(text[index] !== ",") fail("expected ',' or '}' in object");
      index += 1;
      whitespace();
    }
    fail("unterminated object");
  }

  function array(){
    index += 1;
    whitespace();
    if(text[index] === "]"){
      index += 1;
      return;
    }
    while(index < text.length){
      value();
      whitespace();
      if(text[index] === "]"){
        index += 1;
        return;
      }
      if(text[index] !== ",") fail("expected ',' or ']' in array");
      index += 1;
    }
    fail("unterminated array");
  }

  whitespace();
  value();
  whitespace();
  if(index !== text.length) fail("unexpected trailing content");
}

function readStrictJson(filePath){
  const bytes = fs.readFileSync(filePath);
  if(bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf){
    throw validationError(`${filePath}: UTF-8 BOM is not allowed`);
  }
  let text;
  try{
    text = new TextDecoder("utf-8", {fatal:true}).decode(bytes);
  }catch(error){
    throw validationError(`${filePath}: malformed UTF-8 (${error.message})`);
  }
  scanStrictJson(text, filePath);
  try{
    return JSON.parse(text);
  }catch(error){
    throw validationError(`${filePath}: invalid JSON (${error.message})`);
  }
}

function canonicalLocale(tag, label){
  if(typeof tag !== "string" || !tag) throw validationError(`${label} must be a non-empty locale tag`);
  try{
    const values = Intl.getCanonicalLocales(tag);
    if(values.length !== 1) throw new RangeError("expected one locale");
    return values[0];
  }catch(error){
    throw validationError(`${label} is not a valid locale tag: ${tag}`);
  }
}

function uniqueStrings(value, label){
  if(!Array.isArray(value) || value.some(item=>typeof item !== "string" || !item)){
    throw validationError(`${label} must be an array of non-empty strings`);
  }
  if(new Set(value).size !== value.length) throw validationError(`${label} contains duplicates`);
  return value;
}

function validateContract(contract, registry){
  if(!isPlainObject(contract) || contract.schemaVersion !== 1) throw validationError("catalog contract schemaVersion must be 1");
  if(typeof contract.release !== "string" || !contract.release) throw validationError("catalog contract release is required");
  if(contract.defaultLocale !== registry.defaultLocale) throw validationError("registry and contract defaultLocale values must match");
  if(!isPlainObject(contract.catalogPolicy) || typeof contract.catalogPolicy.required !== "boolean"){
    throw validationError("catalogPolicy.required must be a boolean");
  }
  uniqueStrings(contract.catalogPolicy.requiredNamespaces, "catalogPolicy.requiredNamespaces");
  if(typeof contract.catalogPolicy.transition !== "string" || !contract.catalogPolicy.transition.trim()){
    throw validationError("catalogPolicy.transition must document the missing-catalog policy");
  }
  if(!isPlainObject(contract.namespaces) || Object.keys(contract.namespaces).length === 0){
    throw validationError("catalog contract must define namespaces");
  }

  for(const [name, namespace] of Object.entries(contract.namespaces)){
    if(!/^[a-z][a-z0-9-]*$/.test(name)) throw validationError(`invalid namespace name: ${name}`);
    if(!isPlainObject(namespace)) throw validationError(`namespace ${name} must be an object`);
    const surfaces = uniqueStrings(namespace.surfaces, `namespace ${name}.surfaces`);
    for(const surface of surfaces){
      if(!registry.surfaces.includes(surface)) throw validationError(`namespace ${name} has unknown surface ${surface}`);
    }
    if(namespace.approvedLocales !== undefined){
      const approvedLocales = uniqueStrings(namespace.approvedLocales, `namespace ${name}.approvedLocales`);
      if(approvedLocales.length === 0) throw validationError(`namespace ${name}.approvedLocales cannot be empty`);
      for(const locale of approvedLocales){
        const localeEntry = registry.locales[locale];
        if(!localeEntry) throw validationError(`namespace ${name} approves unknown locale ${locale}`);
        if(!surfaces.some(surface=>localeEntry.enabled && localeEntry.enabled[surface] === true)){
          throw validationError(`namespace ${name} approves locale ${locale} without an enabled surface`);
        }
      }
    }
    uniqueStrings(namespace.requiredKeys, `namespace ${name}.requiredKeys`);
    if(!isPlainObject(namespace.placeholders)) throw validationError(`namespace ${name}.placeholders must be an object`);
    const requiredKeySet = new Set(namespace.requiredKeys);
    if(Object.keys(namespace.placeholders).length !== requiredKeySet.size ||
      Object.keys(namespace.placeholders).some(key=>!requiredKeySet.has(key))){
      throw validationError(`namespace ${name}.placeholders must list every and only required key`);
    }
    for(const [key, placeholders] of Object.entries(namespace.placeholders)){
      if(!key) throw validationError(`namespace ${name} has an empty message key`);
      uniqueStrings(placeholders, `namespace ${name}.placeholders.${key}`);
      for(const placeholder of placeholders){
        if(!/^[A-Za-z][A-Za-z0-9_]*$/.test(placeholder)){
          throw validationError(`namespace ${name} has invalid placeholder ${placeholder}`);
        }
      }
    }
    if(typeof namespace.legal !== "boolean") throw validationError(`namespace ${name}.legal must be a boolean`);
    if(namespace.legal && surfaces.length > 0) throw validationError(`legal namespace ${name} cannot be enabled on a general surface`);
  }
  for(const namespace of contract.catalogPolicy.requiredNamespaces){
    if(!contract.namespaces[namespace] || contract.namespaces[namespace].legal){
      throw validationError(`catalogPolicy requires unknown or legal namespace ${namespace}`);
    }
  }

  if(!isPlainObject(contract.bundles)) throw validationError("catalog contract must define surface bundles");
  for(const requiredSurface of ["ui", "cv", "public"]){
    if(!Array.isArray(contract.bundles[requiredSurface])){
      throw validationError(`catalog contract must define the ${requiredSurface} bundle`);
    }
  }
  for(const [surface, namespaces] of Object.entries(contract.bundles)){
    if(!registry.surfaces.includes(surface)) throw validationError(`catalog bundle has unknown surface ${surface}`);
    uniqueStrings(namespaces, `bundle ${surface}`);
    if(namespaces.length === 0) throw validationError(`bundle ${surface} cannot be empty`);
    for(const namespaceName of namespaces){
      const namespace = contract.namespaces[namespaceName];
      if(!namespace) throw validationError(`bundle ${surface} has unknown namespace ${namespaceName}`);
      if(namespace.legal) throw validationError(`bundle ${surface} cannot include legal namespace ${namespaceName}`);
      if(!namespace.surfaces.includes(surface)){
        throw validationError(`namespace ${namespaceName} is not allowed in the ${surface} bundle`);
      }
    }
  }

  const policy = contract.legalPolicy;
  if(!isPlainObject(policy) || typeof policy.enabled !== "boolean" || !Array.isArray(policy.approvals)){
    throw validationError("legalPolicy must contain enabled and approvals");
  }
  const approvalKeys = new Set();
  for(const approval of policy.approvals){
    if(!isPlainObject(approval) || typeof approval.enabled !== "boolean") throw validationError("every legal approval must contain enabled");
    if(!registry.locales[approval.locale] || approval.locale !== registry.locales[approval.locale].tag){
      throw validationError(`legal approval has unknown locale ${approval.locale}`);
    }
    if(!/^[A-Z]{2}(?:-[A-Z0-9]{1,8})*$/.test(approval.jurisdiction || "")){
      throw validationError(`legal approval has invalid jurisdiction ${approval.jurisdiction}`);
    }
    if(!/^\d{4}-\d{2}-\d{2}(?:\.\d+)?$/.test(approval.revision || "")){
      throw validationError(`legal approval has invalid revision ${approval.revision}`);
    }
    if(!policy.enabled && approval.enabled) throw validationError("a legal approval cannot be enabled while legalPolicy is disabled");
    const key = `${approval.locale}|${approval.jurisdiction}|${approval.revision}`;
    if(approvalKeys.has(key)) throw validationError(`duplicate legal approval ${key}`);
    approvalKeys.add(key);
  }
}

function safeCatalogPath(root, registeredPath, label){
  if(typeof registeredPath !== "string" || !registeredPath.startsWith("./") || registeredPath.includes("\\")){
    throw validationError(`${label} must be a fixed ./ relative path`);
  }
  let decoded;
  try{
    decoded = decodeURIComponent(registeredPath);
  }catch(_error){
    throw validationError(`${label} contains invalid URL encoding`);
  }
  if(decoded.split("/").includes("..") || /[?#]/.test(registeredPath)) throw validationError(`${label} contains unsafe path input`);
  const url = new URL(registeredPath, "https://roadline.invalid/i18n/");
  if(url.origin !== "https://roadline.invalid" || !url.pathname.startsWith("/i18n/catalogs/") || !url.pathname.endsWith(".json")){
    throw validationError(`${label} must stay under i18n/catalogs and end in .json`);
  }
  const absolute = path.resolve(root, "i18n", registeredPath);
  const catalogRoot = path.resolve(root, "i18n", "catalogs");
  if(absolute !== catalogRoot && !absolute.startsWith(`${catalogRoot}${path.sep}`)) throw validationError(`${label} escapes i18n/catalogs`);
  return absolute;
}

function validateRegistry(registry, contract, root){
  if(!isPlainObject(registry) || registry.schemaVersion !== 1) throw validationError("locale registry schemaVersion must be 1");
  const surfaces = uniqueStrings(registry.surfaces, "registry.surfaces");
  if(!isPlainObject(registry.aliases)) throw validationError("registry.aliases must be an object");
  if(!isPlainObject(registry.locales) || Object.keys(registry.locales).length === 0) throw validationError("registry.locales must be an object");
  if(registry.defaultLocale !== "en") throw validationError("registry.defaultLocale must remain en");
  if(!registry.locales[registry.defaultLocale]) throw validationError("registry.defaultLocale must identify a registered locale");

  const catalogCodes = new Set();
  const registeredCatalogs = new Map();
  for(const [key, locale] of Object.entries(registry.locales)){
    if(!isPlainObject(locale)) throw validationError(`locale ${key} must be an object`);
    const canonical = canonicalLocale(locale.tag, `locale ${key}.tag`);
    if(canonical !== locale.tag || key !== locale.tag) throw validationError(`locale ${key} must use its canonical tag as the registry key`);
    if(typeof locale.autonym !== "string" || !locale.autonym.trim()) throw validationError(`locale ${key}.autonym is required`);
    if(!["ltr", "rtl"].includes(locale.direction)) throw validationError(`locale ${key}.direction must be ltr or rtl`);
    canonicalLocale(locale.formatLocale, `locale ${key}.formatLocale`);
    if(typeof locale.catalog !== "string" || !/^[a-z][a-z0-9-]*$/.test(locale.catalog)){
      throw validationError(`locale ${key}.catalog is invalid`);
    }
    if(catalogCodes.has(locale.catalog)) throw validationError(`duplicate catalog code ${locale.catalog}`);
    catalogCodes.add(locale.catalog);
    if(!isPlainObject(locale.enabled)) throw validationError(`locale ${key}.enabled must be an object`);
    if(Object.keys(locale.enabled).sort().join("|") !== [...surfaces].sort().join("|")){
      throw validationError(`locale ${key}.enabled must list every and only registered surface`);
    }
    for(const surface of surfaces){
      if(typeof locale.enabled[surface] !== "boolean") throw validationError(`locale ${key}.enabled.${surface} must be a boolean`);
    }
    if(!isPlainObject(locale.catalogs)) throw validationError(`locale ${key}.catalogs must be an object`);
    for(const [namespace, catalogPath] of Object.entries(locale.catalogs)){
      if(!contract.namespaces[namespace]) throw validationError(`locale ${key} registers unknown namespace ${namespace}`);
      const absolute = safeCatalogPath(root, catalogPath, `locale ${key}.catalogs.${namespace}`);
      if(registeredCatalogs.has(absolute)) throw validationError(`catalog path is registered more than once: ${catalogPath}`);
      registeredCatalogs.set(absolute, {locale:key, namespace, catalogPath});
    }
    for(const [namespace, namespaceContract] of Object.entries(contract.namespaces)){
      if(namespaceContract.legal) continue;
      const approved = !Array.isArray(namespaceContract.approvedLocales) || namespaceContract.approvedLocales.includes(key);
      const needed = approved && namespaceContract.surfaces.some(surface=>locale.enabled[surface]);
      if(needed && !locale.catalogs[namespace]) throw validationError(`enabled locale ${key} is missing the ${namespace} catalog path`);
      if(!approved && locale.catalogs[namespace]){
        throw validationError(`locale ${key} registers unapproved ${namespace} catalog path`);
      }
    }
  }

  for(const [alias, target] of Object.entries(registry.aliases)){
    if(alias !== alias.toLowerCase() || !/^[a-z]{2,8}$/.test(alias)) throw validationError(`invalid locale alias ${alias}`);
    if(registry.locales[alias]) throw validationError(`locale alias ${alias} conflicts with a canonical locale`);
    if(!registry.locales[target] || canonicalLocale(target, `alias ${alias}`) !== target){
      throw validationError(`locale alias ${alias} has invalid target ${target}`);
    }
  }
  if(registry.aliases.ua !== "uk") throw validationError("registry must explicitly alias ua/UA input to uk");
  if(registry.locales.de && surfaces.some(surface=>registry.locales.de.enabled[surface])){
    throw validationError("de must remain disabled for every surface");
  }
  return registeredCatalogs;
}

function placeholders(message, label){
  if(typeof message !== "string") throw validationError(`${label} must be a string`);
  if(HTML_TEMPLATE.test(message)) throw validationError(`${label} contains an HTML template`);
  const names = [];
  const seen = new Set();
  for(const match of message.matchAll(PLACEHOLDER)){
    if(!seen.has(match[1])){
      seen.add(match[1]);
      names.push(match[1]);
    }
  }
  if(/[{}]/.test(message.replace(PLACEHOLDER, ""))) throw validationError(`${label} uses unsupported placeholder grammar`);
  return names.sort();
}

function approvalFor(contract, meta){
  if(contract.legalPolicy.enabled !== true) return null;
  return contract.legalPolicy.approvals.find(approval=>
    approval.enabled === true && approval.locale === meta.locale &&
    approval.jurisdiction === meta.jurisdiction && approval.revision === meta.revision
  ) || null;
}

function validateCatalog(catalog, registration, contract, filePath){
  const namespace = contract.namespaces[registration.namespace];
  let messages = catalog;
  if(namespace.legal){
    if(!isPlainObject(catalog) || !isPlainObject(catalog.meta) || !isPlainObject(catalog.messages)){
      throw validationError(`${filePath}: legal catalog must contain meta and messages objects`);
    }
    if(catalog.meta.locale !== registration.locale) throw validationError(`${filePath}: legal catalog locale mismatch`);
    if(!approvalFor(contract, catalog.meta)) throw validationError(`${filePath}: legal locale/jurisdiction/revision is not approved`);
    messages = catalog.messages;
  }
  if(!isPlainObject(messages)) throw validationError(`${filePath}: catalog messages must be an object`);
  for(const key of namespace.requiredKeys){
    if(!Object.prototype.hasOwnProperty.call(messages, key)) throw validationError(`${filePath}: missing required key ${key}`);
  }
  for(const [key, message] of Object.entries(messages)){
    if(!key) throw validationError(`${filePath}: empty message key`);
    if(!namespace.requiredKeys.includes(key)) throw validationError(`${filePath}: unexpected key ${key}`);
    const actual = placeholders(message, `${filePath}:${key}`);
    const expected = [...(namespace.placeholders[key] || [])].sort();
    if(actual.length !== expected.length || actual.some((name, index)=>name !== expected[index])){
      throw validationError(`${filePath}:${key} has missing or extra placeholders (expected ${expected.join(", ") || "none"})`);
    }
  }
}

function validateConcepts(concepts, contract){
  if(!isPlainObject(concepts) || concepts.schemaVersion !== 1 || !isPlainObject(concepts.groups)){
    throw validationError("i18n/terms/concepts.json must define schemaVersion 1 and groups");
  }
  const allIds = new Set();
  for(const [group, entries] of Object.entries(concepts.groups)){
    if(!/^[a-z][A-Za-z0-9]*$/.test(group) || !Array.isArray(entries) || entries.length === 0){
      throw validationError(`concept group ${group} must be a non-empty array`);
    }
    const codes = new Set();
    for(const entry of entries){
      if(!isPlainObject(entry) || typeof entry.code !== "string" || typeof entry.id !== "string" || !entry.id){
        throw validationError(`concept group ${group} has an invalid entry`);
      }
      if(codes.has(entry.code)) throw validationError(`concept group ${group} has duplicate code ${entry.code}`);
      if(allIds.has(entry.id)) throw validationError(`duplicate semantic concept id ${entry.id}`);
      if(!entry.id.startsWith(`${group}.`)) throw validationError(`concept id ${entry.id} must be scoped to ${group}`);
      codes.add(entry.code);
      allIds.add(entry.id);
    }
  }
  const termKeys = new Set(contract.namespaces.terms.requiredKeys);
  if(allIds.size !== termKeys.size || [...allIds].some(id=>!termKeys.has(id))){
    throw validationError("terms contract keys must exactly match semantic concept ids");
  }
  return {groups:Object.keys(concepts.groups).length, concepts:allIds.size};
}

function walkJsonFiles(directory){
  if(!fs.existsSync(directory)) return [];
  const files = [];
  for(const entry of fs.readdirSync(directory, {withFileTypes:true})){
    const absolute = path.join(directory, entry.name);
    if(entry.isDirectory()) files.push(...walkJsonFiles(absolute));
    else if(entry.isFile() && entry.name.endsWith(".json")) files.push(absolute);
  }
  return files;
}

function validateRepository(rootDirectory){
  const root = path.resolve(rootDirectory);
  const registryPath = path.join(root, "i18n", "locales.json");
  const contractPath = path.join(root, "i18n", "catalog-contract.json");
  const registry = readStrictJson(registryPath);
  const contract = readStrictJson(contractPath);
  validateContract(contract, registry);
  const registrations = validateRegistry(registry, contract, root);
  const conceptSummary = validateConcepts(readStrictJson(path.join(root, "i18n", "terms", "concepts.json")), contract);

  const catalogRoot = path.join(root, "i18n", "catalogs");
  const files = walkJsonFiles(catalogRoot);
  for(const filePath of files){
    const registration = registrations.get(path.resolve(filePath));
    if(!registration) throw validationError(`${filePath}: catalog is not registered in locales.json`);
    validateCatalog(readStrictJson(filePath), registration, contract, filePath);
  }
  let missing = 0;
  for(const [filePath, registration] of registrations){
    if(!fs.existsSync(filePath)){
      missing += 1;
      const required = contract.catalogPolicy.required || contract.catalogPolicy.requiredNamespaces.includes(registration.namespace);
      if(required && Object.values(registry.locales[registration.locale].enabled).some(Boolean)){
        throw validationError(`${filePath}: required registered catalog is missing`);
      }
    }
  }
  if(!bundleBuilder.verifyBundle(root)) throw validationError("i18n/catalog-bundles.js is stale or missing");
  return {
    locales:Object.keys(registry.locales).length,
    enabledLocales:Object.values(registry.locales).filter(locale=>Object.values(locale.enabled).some(Boolean)).length,
    registeredCatalogs:registrations.size,
    validatedCatalogs:files.length,
    transitionalMissingCatalogs:missing,
    conceptGroups:conceptSummary.groups,
    concepts:conceptSummary.concepts
  };
}

if(require.main === module){
  try{
    const root = path.resolve(__dirname, "..");
    const summary = validateRepository(root);
    process.stdout.write(
      `i18n validation passed: ${summary.locales} locales, ${summary.enabledLocales} enabled, ` +
      `${summary.validatedCatalogs} catalogs present, ${summary.concepts} concepts in ${summary.conceptGroups} groups, ` +
      `${summary.transitionalMissingCatalogs} future catalogs deferred.\n`
    );
  }catch(error){
    process.stderr.write(`i18n validation failed: ${error.message}\n`);
    process.exitCode = 1;
  }
}

module.exports = {
  readStrictJson,
  scanStrictJson,
  validateContract,
  validateRegistry,
  validateCatalog,
  validateConcepts,
  validateRepository
};
