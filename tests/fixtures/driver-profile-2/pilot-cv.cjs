"use strict";

const {createProfile} = require("../../../cv/driver-profile-v3.js");
const scenarios = require("./scenarios.json").scenarios;
const {migrateV1, migrateV2} = require("../../../cv/driver-profile-migration.js");
const legacy = require("../localization-2/profiles.json");

function pilotProfile(category, locale) {
  const scenario = scenarios[category];
  const p = createProfile(locale);
  const native = {provenance:"self_declared"};
  p.privateIdentity.cvName = "Aleks Żuk · Олексій";
  p.privateIdentity.contact = {type:"email", value:"PRIVATE_CONTACT@example.invalid", bestTime:"PRIVATE_TIME"};
  p.publicIdentity.displayName = "PRIVATE_ALIAS";
  p.cvVariants.short.sections = ["qualifications","experience","preferences","languages"];
  p.cvVariants.short.recipient = "Transport Europa";
  p.cvVariants.detailed.locale = "uk";
  p.cvVariants.detailed.recipient = "Detailed Fleet";
  p.licences = {answer:"declared", entries:scenario.licencesHeld.map(category => ({category, status:"valid", ...native}))};
  if (category === "B") p.licences.entries[0].endorsements = ["b_code_96"];
  p.workInterests.roles = scenario.workInterests.slice();
  const range = scenario.professionalExperience[category];
  p.experience.byCategory = [{category, ...native, ...(range === "none" ? {state:"none"} : {state:"declared", range})}];
  const assets = [...(scenario.vehicleExperience || []), ...(scenario.equipmentExperience || [])];
  if (category === "BE") assets.push("light_vehicle_with_trailer","light_goods_trailer");
  if (category === "C") assets.push("loader_crane");
  p.experience.assets = assets.map(code => ({code, level:"independent", ...native}));
  p.experience.equipmentAnswer = "selected";
  if (category === "CE") {
    p.experience.operations = [{code:"truck_mounted_forklift", experience:"assisted", authorization:"pending", willingness:"yes", ...native}];
    p.cvVariants.short.featuredAssetCodes = ["bdf","truck_mounted_forklift"];
    p.qualifications.cpc = [{status:"valid", cpcType:"eu_code_95", categories:["CE"], validUntil:"2020-06-30"}];
    p.qualifications.adr = [{status:"absent", specialisations:[]}];
    p.qualifications.tachographCard = {status:"unknown"};
  }
  p.workingLanguages = [{code:"pl",level:"operational"}];
  Object.assign(p.preferences, {baseCountry:"PL", baseCity:"Łódź", routeTypes:["international"], rotation:"3_1",
    availability:{type:"date",date:"2027-01-15"}});
  p.experience.employmentHistory = [{employer:"PRIVATE_EMPLOYER", role:"Driver", summary:"PRIVATE_JOB"}];
  p.extension = "PRIVATE_EXTENSION";
  p.migration = {originalMetadata:{note:"PRIVATE_METADATA"}, sourceRecord:{note:"PRIVATE_RECOVERY"}};
  return p;
}

function longProfile() {
  const p = pilotProfile("CE", "uk");
  p.licences.entries.push({category:"C", status:"valid", provenance:"self_declared"});
  p.experience.employmentHistory = Array.from({length:14}, (_, i) => ({
    role:"Водій · Kierowca " + (i + 1), employer:"Transport Europa", startMonth:"2024-01",
    summary:("Обслуговування міжнародних маршрутів. Przewóz ładunków i współpraca z dyspozytorem. ").repeat(i === 6 ? 55 : 3)
      + "Koniec" + (i + 1)
  }));
  p.cvVariants.detailed.sections = p.cvVariants.detailed.sections.filter(section => section !== "contact");
  return p;
}

function migrated(version) {
  const raw = structuredClone(version === "v1" ? legacy.v1Draft.value : legacy.validAddressedCv);
  raw.extension = "PRIVATE_RECOVERY";
  return version === "v1" ? migrateV1(raw, "ru") : migrateV2(raw);
}
module.exports = {pilotProfile, longProfile, migrated};
