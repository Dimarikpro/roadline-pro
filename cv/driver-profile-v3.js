"use strict";

(function(root, factory){
  if(typeof module === "object" && module.exports){
    module.exports = factory(require("./cv-model.js"), require("../i18n/format.js"), require("../i18n/terms/concepts.json"),
      require("../i18n/locales.json").locales);
  }else{
    root.RoadlineDriverProfileV3 = factory(root.RoadlineCVModel, root.RoadlineFormat, root.RoadlineCatalogData.concepts,
      root.RoadlineCatalogData.localeMeta);
  }
})(globalThis, function(legacy, {isCalendarDate, isYearMonth}, {groups}, locales){

const codes = Object.fromEntries(Object.entries(groups).map(([group, entries]) =>
  [group, entries.map(entry => entry.code)]));
const moffett = "truck_mounted_forklift";
const assetCodes = [...codes.vehicle, ...codes.trailerBody, ...codes.equipment, ...codes.handlingEquipment];
const ranges = codes.experience.filter(code => code !== "none" && code !== "unknown");
const historicRanges = ["0-1", "1-3", "3-5", "5+"];
const fixedTime = "2000-01-01T00:00:00.000Z"; // Only to obtain v2 defaults without reading a clock.
const modes = ["short", "detailed"];
const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);

function createProfile(locale = "en"){
  const defaults = legacy.createEmptyProfile(locale, fixedTime);
  const {publicIdentity, privateIdentity, preferences, cvVariants} = defaults;
  cvVariants.short.featuredAssetCodes = null;
  return {
    schemaVersion:3, professionCode:"road_driver", revision:0, updatedAt:null, locale:defaults.locale,
    migration:null, legacyPublicCompatibility:false, publicIdentity, privateIdentity,
    licences:{answer:null, entries:[]}, workInterests:{roles:[]},
    qualifications:{cpc:[], adr:[], tachographCard:null},
    experience:{
      byCategory:[], assets:[], equipmentAnswer:null, cargo:[], operations:[],
      tachographUse:null, employmentHistory:[]
    },
    trainingRecords:[], training:[], workingLanguages:[], preferences, cvVariants
  };
}

// A draft is JSON. Fill missing containers only. Preserve explicit nulls, empty arrays,
// unknown properties and unfinished values so validation can report them without data loss.
function withDefaults(defaults, value){
  if(!isRecord(defaults) || !isRecord(value)) return structuredClone(value);
  return Object.fromEntries([...new Set([...Object.keys(defaults), ...Object.keys(value)])].map(key => {
    if(!Object.hasOwn(value, key)) return [key, structuredClone(defaults[key])];
    return [key, withDefaults(Object.hasOwn(defaults, key) ? defaults[key] : undefined, value[key])];
  }));
}

function normalizeProfile(profile){
  if(profile?.schemaVersion !== 3 || profile.professionCode !== "road_driver"){
    throw new TypeError("Expected a private road_driver v3 profile");
  }
  return withDefaults(createProfile(profile.locale), profile);
}

function issuedOnPrecision(value){
  if(typeof value !== "string") return null;
  if(/^(?!0000)\d{4}$/.test(value)) return "year";
  if(isYearMonth(value)) return "month";
  if(isCalendarDate(value)) return "day";
  return null;
}

function effectiveStatus(record, today){
  if(!isCalendarDate(today)) throw new TypeError("Expected a calendar day");
  if(["held", "valid"].includes(record?.status) && isCalendarDate(record.validUntil) && record.validUntil < today){
    return "expired";
  }
  return record?.status || "unknown";
}

function validateDraft(profile){
  const errors = [];
  function check(ok, path){ if(!ok) errors.push(path); }
  function list(value, path){
    if(Array.isArray(value)) return value;
    errors.push(path);
    return [];
  }
  function choices(value, allowed, path){
    const items = list(value, path);
    check(items.every(code => allowed.includes(code)) && new Set(items).size === items.length, path);
  }
  function records(items, path, key, visit){
    const seen = new Set();
    list(items, path).forEach((item, index) => {
      const field = path + "." + index;
      if(!isRecord(item)){ errors.push(field); return; }
      if(key){
        check(!seen.has(item[key]), field + "." + key);
        seen.add(item[key]);
      }
      visit(item, field);
    });
  }
  function duration(record, path){
    if(record.durationRange != null) check(ranges.includes(record.durationRange), path + ".durationRange");
  }
  function provenance(record, path){
    check(["self_declared", "v1", "v2"].includes(record.provenance), path + ".provenance");
  }
  function document(record, path, statuses){
    check(statuses.includes(record.status), path + ".status");
    if(record.validUntil) check(isCalendarDate(record.validUntil), path + ".validUntil");
    if(record.issuingCountry) check(/^[A-Z]{2}$/.test(record.issuingCountry), path + ".issuingCountry");
  }
  if(profile?.schemaVersion !== 3 || profile.professionCode !== "road_driver") return {valid:false, errors:["schema"]};
  const {licences, workInterests, experience, qualifications, cvVariants} = profile;
  check(Number.isSafeInteger(profile.revision) && profile.revision >= 0, "revision");
  check(typeof profile.legacyPublicCompatibility === "boolean", "legacyPublicCompatibility");
  check(typeof profile.publicIdentity?.displayName === "string", "publicIdentity.displayName");
  check(typeof profile.privateIdentity?.cvName === "string", "privateIdentity.cvName");
  check(isRecord(profile.privateIdentity?.contact), "privateIdentity.contact");
  check(isRecord(profile.preferences), "preferences");
  check([null, "none", "selected"].includes(experience?.equipmentAnswer), "experience.equipmentAnswer");
  choices(profile.training, codes.training, "training");
  records(profile.workingLanguages, "workingLanguages", "code", (entry, path) => {
    check(codes.language.includes(entry.code), path + ".code");
    check(codes.languageLevel.includes(entry.level), path + ".level");
  });
  records(experience?.employmentHistory, "experience.employmentHistory", null, (entry, path) => {
    if(entry.startMonth) check(isYearMonth(entry.startMonth), path + ".startMonth");
    if(entry.endMonth) check(isYearMonth(entry.endMonth), path + ".endMonth");
    if(isYearMonth(entry.startMonth) && isYearMonth(entry.endMonth)) check(entry.startMonth <= entry.endMonth, path + ".dateOrder");
  });
  if(profile.preferences?.availability?.type === "date") check(isCalendarDate(profile.preferences.availability.date), "preferences.availability.date");
  const answer = licences?.answer;
  check([null, "declared", "none", "deferred"].includes(answer), "licences.answer");
  const entries = licences?.entries;
  records(entries, "licences.entries", "category", (entry, path) => {
    provenance(entry, path);
    check(codes.licenceCategory.includes(entry.category), path + ".category");
    const historicCE = entry.category === "CE" && ["v1", "v2"].includes(entry.provenance);
    document(entry, path, historicCE ? codes.status.filter(Boolean) : ["valid", "expired", "unknown"]);
    if(entry.issuedOn != null){
      const {value, precision} = entry.issuedOn;
      check(Boolean(precision) && issuedOnPrecision(value) === precision, path + ".issuedOn");
      // Compare only the overlapping precision. An expiry in the same year/month is possible.
      if(issuedOnPrecision(value) && isCalendarDate(entry.validUntil)){
        check(value <= entry.validUntil.slice(0, value.length), path + ".dateOrder");
      }
    }
    if(entry.endorsements != null) choices(entry.endorsements, entry.category === "B" ? codes.licenceEndorsement : [], path + ".endorsements");
  });
  if(Array.isArray(entries)){
    if(answer === "declared") check(entries.length > 0, "licences.entries");
    if(answer === "none" || answer === "deferred") check(!entries.length, "licences.answer");
  }
  choices(workInterests?.roles, codes.workInterest, "workInterests.roles");
  records(experience?.byCategory, "experience.byCategory", "category", (entry, path) => {
    provenance(entry, path);
    check(codes.licenceCategory.includes(entry.category), path + ".category");
    check(["none", "declared", "unknown"].includes(entry.state), path + ".state");
    if(entry.range != null) check(entry.state === "declared" && ranges.includes(entry.range), path + ".range");
    if(entry.legacyRange != null) check(entry.provenance === "v1" && entry.state === "declared"
      && entry.range == null && historicRanges.includes(entry.legacyRange), path + ".legacyRange");
  });
  records(experience?.assets, "experience.assets", "code", (entry, path) => {
    provenance(entry, path);
    check(assetCodes.includes(entry.code) && entry.code !== moffett, path + ".code");
    check(codes.level.includes(entry.level), path + ".level");
    duration(entry, path);
  });
  records(experience?.cargo, "experience.cargo", "code", (entry, path) => {
    check(codes.cargo.includes(entry.code), path + ".code");
    check(codes.level.includes(entry.level), path + ".level");
  });
  records(experience?.operations, "experience.operations", "code", (entry, path) => {
    check(codes.operation.includes(entry.code), path + ".code");
    check(codes.operationExperience.includes(entry.experience) || (entry.code === moffett && entry.experience === "unknown"), path + ".experience");
    check(codes.authorization.includes(entry.authorization), path + ".authorization");
    check(codes.willingness.includes(entry.willingness), path + ".willingness");
    duration(entry, path);
  });
  if(experience?.tachographUse != null){
    const use = experience.tachographUse;
    check(["never", "unknown", "assisted", "independent"].includes(use.state), "experience.tachographUse.state");
    if(use.types != null) choices(use.types, ["analogue", "digital", "smart"], "experience.tachographUse.types");
    duration(use, "experience.tachographUse");
  }
  records(profile.trainingRecords, "trainingRecords", "id", (entry, path) => {
    provenance(entry, path);
    check(typeof entry.id === "string" && entry.id.trim(), path + ".id");
    check(["course", "certificate", "employer_authorization", "unspecified_legacy"].includes(entry.kind), path + ".kind");
    if(entry.assetCode != null) check(assetCodes.includes(entry.assetCode), path + ".assetCode");
    document(entry, path, ["held", "expired", "pending", "absent", "unknown"]);
    if(entry.jurisdiction) check(typeof entry.jurisdiction === "string", path + ".jurisdiction");
  });
  const statuses = codes.status.filter(Boolean);
  records(qualifications?.cpc, "qualifications.cpc", null, (entry, path) => {
    document(entry, path, statuses);
    check(codes.cpc.includes(entry.cpcType), path + ".cpcType");
    if(entry.categories != null) choices(entry.categories, codes.licenceCategory, path + ".categories");
  });
  records(qualifications?.adr, "qualifications.adr", null, (entry, path) => {
    document(entry, path, statuses);
    choices(entry.specialisations, codes.adr, path + ".specialisations");
  });
  if(qualifications?.tachographCard != null) document(qualifications.tachographCard, "qualifications.tachographCard", statuses);
  check(modes.includes(cvVariants?.active), "cvVariants.active");
  for(const mode of modes){
    const settings = cvVariants?.[mode];
    choices(settings?.sections, legacy.CV_DEFAULT_SECTIONS.detailed, "cvVariants." + mode + ".sections");
    check(typeof settings?.locale === "string" && settings.locale.length > 0, "cvVariants." + mode + ".locale");
    check(typeof settings?.recipient === "string", "cvVariants." + mode + ".recipient");
  }
  if(cvVariants?.short?.featuredAssetCodes !== null){
    choices(cvVariants?.short?.featuredAssetCodes, assetCodes, "cvVariants.short.featuredAssetCodes");
  }
  return {valid:!errors.length, errors:[...new Set(errors)]};
}

// Addressed export minimum. Field diagnostics remain available on the draft;
// the caller must omit unfinished optional facts before building any projection.
function validateAddressedExport(profile, mode = profile?.cvVariants?.active){
  const errors = [];
  if(profile?.schemaVersion !== 3 || profile.professionCode !== "road_driver") return {valid:false, errors:["schema"]};
  const settings = modes.includes(mode) && profile.cvVariants?.[mode];
  const draft = validateDraft(profile);
  errors.push(...draft.errors.filter(path => path.startsWith("licences.") || path.startsWith("cvVariants." + mode + ".")));
  if(!settings) errors.push("cvVariants.sections");
  if(settings && !(typeof settings.locale === "string" && locales[settings.locale]?.enabled?.cv)) errors.push("cvVariants." + mode + ".locale");
  const {answer, entries} = profile.licences || {};
  if(answer !== "declared" || !Array.isArray(entries) || !entries.some(entry =>
    codes.licenceCategory.includes(entry?.category) && ["valid", "expired"].includes(entry.status))){
    errors.push("licences.answer");
  }
  const {cvName, contact} = profile.privateIdentity || {};
  if(typeof cvName !== "string" || cvName.trim().length < 2) errors.push("privateIdentity.cvName");
  if(Array.isArray(settings?.sections) && settings.sections.includes("contact")){
    const value = typeof contact?.value === "string" ? contact.value.trim() : "";
    const valid = {email:/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value), phone:value.replace(/\D/g, "").length >= 6, messenger:Boolean(value)};
    if(!Object.hasOwn(valid, contact?.type) || !valid[contact.type]) errors.push("privateIdentity.contact");
  }
  return {valid:!errors.length, errors:[...new Set(errors)]};
}

return {
  createProfile, normalizeProfile, validateDraft, validateAddressedExport, issuedOnPrecision,
  effectiveStatus, historicRanges, fixedTime
};
});
