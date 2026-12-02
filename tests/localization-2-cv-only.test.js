"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const bundled = require("../i18n/catalog-bundles.js");
const {createBridge} = require("../i18n/catalog-bridge.js");
const format = require("../i18n/format.js");
const model = require("../cv/cv-model.js");
const lifecycle = require("../cv/cv-state.js");
const output = require("../cv/cv-output.js");
const profiles = JSON.parse(fs.readFileSync(path.join(root, "tests", "fixtures", "localization-2", "profiles.json"), "utf8"));

function clone(value){ return JSON.parse(JSON.stringify(value)); }

function syntheticData(){
  const data = clone(bundled);
  data.locales.push("fr");
  data.localeMeta.fr = {
    autonym:"Test CV only",
    direction:"ltr",
    enabled:{ui:false, cv:true, public:false}
  };
  data.catalogs.fr = {
    common:clone(data.catalogs.en.common),
    cv:clone(data.catalogs.en.cv),
    terms:clone(data.catalogs.en.terms)
  };
  data.catalogs.fr.common.qualifications = "[CV-ONLY] Qualifications";
  data.catalogs.fr.common.contact = "[CV-ONLY] Contact";
  data.catalogs.fr.cv.copyCv = "[CV-ONLY] Copy CV";
  data.catalogs.fr.cv.recipientRow = "[CV-ONLY] Recipient";
  data.catalogs.fr.terms["status.valid"] = "[CV-ONLY] Valid";
  return data;
}

function cvProjector(bridge){
  return output.createProjector({
    model,
    format,
    message:(locale,key)=>bridge.message(locale,key,"cv"),
    term:(locale,group,code)=>bridge.term(locale,group,code,"cv")
  });
}

test("a synthetic CV-only locale reaches only the addressed-CV selector and package", ()=>{
  const bridge = createBridge(syntheticData());
  assert.equal(bridge.availableLocales("cv").some(entry=>entry.locale === "fr"), true);
  assert.equal(bridge.availableLocales("ui").some(entry=>entry.locale === "fr"), false);
  assert.equal(bridge.availableLocales("public").some(entry=>entry.locale === "fr"), false);
  assert.equal(bridge.locale("fr-FR", "cv"), "fr");
  assert.equal(bridge.locale("fr-FR", "ui"), "en");
  assert.equal(bridge.locale("fr-FR", "public"), "en");
  assert.equal(bridge.message("fr", "copyCv", "cv"), "[CV-ONLY] Copy CV");
  assert.equal(bridge.message("fr", "heroTitle", "ui"), bundled.catalogs.en.common.heroTitle);
  assert.equal(bridge.message("fr", "publicPreview", "public"), bundled.catalogs.en.public.publicPreview);
  assert.equal(bridge.term("fr", "status", "valid", "cv"), "[CV-ONLY] Valid");
});

test("an incomplete CV-only package rolls back atomically without mixed strings", ()=>{
  const data = syntheticData();
  delete data.catalogs.fr.terms["status.valid"];
  const bridge = createBridge(data);
  assert.equal(bridge.isReady("fr", "cv"), false);
  assert.equal(bridge.locale("fr", "cv"), "en");
  assert.equal(bridge.message("fr", "qualifications", "cv"), bundled.catalogs.en.common.qualifications);
  assert.equal(bridge.message("fr", "copyCv", "cv"), bundled.catalogs.en.cv.copyCv);
  assert.equal(bridge.term("fr", "status", "valid", "cv"), bundled.catalogs.en.terms["status.valid"]);
});

test("CV-only settings survive storage, render/copy both modes and roll back when disabled", ()=>{
  const bridge = createBridge(syntheticData());
  const source = clone(profiles.validAddressedCv);
  source.privateIdentity.cvName = "Марія O\u0308stergård";
  source.privateIdentity.contact = {
    type:"email",
    value:"cv-only.fixture@example.invalid",
    bestTime:"08:00–12:00 CET"
  };
  const protectedFacts = model.sanitizeProfile(source);
  let profile = model.patchAddressedCVSettings(source, "short", {
    locale:"fr",
    recipient:"Перевізник O\u0308resund",
    sections:["qualifications", "experience", "languages"]
  });
  profile = model.patchAddressedCVSettings(profile, "detailed", {
    locale:"fr",
    recipient:"Transport Fixture",
    sections:["qualifications", "experience", "languages", "preferences", "history", "contact"]
  });

  const storage = new Map();
  const adapter = {
    getItem:key=>storage.has(key) ? storage.get(key) : null,
    setItem:(key,value)=>storage.set(key,value),
    removeItem:key=>storage.delete(key)
  };
  assert.equal(lifecycle.safeSet(adapter, lifecycle.KEYS.profile, JSON.stringify(profile)), true);
  const reopened = model.sanitizeProfile(JSON.parse(lifecycle.safeGet(adapter, lifecycle.KEYS.profile)));
  assert.equal(model.getAddressedCVSettings(reopened, "short").locale, "fr");
  assert.equal(model.getAddressedCVSettings(reopened, "detailed").locale, "fr");

  const projector = cvProjector(bridge);
  const short = projector.addressedProjection(reopened, {mode:"short", locale:bridge.locale("fr", "cv"), generatedDate:"2026-12-02"});
  const detailed = projector.addressedProjection(reopened, {mode:"detailed", locale:bridge.locale("fr", "cv"), generatedDate:"2026-12-02"});
  const shortText = output.projectionText(short);
  const detailedText = output.projectionText(detailed);
  assert.equal(short.sections.some(section=>section.id === "contact"), false);
  assert.equal(detailed.sections.some(section=>section.id === "contact"), true);
  assert.match(shortText, /Перевізник O\u0308resund/u);
  assert.match(shortText, /Марія O\u0308stergård/u);
  assert.doesNotMatch(shortText, /cv-only\.fixture@example\.invalid/);
  assert.match(detailedText, /cv-only\.fixture@example\.invalid/);
  assert.match(detailedText, /\[CV-ONLY\] Recipient/);

  const factsAfterSettings = clone(reopened);
  delete factsAfterSettings.cvVariants;
  const factsBeforeSettings = clone(protectedFacts);
  delete factsBeforeSettings.cvVariants;
  assert.deepEqual(factsAfterSettings, factsBeforeSettings);

  const disabled = syntheticData();
  disabled.localeMeta.fr.enabled.cv = false;
  const disabledBridge = createBridge(disabled);
  assert.equal(disabledBridge.locale(model.getAddressedCVSettings(reopened, "short").locale, "cv"), "en");
  assert.equal(model.getAddressedCVSettings(reopened, "short").locale, "fr", "rollback does not overwrite the preference");
  assert.equal(createBridge(syntheticData()).locale(model.getAddressedCVSettings(reopened, "short").locale, "cv"), "fr");
});

test("CV-only locale cannot alter public privacy, URLs or A4 print readiness", ()=>{
  const bridge = createBridge(syntheticData());
  const profile = clone(profiles.validAddressedCv);
  profile.privateIdentity.cvName = "Private Fixture";
  profile.privateIdentity.contact.value = "private@example.invalid";
  profile.experience.employmentHistory[0].employer = "Private Carrier";
  profile.cvVariants.short.locale = "fr";
  const dto = model.buildPublicProfile(profile, {today:"2026-12-02"});
  const encoded = model.encodePublicProfile(dto);
  assert.equal(encoded.includes("private@example.invalid"), false);
  assert.equal(encoded.includes("Private Carrier"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(dto, "cvVariants"), false);
  assert.equal(bridge.locale("fr", "public"), "en");

  const publicProjector = output.createProjector({
    model,
    format,
    message:(locale,key)=>bridge.message(locale,key,"public"),
    term:(locale,group,code)=>bridge.term(locale,group,code,"public")
  });
  const publicText = output.projectionText(publicProjector.publicProjection(dto, bridge.locale("fr", "public"), {today:"2026-12-02"}));
  assert.doesNotMatch(publicText, /\[CV-ONLY\]|private@example\.invalid|Private Carrier/);

  const css = fs.readFileSync(path.join(root, "cv", "cv.css"), "utf8");
  const app = fs.readFileSync(path.join(root, "cv", "cv.js"), "utf8");
  assert.match(css, /@page\s*\{\s*size:A4;/);
  assert.match(css, /#cvDocument\.short \.document-sections\s*\{[^}]*grid-template-columns:1fr 1fr/s);
  assert.match(css, /#cvDocument\.detailed \.document-sections\s*\{[^}]*display:block/s);
  assert.match(app, /await preparePrintDocument\(\)[\s\S]*window\.print\(\)/);
});

test("production data still excludes German from every surface", ()=>{
  const registry = JSON.parse(fs.readFileSync(path.join(root, "i18n", "locales.json"), "utf8"));
  const bridge = createBridge(clone(bundled));
  assert.deepEqual(registry.locales.de.enabled, {ui:false, cv:false, public:false});
  assert.equal(bundled.locales.includes("de"), false);
  for(const surface of ["ui", "cv", "public"]){
    assert.equal(bridge.isReady("de", surface), false);
    assert.equal(bridge.availableLocales(surface).some(entry=>entry.locale === "de"), false);
  }
});
