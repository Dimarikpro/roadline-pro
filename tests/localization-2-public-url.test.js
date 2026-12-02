"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const model = require(path.join(root, "cv", "cv-model.js"));
const lifecycle = require(path.join(root, "cv", "cv-state.js"));
const format = require(path.join(root, "i18n", "format.js"));
const output = require(path.join(root, "cv", "cv-output.js"));
const catalogData = require(path.join(root, "i18n", "catalog-bundles.js"));
const catalogs = require(path.join(root, "i18n", "catalog-bridge.js")).createBridge(catalogData);
const fixtureRoot = path.join(__dirname, "fixtures", "localization-2");
const profiles = JSON.parse(fs.readFileSync(path.join(fixtureRoot, "profiles.json"), "utf8"));
const publicLinks = JSON.parse(fs.readFileSync(path.join(fixtureRoot, "public-links.json"), "utf8"));
const appSource = fs.readFileSync(path.join(root, "cv", "cv.js"), "utf8");

const projector = output.createProjector({
  model,
  format,
  message:(locale,key)=>catalogs.message(locale,key),
  term:(locale,group,code)=>catalogs.term(locale,group,code)
});

function clone(value){ return JSON.parse(JSON.stringify(value)); }
function payload(value){ return Buffer.from(JSON.stringify(value), "utf8").toString("base64url"); }

test("A07 keeps the allowlisted availability month through the v3 share round-trip", ()=>{
  const editorDto = model.buildPublicProfile(clone(profiles.publicAvailabilityMonth), {today:"2026-11-29"});
  const encoded = model.encodePublicProfile(editorDto);
  const decoded = model.decodeSharedProfile(encoded);

  assert.deepEqual(editorDto.preferences.availability, {type:"date",period:"2027-01"});
  assert.deepEqual(decoded.publicProfile.preferences.availability, editorDto.preferences.availability);
  assert.equal(Buffer.from(encoded, "base64url").toString("utf8").includes("2027-01-15"), false);
});

test("public availability normalization accepts only real months and derives legacy dates without retaining a day", ()=>{
  const sanitize = availability=>model.sanitizePublicProfile({preferences:{availability}}).preferences.availability;

  assert.deepEqual(sanitize({type:"date",period:"2024-02"}), {type:"date",period:"2024-02"});
  assert.deepEqual(sanitize({type:"date",date:"2024-02-29"}), {type:"date",period:"2024-02"});
  assert.deepEqual(sanitize({type:"date",period:"2027-01",date:"1999-12-31"}), {type:"date",period:"2027-01"});
  assert.deepEqual(sanitize({type:"date",period:"2026-13",date:"2026-04-30"}), {type:"date",period:"2026-04"});

  for(const period of ["2026-00", "2026-13", "2026-1", "0000-12", "2026-02-29", "x".repeat(200)]){
    assert.deepEqual(sanitize({type:"date",period}), {type:"date",period:""}, `rejects period ${period}`);
  }
  for(const date of ["2026-02-29", "2026-04-31", "2026-00-15", "2026-12", "x".repeat(200)]){
    assert.deepEqual(sanitize({type:"date",date}), {type:"date",period:""}, `rejects date ${date}`);
  }
  assert.deepEqual(sanitize({type:"now",period:"2027-01",date:"2027-01-15"}), {type:"now",period:""});
});

test("v1, v2 and v3 fixtures remain readable and re-encode as private-data-free v3 snapshots", ()=>{
  for(const fixture of publicLinks.links){
    const url = new URL(fixture.url);
    const decoded = model.decodeSharedProfile(url.searchParams.get("profile"), {
      locale:url.searchParams.get("lang") || "en",
      now:new Date("2026-11-29T12:00:00.000Z")
    });
    assert.ok(decoded, `${fixture.name} decodes`);
    assert.equal(decoded.version, fixture.version);
    if(fixture.version < 3) assert.equal(decoded.publicProfile.displayName, "Driver C+E");

    const reopened = model.decodeSharedProfile(model.encodePublicProfile(decoded.publicProfile));
    assert.ok(reopened, `${fixture.name} reopens`);
    assert.equal(reopened.version, 3);
    assert.equal(reopened.publicProfile.displayName, decoded.publicProfile.displayName);
    assert.equal(reopened.publicProfile.professionCode, decoded.publicProfile.professionCode);
    assert.deepEqual(reopened.publicProfile.experience, decoded.publicProfile.experience);
    assert.deepEqual(reopened.publicProfile.routes, decoded.publicProfile.routes);
    assert.deepEqual(reopened.publicProfile.preferences.availability, decoded.publicProfile.preferences.availability);
    assert.doesNotMatch(JSON.stringify(reopened.publicProfile), /contact|employer|migration|operations|validUntil|documentNumber/i);
  }
  assert.equal(model.sanitizePublicProfile({displayName:""}).displayName, "Driver C+E");
});

test("malformed and oversized public payloads fail closed, including invalid availability inputs", ()=>{
  assert.equal(model.decodeSharedProfile("not-base64"), null);
  assert.equal(model.decodeSharedProfile("A".repeat(24001)), null);
  assert.equal(model.decodeSharedProfile(payload({v:3})), null);
  assert.equal(model.decodeSharedProfile(payload({v:4,publicProfile:{}})), null);

  const hostile = model.decodeSharedProfile(payload({
    v:3,
    publicProfile:{
      displayName:"",
      preferences:{availability:{type:"date",period:"2026-13",date:"2026-02-29"}},
      privateIdentity:{contact:{value:"private@example.invalid"}},
      experience:{employmentHistory:[{employer:"Private Employer"}],operations:[{code:"manual_pallet_jack"}]},
      migration:{legacyAnswers:{contactPhone:"+48 555 0100"}}
    }
  }));
  assert.deepEqual(hostile.publicProfile.preferences.availability, {type:"date",period:""});
  assert.equal(hostile.publicProfile.displayName, "Driver C+E");
  assert.doesNotMatch(JSON.stringify(hostile.publicProfile), /private|employer|operations|migration|555 0100/i);
});

test("editor and shared projections show the same month in every enabled locale", ()=>{
  const editorDto = model.buildPublicProfile(clone(profiles.publicAvailabilityMonth), {today:"2026-11-29"});
  const sharedDto = model.decodeSharedProfile(model.encodePublicProfile(editorDto)).publicProfile;

  for(const locale of lifecycle.LOCALES){
    const editorProjection = projector.publicProjection(editorDto, locale, {today:"2026-11-29"});
    const sharedProjection = projector.publicProjection(sharedDto, locale, {today:"2026-11-29"});
    const editorText = output.projectionText(editorProjection);
    const sharedText = output.projectionText(sharedProjection);
    const localizedMonth = format.formatYearMonth("2027-01", locale);

    const availability = projection=>output.projectionSemantics(projection).sections
      .flatMap(section=>section.fields)
      .find(field=>field.id === "availability").value;
    assert.equal(availability(sharedProjection), availability(editorProjection));
    assert.ok(sharedText.includes(localizedMonth), `${locale} renders ${localizedMonth}`);
    assert.ok(editorText.includes(localizedMonth), `${locale} editor renders ${localizedMonth}`);
    assert.equal(sharedText.includes("2027-01-15"), false);
  }
});

test("reader language switching changes only lang and keeps payload, unrelated URL data and anchor", ()=>{
  const original = "https://roadline.pl/cv/?campaign=fixture&profile=PAYLOAD&lang=uk&view=compact#public-profile";
  const switched = new URL(lifecycle.readerLocaleUrl(original, "pl"));
  assert.equal(switched.searchParams.get("lang"), "pl");
  assert.equal(switched.searchParams.get("profile"), "PAYLOAD");
  assert.equal(switched.searchParams.get("campaign"), "fixture");
  assert.equal(switched.searchParams.get("view"), "compact");
  assert.equal(switched.hash, "#public-profile");
  assert.equal(lifecycle.readerLocaleUrl(original, "de"), original);
});

test("public URL, projection and copied text cannot contain private profile sources or exact availability", ()=>{
  const profile = clone(profiles.validAddressedCv);
  const forbidden = [
    "Fixture Driver", "fixture.driver@example.invalid", "Example Logistics", "Synthetic regional",
    "manual_pallet_jack", "truck_mounted_forklift", "2027-01-15"
  ];
  const publicDto = model.buildPublicProfile(profile, {today:"2026-11-29"});
  const encoded = model.encodePublicProfile(publicDto);
  const projection = projector.publicProjection(model.decodeSharedProfile(encoded).publicProfile, "en", {today:"2026-11-29"});
  const publicArtifacts = [
    Buffer.from(encoded, "base64url").toString("utf8"),
    JSON.stringify(projection),
    output.projectionText(projection)
  ];

  for(const artifact of publicArtifacts){
    for(const value of forbidden) assert.equal(artifact.includes(value), false, `public artifact excludes ${value}`);
  }
  assert.doesNotMatch(appSource, /\b(?:fetch|XMLHttpRequest|sendBeacon)\s*\(/);
});
