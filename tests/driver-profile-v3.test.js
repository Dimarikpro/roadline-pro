"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const legacy = require("../cv/cv-model.js");
const {createProfile, normalizeProfile, validateDraft, validateAddressedExport, issuedOnPrecision,
  effectiveStatus} = require("../cv/driver-profile-v3.js");
const {migrateV1, migrateV2, legacyCEInput, validateLegacyPublic} = require("../cv/driver-profile-migration.js");
const fixtures = require("./fixtures/localization-2/profiles.json");
const snapshots = require("./fixtures/driver-profile-2/stage2.snapshots.json");
const clock = {today:"2026-12-12", now:"2026-12-12T12:00:00Z"};
const provenance = "self_declared";

function freezeTree(value){
  if(value && typeof value === "object"){
    for(const child of Object.values(value)) freezeTree(child);
    Object.freeze(value);
  }
  return value;
}

test("v1 draft retains original ranges, declarations, routes and private contact", () => {
  const raw = fixtures.v1Draft.value;
  const p = migrateV1(raw);
  assert.deepEqual({
    byCategory:p.experience.byCategory, assets:p.experience.assets,
    routeCountries:p.preferences.routeCountries, routeRegions:p.preferences.routeRegions, rotation:p.preferences.rotation,
    cpc:p.qualifications.cpc, adr:p.qualifications.adr, card:p.qualifications.tachographCard
  }, snapshots.v1);
  assert.equal(p.privateIdentity.contact.value, raw.contactPhone);
  assert.equal(p.privateIdentity.cvName, raw.contactName);
  assert.equal(p.publicIdentity.displayName, "");
  assert.equal(p.migration.sourceRecord.statusEU, "process");
  assert.equal(p.experience.tachographUse, null);
  assert.equal(p.licences.answer, null);
  assert.deepEqual(p.workInterests.roles, []);
  for(const broad of ["0-1", "1-3", "3-5", "5+"]){
    const [entry] = migrateV1({experience:broad}).experience.byCategory;
    assert.equal(entry.legacyRange, broad);
    assert.equal(entry.range, undefined);
  }
});

test("v2 with v1 ancestry preserves the saved value and the broad original for review", () => {
  const original = {source:"roadline_cv_answers_v1", legacyAnswers:{experience:"1-3", statusEU:"process"}, extra:"original"};
  const p = migrateV2({schemaVersion:2, experience:{ceRange:"5y_plus"}, migration:original});
  assert.deepEqual(p.experience.byCategory, [{category:"CE", state:"declared", range:"5y_plus", provenance:"v2"}]);
  assert.deepEqual(p.migration.experienceReview, {legacyRange:"1-3", savedRange:"5y_plus"});
  assert.deepEqual(p.migration.originalMetadata, original);
  assert.equal(p.updatedAt, null);
});

test("raw legacy CV masks, both settings and the short featured selection survive migration", () => {
  const single = structuredClone(fixtures.v2SingleLegacyCvVariant);
  assert.deepEqual(migrateV2(single).cvVariants, snapshots.single);
  single.cvVariant.sections = [];
  assert.deepEqual(migrateV2(single).cvVariants.detailed.sections, []);
  delete single.cvVariant.sections;
  assert.deepEqual(migrateV2(single).cvVariants.detailed.sections, legacy.CV_DEFAULT_SECTIONS.detailed);
  const dual = structuredClone(fixtures.v2DualCvVariantsEmptySections);
  dual.cvVariants.short.featuredAssetCodes = [];
  assert.deepEqual(migrateV2(dual).cvVariants, snapshots.dual);
  for(const selection of [null, [], ["bdf", "truck_mounted_forklift"]]){
    dual.cvVariants.short.featuredAssetCodes = selection;
    const p = normalizeProfile(migrateV2(dual));
    assert.deepEqual(p.cvVariants.short.featuredAssetCodes, selection);
    assert.equal(validateDraft(p).valid, true);
  }
  assert.ok(createProfile().cvVariants.short.sections.includes("preferences"));
  assert.ok(!migrateV1({}).cvVariants.short.sections.includes("preferences"));
  assert.ok(!migrateV2({schemaVersion:2}).cvVariants.short.sections.includes("preferences"));
});

test("migration retains CE dates and statuses, equipment, operations and independent v2 fields", () => {
  const raw = structuredClone(fixtures.validAddressedCv);
  raw.experience.equipment = [{code:"bdf", level:"assisted"}, {code:"hook_lift", level:"independent"}];
  for(const status of ["unknown", "absent", "pending", "expired", "valid"]){
    raw.qualifications.ce.status = status;
    const p = migrateV2(raw);
    assert.deepEqual(p.licences.entries, [{category:"CE", status, issuingCountry:"PL", validUntil:"2031-06-30",
      scope:"", provenance:"v2", issuedOn:null, endorsements:[]}]);
    assert.deepEqual(p.workInterests.roles, []);
    assert.deepEqual(p.experience.assets, raw.experience.equipment.map(item => ({...item, provenance:"v2"})));
    assert.deepEqual(p.experience.operations, raw.experience.operations.map(item => ({...item, provenance:"v2"})));
    assert.deepEqual(p.experience.employmentHistory, raw.experience.employmentHistory);
    assert.deepEqual(p.experience.cargo, raw.experience.cargo);
    assert.deepEqual(p.preferences, raw.preferences);
    assert.deepEqual(p.workingLanguages, raw.workingLanguages);
    assert.deepEqual(p.training, raw.training);
    assert.deepEqual(p.trainingRecords, []);
    assert.equal(p.updatedAt, raw.updatedAt);
    assert.deepEqual(p.cvVariants, {...raw.cvVariants, short:{...raw.cvVariants.short, featuredAssetCodes:null}});
    assert.deepEqual(validateDraft(p), {valid:true, errors:[]});
  }
});

test("equipment none keeps cargo and privately preserves contradictory and unknown answers", () => {
  const raw = structuredClone(fixtures.validAddressedCv);
  raw.experience.equipmentAnswer = "none";
  raw.experience.equipment.push({code:"unregistered", level:"advanced"});
  raw.qualifications.adr.specialisations.push("future_adr");
  const p = migrateV2(raw);
  assert.deepEqual(p.experience.assets, []);
  assert.equal(p.experience.equipmentAnswer, "none");
  assert.deepEqual(p.experience.cargo, raw.experience.cargo);
  assert.deepEqual(p.migration.sourceRecord, raw);
  assert.deepEqual(p.qualifications.adr[0].specialisations, []);
  for(const ceRange of [undefined, "", "none", "unknown"]){
    const migrated = migrateV2({schemaVersion:2, experience:ceRange === undefined ? {} : {ceRange}});
    assert.deepEqual(migrated.experience.byCategory, ceRange ? [{category:"CE", state:ceRange, provenance:"v2"}] : []);
  }
});

test("multiple categories, code 96, optional professional duration and work interests remain independent", () => {
  const p = createProfile();
  p.licences = {answer:"declared", entries:[{category:"B", status:"valid", endorsements:["b_code_96"], provenance}]};
  p.workInterests.roles = ["ce_combination", "be_towing"];
  p.experience.byCategory = [{category:"C", state:"declared", range:"2_5y", provenance},
    {category:"CE", state:"declared", range:"2_5y", provenance}, {category:"BE", state:"none", provenance},
    {category:"B", state:"declared", provenance}];
  const result = normalizeProfile(p);
  assert.equal(validateDraft(result).valid, true);
  assert.deepEqual(result.experience.byCategory, p.experience.byCategory);
  assert.deepEqual(result.licences.entries.map(row => row.category), ["B"]);
  assert.ok(!Object.keys(result.experience).some(key => /total/i.test(key)));
  result.licences.entries[0].category = "BE";
  assert.ok(validateDraft(result).errors.includes("licences.entries.0.endorsements"));
  result.experience.byCategory.push(p.experience.byCategory[0]);
  assert.ok(validateDraft(result).errors.includes("experience.byCategory.4.category"));
});

test("calendar dates retain precision and declared status through the last valid day", () => {
  const p = createProfile();
  const entry = {category:"C", status:"valid", validUntil:"2026-12-12", provenance};
  p.licences = {answer:"declared", entries:[entry]};
  for(const [value, precision] of [["2026","year"], ["2026-12","month"], ["2026-12-12","day"]]){
    entry.issuedOn = {value, precision};
    assert.equal(issuedOnPrecision(value), precision);
    assert.equal(validateDraft(p).valid, true);
    assert.deepEqual(p.experience.byCategory, []);
  }
  for(const value of ["2027", "2027-01", "2026-12-13"]){
    entry.issuedOn = {value, precision:issuedOnPrecision(value)};
    assert.ok(validateDraft(p).errors.includes("licences.entries.0.dateOrder"));
  }
  for(const value of ["2025-02-29", "2026-13", "2026-2", "0000", "2026-12-12T12:00Z"]){
    assert.equal(issuedOnPrecision(value), null);
  }
  entry.issuedOn = {value:"2026", precision:"day"};
  assert.ok(validateDraft(p).errors.includes("licences.entries.0.issuedOn"));
  for(const status of ["valid", "held", "expired", "pending", "absent", "unknown"]){
    const doc = {status, validUntil:clock.today};
    assert.equal(effectiveStatus(doc, clock.today), status);
    assert.equal(effectiveStatus({...doc, validUntil:"2026-12-11"}, clock.today),
      ["valid","held"].includes(status) ? "expired" : status);
  }
});

test("CPC, ADR, tachograph practice, HDS practice, and evidence of authorisation are separate", () => {
  const p = createProfile();
  for(const cpcType of ["eu_code_95", "uk_national", "uk_international", "other", "unknown"]){
    p.qualifications.cpc.push({cpcType, status:"unknown", categories:["B", "C"], issuingCountry:"GB"});
  }
  p.qualifications.adr.push({status:"valid", specialisations:["base", "tank", "class_1", "class_7"]});
  p.experience.tachographUse = {state:"assisted", types:["digital", "smart"], durationRange:"lt_6m"};
  p.experience.assets = ["rigid_truck", "box_body", "loader_crane"].map(code => ({code, level:"independent", durationRange:"1_2y", provenance}));
  assert.deepEqual(validateDraft(p), {valid:true, errors:[]});
  assert.equal(p.qualifications.tachographCard, null);
  assert.deepEqual(p.trainingRecords, []);
  for(const kind of ["course", "certificate", "employer_authorization", "unspecified_legacy"]){
    p.trainingRecords.push({id:kind, kind, assetCode:"loader_crane", jurisdiction:"PL", status:"absent", provenance});
  }
  assert.deepEqual(validateDraft(p), {valid:true, errors:[]});
  assert.equal(p.experience.assets[2].level, "independent");
  p.qualifications.adr[0].specialisations = ["other"];
  assert.ok(validateDraft(p).errors.includes("qualifications.adr.0.specialisations"));
});

test("the operation is the single editable MOFFETT fact, including a negative practice answer", () => {
  const raw = structuredClone(fixtures.operationsFromPr8);
  raw.experience.operations[2].experience = "none";
  const p = migrateV2(raw);
  assert.deepEqual(p.experience.operations[2], {...raw.experience.operations[2], provenance:"v2"});
  assert.deepEqual(p.experience.assets, []);
  assert.deepEqual(p.trainingRecords, []);
  p.experience.assets.push({code:"truck_mounted_forklift", level:"learning", provenance});
  assert.ok(validateDraft(p).errors.includes("experience.assets.0.code"));
});

test("migration is deterministic on frozen input and normalized drafts detach every nested value", () => {
  for(const [fn, input] of [[migrateV1, fixtures.v1Draft.value], [migrateV2, fixtures.validAddressedCv]]){
    const raw = freezeTree(structuredClone(input));
    const first = fn(raw);
    const second = fn(raw);
    assert.deepEqual(first, second);
    assert.match(first.migration.sourceFingerprint, /^[0-9a-f]{64}$/);
    assert.equal(first.migration.sourceVersion, fn === migrateV1 ? 1 : 2);
    const again = normalizeProfile(freezeTree(first));
    assert.deepEqual(normalizeProfile(again), first);
    again.migration.sourceRecord.test = "detached";
    again.privateIdentity.contact.value = "changed";
    assert.deepEqual(raw, input);
    assert.deepEqual(first, second);
  }
  assert.throws(() => normalizeProfile({schemaVersion:4}), TypeError);
  assert.throws(() => migrateV2({schemaVersion:3}), TypeError);
  assert.throws(() => migrateV1({v:2, answers:{}}), TypeError);
  const unfinished = {...createProfile(), experience:{byCategory:null, extra:"retained"}};
  assert.equal(normalizeProfile(unfinished).experience.extra, "retained");
  assert.equal(normalizeProfile(unfinished).experience.byCategory, null);
  assert.equal(validateDraft(normalizeProfile(unfinished)).valid, false);
});

test("future validation distinguishes a draft, each addressed CV and legacy public eligibility", () => {
  const p = createProfile();
  assert.equal(validateDraft(p).valid, true);
  assert.equal(validateAddressedExport(p).valid, false);
  assert.equal(validateLegacyPublic(p).valid, false);
  p.privateIdentity.cvName = "Sample Driver";
  p.cvVariants.short.sections = [];
  for(const answer of ["none", "deferred"]){
    p.licences.answer = answer;
    assert.equal(validateDraft(p).valid, true);
    assert.deepEqual(validateAddressedExport(p, "short").errors, ["licences.answer"]);
    assert.deepEqual(validateAddressedExport(p, "detailed").errors, ["licences.answer", "privateIdentity.contact"]);
  }
  p.privateIdentity.contact = {type:"email", value:"driver@example.invalid"};
  p.licences = {answer:"declared", entries:[{category:"CE", status:"unknown", provenance:"v2"}]};
  assert.equal(validateAddressedExport(p, "detailed").valid, false);
  p.licences.entries[0].status = "valid";
  assert.equal(validateAddressedExport(p, "detailed").valid, true);
  assert.equal(legacyCEInput(p), null);
  assert.equal(validateLegacyPublic(migrateV2(fixtures.v2SingleLegacyCvVariant)).valid, true);
  assert.equal(validateLegacyPublic(migrateV2({schemaVersion:2, qualifications:{ce:{issuingCountry:"PL"}}})).valid, false);
});

test("CE compatibility adapter feeds the frozen public DTO with current allowlisted facts only", () => {
  const raw = fixtures.validAddressedCv;
  const p = migrateV2(raw);
  const before = legacy.buildPublicProfile(raw, clock);
  p.experience.assets.push({code:"loader_crane", level:"independent", provenance});
  p.experience.byCategory.push({category:"B", state:"none", provenance});
  p.qualifications.tachographCard.scope = "private scope";
  p.licences.entries[0].issuedOn = {value:"2010", precision:"year"};
  p.cvVariants.short.featuredAssetCodes = ["loader_crane"];
  p.trainingRecords.push({kind:"course", id:"private-course", status:"held", provenance});
  p.preferences.privateExtension = "private extension";
  assert.equal(validateLegacyPublic(p).valid, true);
  const adapted = legacyCEInput(p);
  assert.deepEqual(legacy.buildPublicProfile(adapted, clock), before);
  assert.equal(JSON.stringify(adapted).includes("private extension"), false);
  const v1 = fixtures.v1Draft.value;
  assert.deepEqual(legacy.buildPublicProfile(legacyCEInput(migrateV1(v1)), clock),
    legacy.buildPublicProfile(legacy.migrateLegacyAnswers(v1, clock), clock));
  p.licences.entries[0].status = "pending";
  assert.equal(legacy.buildPublicProfile(legacyCEInput(p), clock).qualifications.ce.status, "pending");
  p.qualifications.cpc.push({...p.qualifications.cpc[0], cpcType:"other"});
  assert.equal(legacyCEInput(p), null);
  p.qualifications.cpc.pop();
  p.licences.entries = [];
  assert.equal(legacyCEInput(p), null);
});
