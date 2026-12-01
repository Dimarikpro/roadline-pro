"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const lifecycle = require(path.join(root, "cv", "cv-state.js"));
const model = require(path.join(root, "cv", "cv-model.js"));
const profiles = JSON.parse(fs.readFileSync(path.join(root, "tests", "fixtures", "localization-2", "profiles.json"), "utf8"));
const appSource = fs.readFileSync(path.join(root, "cv", "cv.js"), "utf8");

function clone(value){ return JSON.parse(JSON.stringify(value)); }

function storageSpy(values = {}, failure = null){
  const data = new Map(Object.entries(values));
  const calls = [];
  return {
    calls,
    getItem(key){ calls.push(["get", key]); if(failure === "read") throw new Error("blocked"); return data.has(key) ? data.get(key) : null; },
    setItem(key, value){ calls.push(["set", key, value]); if(failure === "write") throw new Error("blocked"); data.set(key, value); },
    removeItem(key){ calls.push(["remove", key]); if(failure === "write") throw new Error("blocked"); data.delete(key); },
    value(key){ return data.get(key); }
  };
}

test("locale resolution uses navigator.languages, UA alias and enabled bases without enabling DE", ()=>{
  assert.equal(lifecycle.resolveLocale({navigator:{languages:["de-DE", "ua-UA", "pl-PL"],language:"ru"}}), "uk");
  assert.equal(lifecycle.resolveLocale({stored:"de", navigator:{languages:["pl-PL"]}}), "pl");
  assert.equal(lifecycle.resolveLocale({stored:"not a tag", navigator:{languages:[]},fallback:"en"}), "en");
  assert.equal(lifecycle.normalizeLocale("UA"), "uk");
  assert.equal(lifecycle.normalizeLocale("de"), null);
});

test("editor preferences remain independent and storage failures fall back without destructive writes", ()=>{
  const storage = storageSpy({
    [lifecycle.KEYS.uiLocale]:"pl-PL",
    [lifecycle.KEYS.publicLocale]:"ru",
    [lifecycle.KEYS.step]:"4"
  });
  const state = lifecycle.editorBootstrap("https://roadline.example/cv/", storage, {languages:["uk"]}, 6);
  assert.deepEqual({ui:state.uiLocale,public:state.publicLocale,step:state.step},{ui:"pl",public:"ru",step:4});
  assert.deepEqual(storage.calls.map(call=>call.slice(0,2)),[
    ["get",lifecycle.KEYS.uiLocale],
    ["get",lifecycle.KEYS.publicLocale],
    ["get",lifecycle.KEYS.step]
  ]);

  const blocked = storageSpy({}, "read");
  const fallback = lifecycle.editorBootstrap("https://roadline.example/cv/", blocked, {languages:["de", "en-GB"]}, 6);
  assert.deepEqual({ui:fallback.uiLocale,public:fallback.publicLocale,step:fallback.step},{ui:"en",public:"en",step:0});
  assert.equal(blocked.calls.some(call=>call[0] !== "get"), false);
  assert.equal(lifecycle.safeSet(storageSpy({}, "write"), lifecycle.KEYS.uiLocale, "pl"), false);
});

test("shared reader bootstrap is URL and navigator only and application guards every private load", ()=>{
  const privateStorage = storageSpy({
    [lifecycle.KEYS.profile]:JSON.stringify(profiles.validAddressedCv),
    [lifecycle.KEYS.legacy]:JSON.stringify({contactName:"Private viewer"}),
    [lifecycle.KEYS.uiLocale]:"pl",
    [lifecycle.KEYS.publicLocale]:"ru",
    [lifecycle.KEYS.step]:"5"
  });
  const shared = lifecycle.sharedBootstrap("https://roadline.example/cv/?profile=malformed&lang=ua", {languages:["pl"]});
  assert.equal(shared.mode, "shared");
  assert.equal(shared.publicLocale, "uk");
  assert.deepEqual(privateStorage.calls, [], "shared bootstrap never invokes the storage spy");

  const routeIndex = appSource.indexOf("const initialRoute = lifecycle.route(location.href)");
  const storageIndex = appSource.indexOf("storage = window.localStorage");
  const profileIndex = appSource.indexOf("profile:initialRoute.shared ? null : loadProfile");
  assert.ok(routeIndex >= 0 && routeIndex < storageIndex, "route is classified before obtaining storage");
  assert.match(appSource.slice(routeIndex, storageIndex), /if\(!initialRoute\.shared\)/);
  assert.ok(profileIndex > storageIndex, "private profile loading is explicitly gated by the shared route");
  assert.match(appSource, /if\(!state\.sharedRequest\)\{ editor\.hidden=false/);
});

test("PL UI, EN short CV, UK detailed CV and RU public reader persist simultaneously", ()=>{
  const before = model.sanitizeProfile(clone(profiles.validAddressedCv));
  const originalUpdatedAt = before.updatedAt;
  const protectedFacts = JSON.stringify({
    locale:before.locale,
    publicIdentity:before.publicIdentity,
    qualifications:before.qualifications,
    experience:before.experience,
    workingLanguages:before.workingLanguages,
    preferences:before.preferences,
    training:before.training,
    privateIdentity:before.privateIdentity,
    migration:before.migration
  });

  let profile = model.patchAddressedCVSettings(before, "short", {locale:"en"});
  profile = model.patchAddressedCVSettings(profile, "detailed", {locale:"uk"});
  const storage = storageSpy({
    [lifecycle.KEYS.uiLocale]:"pl",
    [lifecycle.KEYS.publicLocale]:"ru",
    [lifecycle.KEYS.profile]:JSON.stringify(profile)
  });
  const refreshed = lifecycle.editorBootstrap("https://roadline.example/cv/", storage, {languages:["en"]}, 6);
  const reopened = model.sanitizeProfile(JSON.parse(storage.value(lifecycle.KEYS.profile)));

  assert.equal(refreshed.uiLocale, "pl");
  assert.equal(refreshed.publicLocale, "ru");
  assert.equal(model.getAddressedCVSettings(reopened,"short").locale, "en");
  assert.equal(model.getAddressedCVSettings(reopened,"detailed").locale, "uk");
  assert.equal(reopened.updatedAt, originalUpdatedAt);
  assert.equal(JSON.stringify({
    locale:reopened.locale,
    publicIdentity:reopened.publicIdentity,
    qualifications:reopened.qualifications,
    experience:reopened.experience,
    workingLanguages:reopened.workingLanguages,
    preferences:reopened.preferences,
    training:reopened.training,
    privateIdentity:reopened.privateIdentity,
    migration:reopened.migration
  }), protectedFacts);

  const publicPayload = model.encodePublicProfile(model.buildPublicProfile(reopened,{today:"2026-12-01"}));
  const shared = lifecycle.sharedBootstrap(`https://roadline.example/cv/?profile=${publicPayload}&lang=ru`, {languages:["pl"]});
  assert.equal(shared.publicLocale,"ru");
  assert.ok(model.decodeSharedProfile(shared.route.encodedProfile));
});

test("CV setting patches change only the active setting and pure renderers have no storage side effects", ()=>{
  const source = model.sanitizeProfile(clone(profiles.validAddressedCv));
  source.cvVariants.active = "short";
  const before = clone(source);
  const changed = model.patchAddressedCVSettings(source,"short",{locale:"en"});

  assert.equal(changed.cvVariants.active,"short");
  assert.equal(changed.cvVariants.short.locale,"en");
  assert.deepEqual(changed.cvVariants.short.sections,before.cvVariants.short.sections);
  assert.equal(changed.cvVariants.short.recipient,before.cvVariants.short.recipient);
  assert.deepEqual(changed.cvVariants.detailed,before.cvVariants.detailed);
  const changedWithoutVariants = clone(changed); delete changedWithoutVariants.cvVariants;
  const beforeWithoutVariants = clone(before); delete beforeWithoutVariants.cvVariants;
  assert.deepEqual(changedWithoutVariants,beforeWithoutVariants);
  assert.equal(changed.updatedAt,before.updatedAt);

  const renderCV = appSource.slice(appSource.indexOf("function renderCV()"),appSource.indexOf("function renderOutputs()"));
  assert.doesNotMatch(renderCV,/safeSet|localStorage|patchAddressedCVSettings|updateAddressedCVSettings/);
  const publicSwitch = appSource.slice(appSource.indexOf("function setPublicLocale"),appSource.indexOf("let generatedFieldId"));
  assert.doesNotMatch(publicSwitch,/PROFILE_KEY|saveProfile|saveCVSettings/);
  const uiSwitch = appSource.slice(appSource.indexOf('getElementById("langSelect")'),appSource.indexOf('getElementById("stepForm")'));
  assert.doesNotMatch(uiSwitch,/PROFILE_KEY|saveProfile|saveCVSettings/);
});
