"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const format = require(path.join(root, "i18n", "format.js"));
const model = require(path.join(root, "cv", "cv-model.js"));
const output = require(path.join(root, "cv", "cv-output.js"));
const catalogData = require(path.join(root, "i18n", "catalog-bundles.js"));
const catalogs = require(path.join(root, "i18n", "catalog-bridge.js")).createBridge(catalogData);
const profiles = require(path.join(root, "tests", "fixtures", "localization-2", "profiles.json"));

const locales = ["ru", "pl", "en", "uk"];
const projector = output.createProjector({
  model,
  format,
  message:(locale,key)=>catalogs.message(locale,key),
  term:(locale,group,code)=>catalogs.term(locale,group,code)
});

function clone(value){ return JSON.parse(JSON.stringify(value)); }

test("Intl calendar formatting validates leap days, month bounds, relative days and sentinels", ()=>{
  assert.equal(format.isCalendarDate("2024-02-29"), true);
  assert.equal(format.isCalendarDate("2026-02-29"), false);
  assert.equal(format.isCalendarDate("2026-04-31"), false);
  assert.equal(format.isCalendarDate("2026-12-31"), true);
  assert.equal(format.isYearMonth("2026-01"), true);
  assert.equal(format.isYearMonth("2026-12"), true);
  assert.equal(format.isYearMonth("2026-00"), false);
  assert.equal(format.isYearMonth("2026-13"), false);
  assert.notEqual(format.formatDate("2024-02-29", "en"), "2024-02-29");
  assert.equal(format.formatDate("2026-02-29", "en"), "");
  assert.equal(format.formatRelativeDate("2026-12-01", "en", {today:"2026-12-01",todayLabel:"Today"}), "Today");
  assert.equal(format.formatRelativeDate("2026-11-30", "en", {today:"2026-12-01",yesterdayLabel:"Yesterday"}), "Yesterday");
  assert.equal(format.formatDate("unknown", "en", {unknown:"Not provided"}), "Not provided");
  assert.equal(format.formatYearMonth("ongoing", "en", {ongoing:"Present"}), "Present");
  assert.match(format.formatList(["one", "two", "three"], "en"), /one.*two.*three/u);
  assert.equal(format.localeTag("not-a-locale"), "en-GB");
});

test("stored calendar facts are displayed identically in UTC-08 and UTC+14", ()=>{
  const modulePath = path.join(root, "i18n", "format.js");
  const script = `const f=require(${JSON.stringify(modulePath)});process.stdout.write(JSON.stringify([f.formatDate("2024-02-29","en"),f.formatYearMonth("2026-01","pl"),f.formatRelativeDate("2026-11-30","uk",{today:"2026-12-01",yesterdayLabel:"Учора"})]));`;
  const render = timezone=>childProcess.execFileSync(process.execPath,["-e",script],{
    encoding:"utf8",
    env:{...process.env,TZ:timezone}
  });
  assert.equal(render("Etc/GMT+8"),render("Pacific/Kiritimati"));
});

test("model keeps valid leap dates and rejects impossible dates and months", ()=>{
  const profile = clone(profiles.validAddressedCv);
  profile.qualifications.ce.validUntil = "2024-02-29";
  profile.qualifications.cpc.validUntil = "2026-02-29";
  profile.experience.employmentHistory[0].startMonth = "2024-12";
  profile.experience.employmentHistory[0].endMonth = "2024-13";
  const sanitized = model.sanitizeProfile(profile);
  assert.equal(sanitized.qualifications.ce.validUntil,"2024-02-29");
  assert.equal(sanitized.qualifications.cpc.validUntil,"");
  assert.equal(sanitized.experience.employmentHistory[0].startMonth,"2024-12");
  assert.equal(sanitized.experience.employmentHistory[0].endMonth,"");
});

test("one structured projection supplies equivalent DOM semantics and copied text in four locales", ()=>{
  const profile = model.sanitizeProfile(clone(profiles.validAddressedCv));
  const persistedBefore = JSON.stringify(profile);
  const publicDto = model.buildPublicProfile(profile,{today:"2026-12-01"});
  for(const locale of locales){
    const projections = [
      projector.publicProjection(publicDto,locale,{today:"2026-12-01"}),
      projector.addressedProjection(profile,{mode:"short",locale,generatedDate:"2026-12-01",today:"2026-12-01"}),
      projector.addressedProjection(profile,{mode:"detailed",locale,generatedDate:"2026-12-01",today:"2026-12-01"})
    ];
    for(const projection of projections){
      const semantics = output.projectionSemantics(projection);
      const copied = output.projectionText(projection);
      assert.equal(semantics.locale,locale);
      assert.ok(semantics.sections.length > 0);
      assert.ok(copied.startsWith(semantics.title));
      for(const metadata of semantics.metadata){
        assert.ok(copied.includes(`${metadata.label}: ${metadata.value}`));
      }
      for(const section of semantics.sections){
        assert.ok(copied.includes(section.title));
        for(const field of section.fields) assert.ok(copied.includes(`${field.label}: ${field.value}`));
        for(const entry of section.entries){
          for(const value of [entry.title,entry.period,entry.summary].filter(Boolean)) assert.ok(copied.includes(value));
        }
      }
    }
  }
  assert.equal(JSON.stringify(profile),persistedBefore,"display projection never mutates persisted facts or dates");
  assert.equal(profile.experience.employmentHistory[0].summary,"Synthetic regional and international routes.");
});

test("valid fixture projects both CV modes with their original disclosure settings", ()=>{
  const profile = model.sanitizeProfile(clone(profiles.validAddressedCv));
  for(const mode of ["short","detailed"]){
    const settings = model.getAddressedCVSettings(profile,mode);
    const projection = projector.addressedProjection(profile,{mode,generatedDate:"2026-12-01",today:"2026-12-01"});
    assert.equal(model.validateAddressedCV(profile,{mode}).valid,true);
    assert.equal(projection.locale,settings.locale);
    assert.deepEqual(projection.sections.map(section=>section.id),settings.sections);
    assert.equal(projection.metadata.find(item=>item.id === "recipient").value,settings.recipient);
  }
});

test("new short CV defaults to a compact recruiter snapshot while saved disclosure choices remain authoritative", ()=>{
  const newProfile = model.createEmptyProfile("en");
  assert.deepEqual(model.CV_DEFAULT_SECTIONS.short,["qualifications","experience","languages","preferences","contact"]);
  assert.ok(newProfile.cvVariants.short.sections.includes("preferences"));

  const profile = model.sanitizeProfile(clone(profiles.validAddressedCv));
  const detailedBefore = output.projectionSemantics(projector.addressedProjection(profile,{
    mode:"detailed",locale:"en",generatedDate:"2026-12-01",today:"2026-12-01"
  }));
  profile.cvVariants.short.locale = "en";
  profile.cvVariants.short.sections = [...model.CV_DEFAULT_SECTIONS.short];
  const short = projector.addressedProjection(profile,{
    mode:"short",generatedDate:"2026-12-01",today:"2026-12-01"
  });
  const snapshot = short.sections.find(section=>section.id === "preferences");
  assert.equal(snapshot.className,"recruiter-snapshot full");
  assert.deepEqual(snapshot.fields.map(field=>field.id),["base","routes","rotation","availability"]);
  assert.match(snapshot.fields.find(field=>field.id === "base").value,/Poland.*Sample Region/);
  assert.match(snapshot.fields.find(field=>field.id === "routes").value,/International.*Benelux.*Europe.*Germany.*Netherlands/);
  assert.equal(snapshot.fields.find(field=>field.id === "rotation").value,"3/1");
  assert.match(snapshot.fields.find(field=>field.id === "availability").value,/15 Jan 2027/);

  const explicitExclusion = clone(profile);
  explicitExclusion.cvVariants.short.sections = explicitExclusion.cvVariants.short.sections.filter(id=>id !== "preferences");
  const sanitizedExclusion = model.sanitizeProfile(explicitExclusion);
  assert.equal(sanitizedExclusion.cvVariants.short.sections.includes("preferences"),false);
  assert.equal(projector.addressedProjection(sanitizedExclusion,{mode:"short",locale:"en"})
    .sections.some(section=>section.id === "preferences"),false);

  const detailedAfter = output.projectionSemantics(projector.addressedProjection(profile,{
    mode:"detailed",locale:"en",generatedDate:"2026-12-01",today:"2026-12-01"
  }));
  assert.deepEqual(detailedAfter,detailedBefore,"detailed CV projection stays unchanged");
});

test("short recruiter snapshot omits missing facts without inferring work rights", ()=>{
  const profile = model.sanitizeProfile(clone(profiles.validAddressedCv));
  profile.cvVariants.short.sections = ["preferences"];
  profile.preferences.baseCity = "";
  profile.preferences.routeCountries = [];
  profile.preferences.routeRegions = [];
  profile.preferences.rotation = "";
  profile.preferences.availability = {type:"",date:""};
  const projection = projector.addressedProjection(profile,{mode:"short",locale:"en"});
  const snapshot = projection.sections.find(section=>section.id === "preferences");
  assert.deepEqual(snapshot.fields.map(field=>field.id),["base","routes"]);
  const serialized = JSON.stringify(projection);
  assert.doesNotMatch(serialized,/work auth|work permit|right to work|citizenship/i);
});

test("addressed projection preserves long European, Cyrillic and decomposed Unicode text exactly", ()=>{
  const profile = clone(profiles.validAddressedCv);
  const decomposed = "Cafe\u0301, A\u030Angstro\u0308m";
  const longContact = "unicode.print.fixture.with.a.deliberately.long.local.part.for.wrapping@example.invalid";
  profile.privateIdentity.cvName = "Łódź, Żaneta";
  profile.privateIdentity.contact.value = longContact;
  profile.privateIdentity.contact.bestTime = decomposed;
  profile.preferences.baseCity = "Київ, ї, є, ґ";
  profile.experience.employmentHistory[0].role = "Straße, Übergröße";
  profile.experience.employmentHistory[0].employer = "Étoile, œ";
  profile.experience.employmentHistory[0].summary = `Mixed original text: ${decomposed}.`;
  profile.cvVariants.detailed.locale = "en";
  profile.cvVariants.detailed.recipient = "Łódź, Żaneta · Київ, ї, є, ґ · Straße, Übergröße · Étoile, œ";
  profile.cvVariants.detailed.sections = ["qualifications", "experience", "languages", "preferences", "history", "contact"];

  const sanitized = model.sanitizeProfile(profile);
  const persistedBefore = JSON.stringify(sanitized);
  const projection = projector.addressedProjection(sanitized,{
    mode:"detailed",
    generatedDate:"2026-12-02",
    today:"2026-12-02"
  });
  const copied = output.projectionText(projection);
  for(const phrase of ["Łódź, Żaneta", "Київ, ї, є, ґ", "Straße, Übergröße", "Étoile, œ", decomposed, longContact]){
    assert.ok(copied.includes(phrase), `projection preserves ${phrase}`);
  }
  assert.ok(copied.includes(decomposed));
  assert.notEqual(decomposed, decomposed.normalize("NFC"), "fixture really uses decomposed accents");
  assert.equal(JSON.stringify(sanitized), persistedBefore, "projection does not normalize or mutate stored text");
});

test("export feedback derives exact reasons in UI locale, independently of CV locale", ()=>{
  const profile = model.sanitizeProfile(clone(profiles.incompleteAddressedCvWithValidContact));
  const validation = model.validateAddressedCV(profile,{mode:"short"});
  assert.equal(validation.valid,false);
  assert.equal(validation.errors.includes("contact"),false);
  assert.equal(validation.errors.includes("contact_email"),false);
  for(const uiLocale of locales){
    const message = output.exportValidationMessage(validation,uiLocale,{
      format,
      message:(locale,key)=>catalogs.message(locale,key)
    });
    assert.ok(message.startsWith(catalogs.message(uiLocale,"exportBlocked")));
    assert.ok(message.includes(catalogs.message(uiLocale,"validation.qualification_cpc")));
    assert.equal(message.includes(catalogs.message(uiLocale,"validation.contact")),false);
    assert.equal(message.includes(catalogs.message("en","validation.qualification_cpc")),uiLocale === "en");
  }
});

test("every validation code emitted by the model has an exact localized export reason", ()=>{
  const modelSource = fs.readFileSync(path.join(root,"cv","cv-model.js"),"utf8");
  const emittedCodes = [...new Set([...modelSource.matchAll(/errors\.push\("([^"]+)"\)/g)].map(match=>match[1]))].sort();
  assert.deepEqual(Object.keys(output.VALIDATION_MESSAGE_KEYS).sort(),emittedCodes);
  for(const locale of locales){
    for(const key of Object.values(output.VALIDATION_MESSAGE_KEYS)){
      assert.notEqual(catalogs.message(locale,key),key,`${locale} localizes ${key}`);
    }
  }
});

test("public projection accepts only the allowlisted DTO and never exposes private fields", ()=>{
  const profile = model.sanitizeProfile(clone(profiles.validAddressedCv));
  profile.privateIdentity.cvName = "Private Fixture Name";
  profile.privateIdentity.contact.value = "private@example.invalid";
  profile.experience.employmentHistory[0].employer = "Secret Employer";
  const projection = projector.publicProjection(model.buildPublicProfile(profile,{today:"2026-12-01"}),"en",{today:"2026-12-01"});
  const serialized = JSON.stringify(projection);
  for(const forbidden of ["Private Fixture Name","private@example.invalid","Secret Employer","contact","history"]){
    assert.equal(serialized.includes(forbidden),false,`public projection excludes ${forbidden}`);
  }
});
