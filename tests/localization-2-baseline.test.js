"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const model = require("../cv/cv-model.js");
const format = require("../i18n/format.js");
const output = require("../cv/cv-output.js");
const catalogData = require("../i18n/catalog-bundles.js");
const catalogs = require("../i18n/catalog-bridge.js").createBridge(catalogData);

const fixtureRoot = path.join(__dirname, "fixtures", "localization-2");
const profiles = JSON.parse(fs.readFileSync(path.join(fixtureRoot, "profiles.json"), "utf8"));
const publicLinks = JSON.parse(fs.readFileSync(path.join(fixtureRoot, "public-links.json"), "utf8"));
const snapshots = JSON.parse(fs.readFileSync(path.join(fixtureRoot, "compatibility.snapshots.json"), "utf8"));
const concepts = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "i18n", "terms", "concepts.json"), "utf8"));
const appSource = fs.readFileSync(path.join(__dirname, "..", "cv", "cv.js"), "utf8");
const stateSource = fs.readFileSync(path.join(__dirname, "..", "cv", "cv-state.js"), "utf8");
const landingSource = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");

function clone(value){
  return JSON.parse(JSON.stringify(value));
}

function migrationSnapshot(profile){
  return {
    schemaVersion:profile.schemaVersion,
    locale:profile.locale,
    privateName:profile.privateIdentity.cvName,
    contactType:profile.privateIdentity.contact.type,
    ceRange:profile.experience.ceRange,
    equipment:profile.experience.equipment,
    routeCountries:profile.preferences.routeCountries,
    routeRegions:profile.preferences.routeRegions,
    rotation:profile.preferences.rotation,
    operations:profile.experience.operations
  };
}

test("Localization 2.0 fixture set is explicit, parseable and anonymized", ()=>{
  assert.equal(profiles.fixtureSet, "localization-2-baseline");
  assert.equal(publicLinks.fixtureSet, "localization-2-public-links");
  for(const name of [
    "v1Draft", "v2SingleLegacyCvVariant", "v2DualCvVariantsEmptySections",
    "validAddressedCv", "incompleteAddressedCvWithValidContact", "longText",
    "publicAvailabilityMonth", "operationsFromPr8"
  ]) assert.ok(profiles[name], `${name} fixture exists`);

  const serialized = JSON.stringify({profiles, publicLinks});
  assert.doesNotMatch(serialized, /@(gmail|outlook|yahoo|protonmail)\./i);
  assert.doesNotMatch(serialized, /Kowalsk|Nowak|Dimarik/i);
  assert.match(serialized, /example\.invalid/);
  assert.match(serialized, /555(?:%20|\s)0100/);
});

test("v1 local draft migration matches the frozen compatibility snapshot", ()=>{
  const migrated = model.migrateLegacyAnswers(clone(profiles.v1Draft.value), {
    locale:"pl",
    now:new Date("2026-11-29T12:00:00.000Z")
  });
  assert.deepEqual(migrationSnapshot(migrated), snapshots.v1Migration);
  assert.equal(migrated.publicIdentity.displayName, "");
  assert.equal(migrated.migration.source, profiles.v1Draft.storageKey);
});

test("single legacy cvVariant and dual empty selections keep their disclosure choices", ()=>{
  const legacy = model.sanitizeProfile(clone(profiles.v2SingleLegacyCvVariant));
  assert.deepEqual({
    active:legacy.cvVariants.active,
    short:model.getAddressedCVSettings(legacy, "short"),
    detailed:model.getAddressedCVSettings(legacy, "detailed")
  }, snapshots.legacySingleCvVariant);

  const dual = model.sanitizeProfile(clone(profiles.v2DualCvVariantsEmptySections));
  assert.deepEqual({
    uiLocale:dual.locale,
    active:dual.cvVariants.active,
    short:model.getAddressedCVSettings(dual, "short"),
    detailed:model.getAddressedCVSettings(dual, "detailed")
  }, snapshots.dualCvVariantsEmptySections);
  assert.equal(model.validateAddressedCV(dual, {mode:"short"}).errors.includes("contact"), false);
});

test("v1, v2 and v3 public URLs decode with and without an independent lang parameter", ()=>{
  assert.equal(publicLinks.links.length, 6);
  for(const fixture of publicLinks.links){
    const url = new URL(fixture.url);
    assert.equal(url.searchParams.get("lang"), fixture.lang);
    const decoded = model.decodeSharedProfile(url.searchParams.get("profile"), {
      locale:url.searchParams.get("lang") || "en",
      now:new Date("2026-11-29T12:00:00.000Z")
    });
    assert.ok(decoded, `${fixture.name} decodes`);
    assert.equal(decoded.version, fixture.version);
    assert.equal(decoded.wasLegacy, fixture.version < 3);
    assert.equal(decoded.publicProfile.professionCode, "truck_driver_ce");
    const serialized = JSON.stringify(decoded.publicProfile);
    assert.doesNotMatch(serialized, /555 0100|example\.invalid|Example Logistics/);
  }
});

test("public allowlist excludes addressed identity, contact, employers, operations and exact availability", ()=>{
  const profile = clone(profiles.validAddressedCv);
  const publicProfile = model.buildPublicProfile(profile, {today:"2026-11-29"});
  assert.deepEqual(publicProfile.preferences.availability, {type:"date", period:"2027-01"});
  const encoded = model.encodePublicProfile(publicProfile);
  const payloadText = Buffer.from(encoded, "base64url").toString("utf8");
  for(const forbidden of [
    "Fixture Driver", "fixture.driver@example.invalid", "Example Logistics",
    "Synthetic regional", "manual_pallet_jack", "truck_mounted_forklift", "2027-01-15"
  ]) assert.equal(payloadText.includes(forbidden), false, `public payload excludes ${forbidden}`);
});

test("UI, short, detailed and public locales remain separate compatibility axes", ()=>{
  let profile = model.sanitizeProfile(clone(profiles.validAddressedCv));
  assert.equal(profile.locale, "en");
  assert.equal(model.getAddressedCVSettings(profile, "short").locale, "pl");
  assert.equal(model.getAddressedCVSettings(profile, "detailed").locale, "uk");

  const factsBefore = model.buildPublicProfile(profile, {today:"2026-11-29"});
  profile.locale = "ru";
  profile = model.updateAddressedCVSettings(profile, "short", {locale:"en"});
  assert.equal(profile.locale, "ru");
  assert.equal(model.getAddressedCVSettings(profile, "short").locale, "en");
  assert.equal(model.getAddressedCVSettings(profile, "detailed").locale, "uk");
  assert.deepEqual(model.buildPublicProfile(profile, {today:"2026-11-29"}), factsBefore);

  const sharedUrl = new URL(publicLinks.links.find(item=>item.name === "v3-with-lang").url);
  assert.equal(sharedUrl.searchParams.get("lang"), "uk");
});

test("addressed CV gates stay compatible while export feedback reports actual localized reasons", ()=>{
  const valid = model.validateAddressedCV(clone(profiles.validAddressedCv), {mode:"short"});
  const incomplete = model.validateAddressedCV(clone(profiles.incompleteAddressedCvWithValidContact), {mode:"short"});
  assert.deepEqual(valid, snapshots.addressedValidation.valid);
  assert.deepEqual(incomplete, snapshots.addressedValidation.incompleteWithValidContact);
  assert.equal(incomplete.errors.includes("contact"), false, "the fixture contact itself is valid");
  const feedback = output.exportValidationMessage(incomplete,"ru",{
    format,
    message:(locale,key)=>catalogs.message(locale,key)
  });
  assert.ok(feedback.includes(catalogs.message("ru","validation.qualification_cpc")));
  assert.equal(feedback.includes(catalogs.message("ru","validation.contact")),false);

  for(const handler of ["copyCvBtn", "printCvBtn"]){
    const start = appSource.indexOf(`getElementById("${handler}")`);
    assert.notEqual(start, -1, `${handler} exists`);
    const block = appSource.slice(start, start + 650);
    assert.match(block, /validateAddressedCV/);
    assert.match(block, /rejectInvalidExport\(validation\)/, `${handler} reports model validation reasons`);
  }
  const copyHandler = appSource.slice(appSource.indexOf('getElementById("copyCvBtn")'), appSource.indexOf('getElementById("printCvBtn")'));
  assert.match(copyHandler, /output\.projectionText\(state\.cvProjection\)/);
  const printHandler = appSource.slice(appSource.indexOf('getElementById("printCvBtn")'), appSource.indexOf('getElementById("deleteDraftBtn")'));
  assert.match(printHandler, /addEventListener\("click",async\(\)=>/);
  assert.match(printHandler, /validateAddressedCV[\s\S]*await preparePrintDocument\(\)[\s\S]*window\.print\(\)/);
  assert.doesNotMatch(printHandler, /setTimeout/);
  const printPreparation = appSource.slice(appSource.indexOf("async function preparePrintDocument"), appSource.indexOf("function ensureDraft"));
  assert.match(printPreparation, /renderCV\(\)/);
  assert.match(printPreparation, /document\.fonts\.ready/);
  assert.match(printPreparation, /await waitForRender\(\)/);
  assert.doesNotMatch(printPreparation, /safeSet|localStorage|patchAddressedCVSettings/);
});

test("disabled DE stays out of selectors while its CV preference remains recoverable", ()=>{
  assert.match(landingSource, /i18n\/runtime\.js/);
  const siteSource = fs.readFileSync(path.join(__dirname, "..", "i18n", "site.js"), "utf8");
  assert.match(siteSource, /stored:storedLocale\(\)/);
  assert.doesNotMatch(siteSource, /localStorage\.removeItem|localStorage\.clear/);
  assert.match(appSource, /populateLocaleSelect\("cvLanguage", "cv", true\)/);
  assert.match(appSource, /catalogs\.locale\(settings\.locale, "cv"\)/);
  assert.match(stateSource, /normalizeLocale\(tag, allowedLocales = LOCALES\)/);
  const disabledPreference = model.createEmptyProfile("en");
  disabledPreference.cvVariants.short.locale = "de";
  assert.equal(model.sanitizeProfile(disabledPreference).cvVariants.short.locale, "de");
  assert.ok(concepts.groups.language.some(entry=>entry.code === "de"), "German remains a professional language value, not a UI locale");
});

test("long text is normalized at the current storage boundaries", ()=>{
  const sanitized = model.sanitizeProfile(clone(profiles.longText));
  const history = sanitized.experience.employmentHistory[0];
  const actual = {
    displayName:sanitized.publicIdentity.displayName.length,
    cvName:sanitized.privateIdentity.cvName.length,
    bestTime:sanitized.privateIdentity.contact.bestTime.length,
    baseCity:sanitized.preferences.baseCity.length,
    employer:history.employer.length,
    role:history.role.length,
    summary:history.summary.length,
    recipient:model.getAddressedCVSettings(sanitized, "detailed").recipient.length
  };
  assert.deepEqual(actual, snapshots.longTextLimits);
});

test("public availability month survives current and frozen v3 share links", ()=>{
  const publicProfile = model.buildPublicProfile(clone(profiles.publicAvailabilityMonth), {today:"2026-11-29"});
  assert.deepEqual(publicProfile.preferences.availability, snapshots.publicAvailabilityMonth.beforeShareRoundTrip);
  const reopened = model.decodeSharedProfile(model.encodePublicProfile(publicProfile));
  assert.deepEqual(
    reopened.publicProfile.preferences.availability,
    snapshots.publicAvailabilityMonth.afterShareRoundTrip
  );

  const v3Fixture = publicLinks.links.find(item=>item.name === "v3-without-lang");
  const v3Payload = new URL(v3Fixture.url).searchParams.get("profile");
  assert.deepEqual(
    model.decodeSharedProfile(v3Payload).publicProfile.preferences.availability,
    snapshots.publicAvailabilityMonth.afterShareRoundTrip
  );
});

test("PR #8 operations keep current short/detailed projections and remain private", ()=>{
  const fixture = clone(profiles.operationsFromPr8);
  assert.deepEqual(model.getAddressedOperationFacts(fixture, "short"), snapshots.operations.short);
  assert.deepEqual(model.getAddressedOperationFacts(fixture, "detailed"), snapshots.operations.detailed);
  const publicProfile = model.buildPublicProfile(fixture, {today:"2026-11-29"});
  assert.equal("operations" in publicProfile.experience, false);
});
