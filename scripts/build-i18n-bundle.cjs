#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

function readJson(filePath){
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function buildData(rootDirectory){
  const root = path.resolve(rootDirectory);
  const registry = readJson(path.join(root, "i18n", "locales.json"));
  const contract = readJson(path.join(root, "i18n", "catalog-contract.json"));
  const localeTags = Object.values(registry.locales)
    .filter(locale=>Object.values(locale.enabled).some(Boolean))
    .map(locale=>locale.tag);
  const catalogNamespaces = Object.entries(contract.namespaces)
    .filter(([_namespace, entry])=>entry.legal !== true)
    .map(([namespace])=>namespace);
  const catalogs = {};
  for(const locale of localeTags){
    catalogs[locale] = {};
    for(const namespace of catalogNamespaces){
      const registeredPath = registry.locales[locale].catalogs[namespace];
      if(!registeredPath) continue;
      catalogs[locale][namespace] = readJson(path.resolve(root, "i18n", registeredPath));
    }
  }
  return {
    schemaVersion:1,
    release:contract.release,
    defaultLocale:registry.defaultLocale,
    aliases:registry.aliases,
    locales:localeTags,
    localeMeta:Object.fromEntries(localeTags.map(locale=>[
      locale,
      {
        autonym:registry.locales[locale].autonym,
        direction:registry.locales[locale].direction,
        enabled:{...registry.locales[locale].enabled}
      }
    ])),
    bundles:contract.bundles,
    requiredKeys:Object.fromEntries(catalogNamespaces.map(namespace=>[
      namespace,
      contract.namespaces[namespace].requiredKeys
    ])),
    concepts:readJson(path.join(root, "i18n", "terms", "concepts.json")),
    catalogs
  };
}

function renderBundle(data){
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return `"use strict";\n\n(function(root, factory){\n  const data = factory();\n  if(typeof module === "object" && module.exports) module.exports = data;\n  else root.RoadlineCatalogData = data;\n})(typeof globalThis !== "undefined" ? globalThis : this, function(){\n  return Object.freeze(${json});\n});\n`;
}

function expectedBundle(rootDirectory){
  return renderBundle(buildData(rootDirectory));
}

function verifyBundle(rootDirectory){
  const root = path.resolve(rootDirectory);
  const output = path.join(root, "i18n", "catalog-bundles.js");
  return fs.existsSync(output) && fs.readFileSync(output, "utf8") === expectedBundle(root);
}

if(require.main === module){
  const root = path.resolve(__dirname, "..");
  const output = path.join(root, "i18n", "catalog-bundles.js");
  if(process.argv.includes("--check")){
    if(!verifyBundle(root)){
      process.stderr.write("i18n catalog bundle is stale; run node scripts/build-i18n-bundle.cjs\n");
      process.exitCode = 1;
    }else{
      process.stdout.write("i18n catalog bundle is current.\n");
    }
  }else{
    fs.writeFileSync(output, expectedBundle(root), "utf8");
    process.stdout.write(`Wrote ${path.relative(root, output)}.\n`);
  }
}

module.exports = {buildData, expectedBundle, renderBundle, verifyBundle};
