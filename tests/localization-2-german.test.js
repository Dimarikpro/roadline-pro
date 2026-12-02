"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const registry = readJson("i18n/locales.json");
const contract = readJson("i18n/catalog-contract.json");
const concepts = readJson("i18n/terms/concepts.json");
const common = readJson("i18n/catalogs/de/common.json");
const cv = readJson("i18n/catalogs/de/cv.json");
const terms = readJson("i18n/catalogs/de/terms.json");
const profiles = readJson("tests/fixtures/localization-2/profiles.json");
const format = require("../i18n/format.js");
const runtime = require("../i18n/runtime.js");
const output = require("../cv/cv-output.js");
const bundleBuilder = require("../scripts/build-i18n-bundle.cjs");

function readJson(relative){
  return JSON.parse(fs.readFileSync(path.join(root, relative), "utf8"));
}

function clone(value){
  return JSON.parse(JSON.stringify(value));
}

function sortedKeys(value){
  return Object.keys(value).sort();
}

function message(_locale, key){
  if(Object.prototype.hasOwnProperty.call(common, key)) return common[key];
  if(Object.prototype.hasOwnProperty.call(cv, key)) return cv[key];
  return key;
}

function term(_locale, group, code){
  return terms[`${group}.${code}`] || String(code || "");
}

test("Phase A registers a complete German addressed-CV draft but exposes no German surface", ()=>{
  assert.deepEqual(registry.locales.de.enabled, {ui:false, cv:false, public:false});
  assert.deepEqual(sortedKeys(registry.locales.de.catalogs), ["common", "cv", "terms"]);
  assert.deepEqual(sortedKeys(common), [...contract.namespaces.common.requiredKeys].sort());
  assert.deepEqual(sortedKeys(cv), [...contract.namespaces.cv.requiredKeys].sort());
  assert.deepEqual(sortedKeys(terms), [...contract.namespaces.terms.requiredKeys].sort());
  assert.equal(sortedKeys(terms).length, 121);

  const semanticIds = Object.values(concepts.groups).flat().map(entry=>entry.id).sort();
  assert.deepEqual(sortedKeys(terms), semanticIds);

  const bundle = bundleBuilder.buildData(root);
  assert.deepEqual(bundle.locales, ["ru", "pl", "en", "uk"]);
  assert.equal(Object.prototype.hasOwnProperty.call(bundle.catalogs, "de"), false);
});

test("disabled German preferences fall back without being overwritten", ()=>{
  const stored = runtime.resolveLocaleChoice({
    registry,
    surface:"cv",
    stored:"de-DE",
    navigatorLocales:[]
  });
  assert.deepEqual({
    locale:stored.locale,
    source:stored.source,
    storedPreference:stored.storedPreference,
    preserveStoredPreference:stored.preserveStoredPreference,
    preferenceToStore:stored.preferenceToStore
  }, {
    locale:"en",
    source:"fallback",
    storedPreference:"de-DE",
    preserveStoredPreference:true,
    preferenceToStore:null
  });
  assert.equal(runtime.matchLocale("de-DE", registry, "ui"), null);
  assert.equal(runtime.matchLocale("de-DE", registry, "cv"), null);
  assert.equal(runtime.matchLocale("de-DE", registry, "public"), null);
});

test("German draft projects short and detailed addressed CVs without changing professional facts", ()=>{
  const profile = clone(profiles.validAddressedCv);
  profile.privateIdentity.cvName = "Марія O\u0308stergård";
  profile.privateIdentity.contact = {
    type:"email",
    value:"fixture.driver@example.invalid",
    bestTime:"08:00–12:00 CET"
  };
  profile.cvVariants.short.sections = ["qualifications", "experience", "languages"];
  profile.cvVariants.short.recipient = "Beispiel Spedition GmbH";
  profile.cvVariants.detailed.sections = ["qualifications", "experience", "languages", "preferences", "history", "contact"];
  profile.cvVariants.detailed.recipient = "Personalabteilung — Fernverkehr";
  const before = clone(profile);
  const projector = output.createProjector({model:require("../cv/cv-model.js"), format, message, term});

  const short = projector.addressedProjection(profile, {
    mode:"short",
    locale:"de",
    generatedDate:"2026-12-02",
    today:"2026-12-02"
  });
  const detailed = projector.addressedProjection(profile, {
    mode:"detailed",
    locale:"de",
    generatedDate:"2026-12-02",
    today:"2026-12-02"
  });

  assert.equal(short.locale, "de");
  assert.equal(detailed.locale, "de");
  assert.equal(short.title, `${profile.privateIdentity.cvName} — C+E`);
  assert.equal(short.metadata.some(field=>field.value === "Beispiel Spedition GmbH"), true);
  assert.equal(short.sections.some(section=>section.id === "contact"), false);
  assert.equal(detailed.sections.some(section=>section.id === "contact"), true);
  assert.match(output.projectionText(short), /Führerschein Klasse CE|Klasse CE/);
  assert.match(output.projectionText(detailed), /Mitnahmestapler/);
  assert.match(output.projectionText(detailed), /Марія/);
  assert.notEqual(profile.privateIdentity.cvName, profile.privateIdentity.cvName.normalize("NFC"), "fixture includes decomposed text");
  assert.deepEqual(profile.preferences, before.preferences, "German output does not infer Germany as a work country");
  assert.deepEqual(profile.workingLanguages, before.workingLanguages, "German output does not add German as a working language");
  assert.deepEqual(profile, before, "projection remains side-effect free");
});

test("German draft contains no legal catalog or approval claim", ()=>{
  assert.equal(Object.prototype.hasOwnProperty.call(registry.locales.de.catalogs, "legal"), false);
  assert.equal(contract.legalPolicy.enabled, false);
  assert.deepEqual(contract.legalPolicy.approvals, []);
});
