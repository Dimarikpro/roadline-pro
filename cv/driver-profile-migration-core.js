"use strict";

(function(root, factory){
  if(typeof module === "object" && module.exports){
    module.exports = factory(require("./cv-model.js"), require("./driver-profile-v3.js"),
      require("../i18n/terms/concepts.json"), require("../i18n/format.js"));
  }else{
    root.RoadlineMigrationCore = factory(root.RoadlineCVModel, root.RoadlineDriverProfileV3,
      root.RoadlineCatalogData.concepts, root.RoadlineFormat);
  }
})(globalThis, function(legacy, {createProfile, historicRanges, fixedTime, issuedOnPrecision, validateDraft}, {groups}, {isCalendarDate}){

const groupHas = (group, code) => groups[group].some(entry => entry.code === code);
const sourceKeys = {v1:"roadline_cv_answers_v1", v2:"roadline_cv_profile_v2"};
const record = value => Boolean(value && typeof value === "object" && !Array.isArray(value));

function metadata(raw, provenance, sourceFingerprint){
  // The parsed storage record (including unknown fields) is private recovery data.
  // Hash exactly this JSON serialization; stage 3 owns comparing source revisions.
  return {
    source:sourceKeys[provenance], sourceVersion:provenance === "v1" ? 1 : 2,
    sourceFingerprint,
    originalMetadata:structuredClone(raw.migration ?? null), sourceRecord:structuredClone(raw)
  };
}

function migratedVariants(raw, locale){
  const pair = record(raw.cvVariants) ? raw.cvVariants : {};
  const single = record(raw.cvVariant) ? raw.cvVariant : null;
  const detailed = pair.detailed ?? single;
  const short = pair.short;
  const historicalShort = legacy.CV_DEFAULT_SECTIONS.short.filter(code => code !== "preferences");
  function settings(value, fallbackLocale, sections){
    // Construct a dual variant before calling the v2 sanitizer: its single-variant
    // path would restore contact even when an explicit mask excluded it.
    return {
      locale:value?.locale ?? fallbackLocale, recipient:value?.recipient,
      sections:value && Object.hasOwn(value, "sections") ? (Array.isArray(value.sections) ? value.sections : []) : sections
    };
  }
  const cvVariants = {
    active:pair.active ?? (single ? "detailed" : "short"),
    short:settings(short, single?.locale ?? locale, historicalShort),
    detailed:settings(detailed, locale, legacy.CV_DEFAULT_SECTIONS.detailed)
  };
  const clean = legacy.sanitizeProfile({locale, cvVariants}, {now:fixedTime}).cvVariants;
  clean.short.featuredAssetCodes = structuredClone(short?.featuredAssetCodes ?? null);
  return clean;
}

function qualification(raw, provenance){
  if(!record(raw)) return null;
  const hasFact = raw.status || raw.issuingCountry || raw.validUntil || raw.scope || raw.issuedOn ||
    raw.cpcType || raw.specialisations?.length;
  if(!hasFact) return null;
  return {
    status:groupHas("status", raw.status) && raw.status ? raw.status : "unknown",
    issuingCountry:typeof raw.issuingCountry === "string" ? raw.issuingCountry.toUpperCase() : "",
    validUntil:raw.validUntil || "", scope:raw.scope || "", provenance
  };
}

function convert(raw, v2, provenance, sourceFingerprint){
  const profile = createProfile(v2.locale);
  profile.updatedAt = raw.updatedAt ?? null;
  profile.migration = metadata(raw, provenance, sourceFingerprint);
  profile.legacyPublicCompatibility = true;
  profile.cvVariants = migratedVariants(raw, v2.locale);
  const original = provenance === "v2" ? raw : v2;
  for(const key of ["publicIdentity", "privateIdentity", "workingLanguages", "preferences", "training"]){
    profile[key] = v2[key];
  }

  const q = original.qualifications || {};
  const ce = qualification(q.ce, provenance);
  if(ce){
    const value = q.ce.issuedOn;
    const issuedOn = typeof value === "string" ? {value, precision:issuedOnPrecision(value)} : value;
    profile.licences.entries.push({category:"CE", ...ce, issuedOn:issuedOn ?? null, endorsements:[]});
    profile.licences.answer = provenance === "v2" && q.ce.status && groupHas("status", q.ce.status) ? "declared" : null;
  }
  const cpc = qualification(q.cpc, provenance);
  if(cpc) profile.qualifications.cpc.push({...cpc, cpcType:groupHas("cpc", q.cpc.cpcType) ? q.cpc.cpcType : "unknown", categories:[]});
  const adr = qualification(q.adr, provenance);
  if(adr) profile.qualifications.adr.push({...adr, specialisations:v2.qualifications.adr.specialisations});
  profile.qualifications.tachographCard = qualification(q.tachograph, provenance);

  const exp = original.experience || {};
  const previous = profile.migration.originalMetadata;
  if(previous?.source === sourceKeys.v1 && historicRanges.includes(previous.legacyAnswers?.experience)){
    // Both statements matter. The current CE range may be a subsequent manual edit.
    profile.migration.experienceReview = {legacyRange:previous.legacyAnswers.experience, savedRange:exp.ceRange ?? null};
  }
  if(provenance === "v1"){
    if(historicRanges.includes(raw.experience)){
      profile.experience.byCategory.push({category:"CE", state:"declared", legacyRange:raw.experience, provenance});
    }
  }else if(exp.ceRange && groupHas("experience", exp.ceRange)){
    const state = ["none", "unknown"].includes(exp.ceRange) ? exp.ceRange : "declared";
    const entry = {category:"CE", state, provenance};
    if(state === "declared") entry.range = exp.ceRange;
    profile.experience.byCategory.push(entry);
  }
  profile.experience.equipmentAnswer = v2.experience.equipmentAnswer || null;
  profile.experience.assets = v2.experience.equipment.map(item => ({...item, provenance}));
  // A v2 "none" answer applied to equipment. Do not cascade it to cargo in v3.
  profile.experience.cargo = exp.equipmentAnswer === "none"
    ? legacy.sanitizeProfile({experience:{cargo:exp.cargo}}, {now:fixedTime}).experience.cargo
    : v2.experience.cargo;
  profile.experience.operations = v2.experience.operations
    .filter(op => op.experience || op.authorization || op.willingness)
    .map(op => ({...op, provenance}));
  profile.experience.employmentHistory = v2.experience.employmentHistory;
  return structuredClone(profile);
}

function migrateV2(raw, fingerprint){
  if(!record(raw) || raw.schemaVersion !== 2 || (raw.professionCode != null && raw.professionCode !== "truck_driver_ce")){
    throw new TypeError("Expected a private v2 CE record");
  }
  return convert(raw, legacy.sanitizeProfile(raw, {now:fixedTime}), "v2", fingerprint);
}

// Pass the parsed value of roadline_cv_answers_v1, not a public share envelope.
function migrateV1(raw, fingerprint, locale = "en"){
  if(!record(raw) || raw.schemaVersion != null || Object.hasOwn(raw, "v") || Object.hasOwn(raw, "publicProfileVersion")){
    throw new TypeError("Expected private v1 answers");
  }
  return convert(raw, legacy.migrateLegacyAnswers(raw, {locale, now:fixedTime}), "v1", fingerprint);
}

// A private compatibility adapter for the existing CE allowlist. It reads current
// facts. Recovery data is never a fallback for fields a driver removed.
function legacyCEInput(profile){
  if(profile?.schemaVersion !== 3 || profile.professionCode !== "road_driver" || profile.legacyPublicCompatibility !== true) return null;
  if(!validateDraft(profile).valid) return null;
  const ce = profile.licences.entries.find(entry => entry.category === "CE");
  const {cpc, adr, tachographCard} = profile.qualifications;
  if(!ce || cpc.length > 1 || adr.length > 1) return null;
  const exp = profile.experience;
  const category = exp.byCategory.find(entry => entry.category === "CE");
  let ceRange = category?.range ?? "";
  if(category?.state === "none") ceRange = "none";
  if(category?.legacyRange){
    // Only the frozen v1 public reader uses these historic CE buckets.
    ceRange = legacy.migrateLegacyAnswers({experience:category.legacyRange}, {now:fixedTime}).experience.ceRange;
  }
  function statusFields(entry){
    return {status:entry?.status ?? "", validUntil:isCalendarDate(entry?.validUntil) ? entry.validUntil : ""};
  }
  const {baseCountry, baseCity, routeTypes, routeCountries, routeRegions, rotation, homeTime,
    shifts, overnights, availability} = profile.preferences;
  return {
    schemaVersion:2, professionCode:"truck_driver_ce", updatedAt:profile.updatedAt,
    publicIdentity:{displayName:profile.publicIdentity.displayName},
    qualifications:{
      ce:statusFields(ce), cpc:{...statusFields(cpc[0]), cpcType:cpc[0]?.cpcType},
      adr:{...statusFields(adr[0]), specialisations:structuredClone(adr[0]?.specialisations ?? [])},
      tachograph:statusFields(tachographCard)
    },
    experience:{
      ceRange, equipmentAnswer:exp.equipmentAnswer,
      equipment:exp.assets.filter(item => groupHas("equipment", item.code)).map(({code, level}) => ({code, level})),
      cargo:exp.cargo.map(({code, level}) => ({code, level}))
    },
    workingLanguages:profile.workingLanguages.map(({code, level}) => ({code, level})),
    preferences:structuredClone({baseCountry, baseCity, routeTypes, routeCountries, routeRegions, rotation, homeTime,
      shifts:{day:shifts?.day, night:shifts?.night, weekends:shifts?.weekends}, overnights,
      availability:{type:availability?.type, date:availability?.date}}),
    training:profile.training.filter(code => groupHas("training", code))
  };
}

function validateLegacyPublic(profile){
  const input = legacyCEInput(profile);
  if(!input) return {valid:false, errors:["legacyPublicCompatibility"]};
  if(profile.licences.answer === null && profile.migration?.sourceVersion !== 1) return {valid:false, errors:["qualification_ce"]};
  return legacy.validateDraft(input);
}

return {migrateV1, migrateV2, legacyCEInput, validateLegacyPublic};
});
