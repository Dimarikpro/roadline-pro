"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const model = require("../cv/driver-profile-v3.js");
const format = require("../i18n/format.js");
const bridge = require("../i18n/catalog-bridge.js").createBridge(require("../i18n/catalog-bundles.js"));
const {pilotProfile, migrated} = require("./fixtures/driver-profile-2/pilot-cv.cjs");
const tools = {bridge, format, model};
async function project(profile, mode = "short") {
  const {projectAddressed} = await import("../cv/pilot/projection.mjs");
  const original = structuredClone(profile);
  const cv = projectAddressed(profile, mode, "2026-12-13", tools);
  assert.deepEqual(profile, original);
  return cv;
}
for (const [i, category] of ["B","BE","C","CE"].entries()) {
  test("addressed projection of " + category, async () => {
    const locale = ["en","pl","ru","uk"][i];
    const p = pilotProfile(category, locale);
    assert.ok(model.validateAddressedExport(p, "short").valid);
    const cv = await project(p);
    assert.equal(cv.locale, locale);
    const text = JSON.stringify(cv);
    assert.doesNotMatch(text, /PRIVATE_|Detailed Fleet/);
    assert.ok(text.includes(bridge.term(locale, "licenceCategory", category)));
    if (category === "B") {
      assert.ok(text.includes(bridge.term(locale,"licenceEndorsement","b_code_96")));
      assert.doesNotMatch(text,/Category BE|CPC|ADR/);
    }
    if (category === "BE") assert.ok(text.includes(bridge.term(locale,"experience","none")));
    if (category === "C") assert.ok(text.includes(bridge.term(locale,"handlingEquipment","loader_crane")));
    if (category === "CE") for (const [group,code] of [["operation","truck_mounted_forklift"],["status","expired"],
      ["status","absent"],["status","unknown"],["authorization","pending"]]) assert.ok(text.includes(bridge.term(locale,group,code)));
  });
}

test("masks, recipient, contact and feature selection are independent and fail closed", async () => {
  const p = pilotProfile("CE", "pl");
  p.cvVariants.detailed.sections = ["history","contact"];
  p.cvVariants.short.featuredAssetCodes = null;
  const section = async () => (await project(p)).sections.find(s => s.id === "experience").rows.map(r => r.label);
  const bdf = bridge.term("pl","equipment","bdf");
  assert.ok((await section()).includes(bdf));
  p.cvVariants.short.featuredAssetCodes = [];
  assert.deepEqual(await section(), [bridge.term("pl","licenceCategory","CE")]);
  p.cvVariants.short.featuredAssetCodes = ["truck_mounted_forklift"];
  assert.deepEqual(await section(), [bridge.term("pl","licenceCategory","CE"),bridge.term("pl","operation","truck_mounted_forklift")]);
  p.cvVariants.short.sections = [];
  const short = await project(p);
  assert.deepEqual(short.sections, []);
  assert.doesNotMatch(JSON.stringify(short), /PRIVATE_|Detailed Fleet/);
  const full = await project(p, "detailed");
  assert.equal(full.locale,"uk");
  assert.match(JSON.stringify(full),/PRIVATE_EMPLOYER/);
  assert.match(JSON.stringify(full),/PRIVATE_CONTACT/);
  assert.doesNotMatch(JSON.stringify(full),/PRIVATE_(RECOVERY|METADATA|EXTENSION|ALIAS)/);
  p.cvVariants.short.sections = ["experience","preferences"];
  p.workInterests.roles.push("PRIVATE_CODE");
  p.preferences.baseCity = {toString:"PRIVATE_OBJECT"};
  p.experience.assets.push({code:"PRIVATE_CODE", level:"independent"});
  assert.doesNotMatch(JSON.stringify(await project(p)), /PRIVATE_/);
});

test("v1/v2 use editable facts only, preserve historic ranges and never infer ongoing employment", async () => {
  const v1 = migrated("v1");
  assert.ok(!model.validateAddressedExport(v1,"short").valid);
  const cv = JSON.stringify(await project(v1));
  assert.match(cv,/1-3/);
  assert.doesNotMatch(cv,/PRIVATE_|legacy_declared/);
  const p = migrated("v2");
  assert.ok(model.validateAddressedExport(p,"detailed").valid);
  p.experience.employmentHistory[0].endMonth = "";
  p.experience.employmentHistory[0].employer = "New name";
  const detailed = JSON.stringify(await project(p, "detailed"));
  assert.match(detailed,/New name/);
  assert.doesNotMatch(detailed,/Example Logistics|PRIVATE_/);
  assert.ok(!detailed.includes(bridge.message("uk","ongoing")));
});

test("disabled output language blocks only the affected export and preserves the private setting", () => {
  const p = pilotProfile("B","en");
  p.cvVariants.detailed.locale = "de";
  assert.deepEqual(model.validateAddressedExport(p,"detailed").errors,["cvVariants.detailed.locale"]);
  assert.ok(model.validateAddressedExport(p,"short").valid);
  assert.equal(p.cvVariants.detailed.locale,"de");
});

test("detailed qualifications distinguish evidence, willingness, card and actual practice", async () => {
  const p = pilotProfile("C","en");
  p.cvVariants.detailed.locale = "en";
  p.trainingRecords = [{kind:"employer_authorization",status:"held",validUntil:"2020-01-01",
    assetCode:"loader_crane",jurisdiction:"PL",scope:"Depot A"}];
  p.training = ["adr"];
  p.qualifications.tachographCard = {status:"pending"};
  p.experience.tachographUse = {state:"assisted",types:["digital"],durationRange:"lt_6m"};
  p.qualifications.cpc = [{status:"valid", validUntil:"2026-02-31", cpcType:"eu_code_95"}];
  const cv = await project(p,"detailed");
  const rows = cv.sections.flatMap(section => section.rows);
  const value = label => rows.find(row => row.label === label)?.value;
  assert.match(value("Employer authorisation"),/Expired.*HDS.*PL.*Depot A/);
  assert.ok(value("Actual tachograph use").includes(bridge.term("en","level","assisted")));
  assert.match(value("Actual tachograph use"),/Digital/);
  assert.match(value(bridge.message("en","tachoStatus")),/Pending/);
  assert.match(value(bridge.message("en","cpcStatus")),/Unknown/);
  assert.match(value("Willing to train in"),/ADR/);
  assert.ok(!value(bridge.message("en","adrStatus")));
});
