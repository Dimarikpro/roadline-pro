"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const concepts = require("../i18n/terms/concepts.json");
const locales = require("../i18n/locales.json");
const data = require("../i18n/catalog-bundles.js");
const {createBridge} = require("../i18n/catalog-bridge.js");
const model = require("../cv/cv-model.js");
const fixtures = require("./fixtures/driver-profile-2/scenarios.json").scenarios;
const bridge = createBridge(data);

const oldEquipment = ["tautliner", "reefer", "sea_container", "bdf", "hook_lift", "tanker", "silo", "car_carrier", "low_bed", "walking_floor"];
const oldOperations = ["manual_loading_unloading", "manual_pallet_jack", "truck_mounted_forklift"];

test("licence categories, endorsements and work interests remain distinct", ()=>{
  assert.deepEqual(bridge.codes("licenceCategory"), ["B", "BE", "C", "CE"]);
  assert.deepEqual(bridge.codes("licenceEndorsement"), ["b_code_96"]);
  assert.deepEqual(bridge.codes("workInterest"), ["b_van", "be_towing", "c_rigid", "ce_combination"]);
  assert.equal(bridge.codes("licenceCategory").includes("b_code_96"), false);
  assert.equal(bridge.codes("licenceCategory").includes("be_towing"), false);
});

test("existing CE equipment and operation codes remain byte-for-byte stable", ()=>{
  assert.deepEqual(bridge.codes("equipment"), oldEquipment);
  assert.deepEqual(bridge.codes("operation"), oldOperations);
  assert.equal(model.createEmptyProfile("en").schemaVersion, 2);
  assert.equal(model.createEmptyProfile("en").professionCode, "truck_driver_ce");
});

test("vehicle, trailer/body and handling definitions are complete and disjoint", ()=>{
  assert.deepEqual(bridge.codes("vehicle"), ["van", "light_vehicle_with_trailer", "rigid_truck", "tractor_semitrailer", "truck_drawbar_trailer"]);
  assert.deepEqual(bridge.codes("trailerBody"), ["light_goods_trailer", "box_body", "flatbed", "tipper"]);
  assert.deepEqual(bridge.codes("handlingEquipment"), ["loader_crane", "container_sidelifter", "tail_lift", "truck_mounted_forklift"]);
  const distinct = ["loader_crane", "container_sidelifter", "hook_lift", "bdf", "truck_mounted_forklift"];
  assert.equal(new Set(distinct).size, distinct.length);
  assert.equal(concepts.groups.handlingEquipment.find(item=>item.code === "truck_mounted_forklift").canonicalFact.group, "operation");
  assert.equal(concepts.groups.handlingEquipment.find(item=>item.code === "truck_mounted_forklift").canonicalFact.code, "truck_mounted_forklift");
  assert.equal(concepts.groups.handlingEquipment.find(item=>item.code === "loader_crane").searchAliases.includes("HDS"), true);
  assert.equal(concepts.groups.handlingEquipment.find(item=>item.code === "container_sidelifter").searchAliases.includes("sideloader"), true);
  assert.equal(concepts.groups.equipment.filter(item=>item.code === "hook_lift").length, 1);
  assert.equal(concepts.groups.equipment.filter(item=>item.code === "bdf").length, 1);
});

test("new professional terms resolve in every active locale; German stays disabled", ()=>{
  const newGroups = ["licenceCategory", "licenceEndorsement", "workInterest", "vehicle", "trailerBody", "handlingEquipment"];
  for(const locale of ["ru", "pl", "en", "uk"]){
    for(const group of newGroups){
      for(const code of bridge.codes(group)){
        const label = bridge.term(locale, group, code);
        assert.ok(label && label !== `${group}.${code}` && label !== code, `${locale}: ${group}.${code}`);
      }
    }
    assert.equal(bridge.term(locale, "handlingEquipment", "truck_mounted_forklift"), bridge.term(locale, "operation", "truck_mounted_forklift"));
  }
  assert.equal(bridge.term("uk", "language", "uk"), "Українська");
  assert.deepEqual(locales.locales.de.enabled, {ui:false, cv:false, public:false});
});

test("synthetic B, BE, C and CE examples keep experience and authorisation explicit", ()=>{
  assert.deepEqual(Object.keys(fixtures), ["B", "BE", "C", "CE"]);
  assert.equal(fixtures.B.variant.vehicleMassKg, 3200);
  assert.equal(fixtures.B.variant.routeType, "international");
  assert.deepEqual(fixtures.BE.professionalExperience, {BE:"none"});
  assert.ok(fixtures.BE.personalPractice);
  assert.deepEqual(fixtures.BE.code96Variant.licencesHeld, ["B"]);
  assert.deepEqual(fixtures.BE.code96Variant.licenceEndorsements, ["b_code_96"]);
  assert.deepEqual(fixtures.C.handlingExperience[0], {code:"loader_crane", practice:"independent", authorisation:"held"});
  assert.deepEqual(fixtures.CE.equipmentExperience, ["bdf", "hook_lift"]);
  assert.equal(fixtures.CE.operations[0].code, "truck_mounted_forklift");
  assert.equal(fixtures.CE.qualifications.cpc.status, "valid");
  assert.equal(fixtures.CE.qualifications.adr.status, "valid");
  assert.equal(fixtures.CE.qualifications.tachographCard.status, "valid");
  assert.equal("workAuthorisation" in fixtures.CE, false);
  const raw = fs.readFileSync(path.join(root, "tests/fixtures/driver-profile-2/scenarios.json"), "utf8");
  assert.doesNotMatch(raw, /@|\+\d[\d ()-]{6,}|https?:\/\//);
});
