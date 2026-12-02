"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const data = require("../i18n/catalog-bundles.js");
const {createBridge} = require("../i18n/catalog-bridge.js");

function clone(value){ return JSON.parse(JSON.stringify(value)); }

test("static browser scripts bootstrap the preloaded bridge in declared order", ()=>{
  const context = vm.createContext({Intl});
  context.globalThis = context;
  for(const relative of ["catalog-bundles.js", "catalog-bridge.js"]){
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "i18n", relative), "utf8"), context, {filename:relative});
  }
  assert.equal(context.RoadlineCatalogBridge.locale("UA"), "uk");
  assert.equal(context.RoadlineCatalogBridge.message("pl", "heroTitle"), data.catalogs.pl.common.heroTitle);
  assert.equal(context.RoadlineCatalogBridge.isReady("ru", "cv"), true);
});

test("preloaded bridge switches all four locales synchronously and resolves UA alias", ()=>{
  const bridge = createBridge(clone(data));
  assert.equal(bridge.locale("UA"), "uk");
  assert.equal(bridge.locale("pl-PL"), "pl");
  for(const locale of ["ru", "pl", "en", "uk"]){
    assert.equal(bridge.message(locale, "heroTitle"), data.catalogs[locale].common.heroTitle);
    assert.equal(bridge.message(locale, "copyCv"), data.catalogs[locale].cv.copyCv);
    assert.equal(bridge.message(locale, "publicPreview"), data.catalogs[locale].public.publicPreview);
    assert.equal(bridge.term(locale, "operation", "truck_mounted_forklift"), data.catalogs[locale].terms["operation.truck_mounted_forklift"]);
    assert.equal(bridge.isReady(locale, "cv"), true);
    assert.equal(bridge.isReady(locale, "public"), true);
  }
});

test("one missing CV catalog falls back only the complete CV package", ()=>{
  const incomplete = clone(data);
  delete incomplete.catalogs.pl.cv.copyCv;
  const bridge = createBridge(incomplete);
  assert.equal(bridge.locale("pl", "ui"), "pl");
  assert.equal(bridge.locale("pl", "cv"), "en");
  assert.equal(bridge.locale("pl", "public"), "pl");
  assert.equal(bridge.message("pl", "heroTitle", "ui"), data.catalogs.pl.common.heroTitle);
  assert.equal(bridge.message("pl", "copyCv", "cv"), data.catalogs.en.cv.copyCv);
  assert.equal(bridge.message("pl", "publicPreview", "public"), data.catalogs.pl.public.publicPreview);
  assert.equal(bridge.term("pl", "status", "valid", "cv"), data.catalogs.en.terms["status.valid"]);
  assert.equal(bridge.isReady("pl", "cv"), false);
  assert.equal(bridge.isReady("pl", "ui"), true);
  assert.equal(bridge.isReady("pl", "public"), true);
});

test("professional option codes come only from the semantic concept registry", ()=>{
  const altered = clone(data);
  altered.catalogs.en.terms["equipment.tautliner"] = "Display text changed";
  const bridge = createBridge(altered);
  assert.deepEqual(bridge.codes("equipment"), data.concepts.groups.equipment.map(entry=>entry.code));
  assert.equal(bridge.codes("equipment").includes("Display text changed"), false);
  assert.equal(bridge.term("en", "equipment", "tautliner"), "Display text changed");
  assert.equal(bridge.term("en", "missing", "safe-code"), "safe-code");
});

test("an incomplete EN fallback package fails closed during bootstrap", ()=>{
  const incomplete = clone(data);
  delete incomplete.catalogs.en.terms["status.valid"];
  assert.throws(()=>createBridge(incomplete), /fallback (?:cv|public) catalog package is incomplete/i);
});
