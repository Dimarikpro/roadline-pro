"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const appSource = fs.readFileSync(path.join(root, "cv", "cv.js"), "utf8");
const outputSource = fs.readFileSync(path.join(root, "cv", "cv-output.js"), "utf8");
const html = fs.readFileSync(path.join(root, "cv", "index.html"), "utf8");
const css = fs.readFileSync(path.join(root, "cv", "cv.css"), "utf8");
const contract = JSON.parse(fs.readFileSync(path.join(root, "i18n", "catalog-contract.json"), "utf8"));
const concepts = JSON.parse(fs.readFileSync(path.join(root, "i18n", "terms", "concepts.json"), "utf8"));
const locales = ["ru", "pl", "en", "uk"];

function catalog(locale, namespace){
  return JSON.parse(fs.readFileSync(path.join(root, "i18n", "catalogs", locale, `${namespace}.json`), "utf8"));
}

test("RU, UK, EN and PL catalogs have the exact contracted key sets", ()=>{
  for(const namespace of ["common", "cv", "public", "terms"]){
    const expected = [...contract.namespaces[namespace].requiredKeys].sort();
    for(const locale of locales){
      const messages = catalog(locale, namespace);
      assert.deepEqual(Object.keys(messages).sort(), expected, `${locale}/${namespace} keys differ from contract`);
      for(const key of expected) assert.equal(typeof messages[key], "string", `${locale}/${namespace}:${key} is a string`);
    }
  }
});

test("every semantic professional concept has a label in all four catalogs", ()=>{
  const ids = Object.values(concepts.groups).flat().map(entry=>entry.id).sort();
  assert.deepEqual(ids, [...contract.namespaces.terms.requiredKeys].sort());
  for(const locale of locales){
    const terms = catalog(locale, "terms");
    for(const id of ids){
      assert.equal(typeof terms[id], "string");
      assert.ok(terms[id].length > 0, `${locale}:${id} is empty`);
    }
  }
});

test("professional operations use neutral codes, localized terminology and the MOFFETT caution", ()=>{
  assert.deepEqual(concepts.groups.operation.map(entry=>entry.code), ["manual_loading_unloading", "manual_pallet_jack", "truck_mounted_forklift"]);
  assert.match(catalog("ru", "terms")["operation.manual_pallet_jack"],/рохля/iu);
  assert.match(catalog("pl", "terms")["operation.manual_pallet_jack"],/paleciak.*ręczny wózek paletowy/iu);
  assert.equal(catalog("en", "terms")["operation.manual_pallet_jack"],"Manual pallet jack");
  assert.doesNotMatch(catalog("uk", "terms")["operation.manual_pallet_jack"],/рохля/iu);
  for(const locale of locales){
    const common = catalog(locale, "common");
    assert.match(common.moffettDisclaimer,/MOFFETT/u);
    assert.ok(common.professionalOperationsCopy.length > 80);
  }
});

test("addressed CV renders compact short and non-empty detailed operation facts while public preview stays unchanged", ()=>{
  assert.match(outputSource,/getAddressedOperationFacts\(profile, "short"\)/);
  assert.match(outputSource,/getAddressedOperationFacts\(profile, "detailed"\)/);
  assert.match(outputSource,/operation\.experience \?[^\n]+: ""/);
  const publicRenderer = outputSource.slice(outputSource.indexOf("function publicProjection"),outputSource.indexOf("function operationFields"));
  assert.doesNotMatch(publicRenderer,/professionalOperations|operationsRow|getAddressedOperationFacts/);
});

test("HTML exposes all four UI languages and privacy-safe shared-page defaults", ()=>{
  for(const locale of ["ru", "uk", "en", "pl"]) assert.match(html, new RegExp(`<option value="${locale}"`));
  assert.match(html, /<meta name="referrer" content="no-referrer">/);
  assert.ok(html.indexOf("catalog-bundles.js") < html.indexOf("catalog-bridge.js"), "catalog data loads before its bridge");
  assert.ok(html.indexOf("format.js") < html.indexOf("cv-model.js"), "formatting contract loads before the model");
  assert.ok(html.indexOf("catalog-bridge.js") < html.indexOf("cv.js"), "catalog bridge loads before the UI application");
  assert.ok(html.indexOf("cv-model.js") < html.indexOf("cv.js"), "model loads before the UI application");
  assert.ok(html.indexOf("cv-output.js") < html.indexOf("cv.js"), "output projection loads before the UI application");
});

test("static and dynamic translation lookups are covered without using translated keys as model codes", ()=>{
  const messageKeys = new Set(["common", "cv", "public"].flatMap(namespace=>contract.namespaces[namespace].requiredKeys));
  const htmlKeys = [...html.matchAll(/data-i18n(?:-placeholder|-aria-label)?="([^"]+)"/g)].map(match=>match[1]);
  const literalKeys = [
    ...[...appSource.matchAll(/\bt\("([^"]+)"/g)].map(match=>match[1]),
    ...[...outputSource.matchAll(/\bt\(locale, "([^"]+)"/g)].map(match=>match[1])
  ];
  for(const key of [...htmlKeys, ...literalKeys]) assert.ok(messageKeys.has(key), `catalog covers ${key}`);
  for(const prefix of ["stepNames", "stepTitles", "stepIntros"]){
    for(let index = 0; index < 6; index += 1) assert.ok(messageKeys.has(`${prefix}.${index}`));
  }
  for(const key of ["qualifications", "experience", "languages", "preferences", "history", "contact", "dayShift", "nightShift", "weekends", "ceStatus", "cpcStatus", "tachoStatus", "adrStatus"]){
    assert.ok(messageKeys.has(key), `dynamic key ${key} is contracted`);
  }
  const groups = [
    ...appSource.matchAll(/valueLabel\("([^"]+)"/g),
    ...outputSource.matchAll(/label\([^,]+, "([^"]+)"/g)
  ].map(match=>match[1]);
  for(const group of groups){
    assert.ok(concepts.groups[group], `concept registry covers dynamic group ${group}`);
  }
  assert.doesNotMatch(appSource, /Object\.keys\([^\n]*(?:terms|VALUE_LABELS|catalog)/);
  assert.doesNotMatch(appSource, /\bTEXT\b|\bVALUE_LABELS\b/);
});

test("public preview has independent RU, PL, EN and UA language controls in editor and shared modes", ()=>{
  for(const id of ["publicLanguage", "sharedPublicLanguage"]){
    const match = html.match(new RegExp(`<select id="${id}">([\\s\\S]*?)<\\/select>`));
    assert.ok(match, `${id} is present`);
    const options = [...match[1].matchAll(/<option value="([^"]+)">([^<]+)<\/option>/g)]
      .map(([,value,label])=>({value,label}));
    assert.deepEqual(options, [
      {value:"ru",label:"RU"},
      {value:"pl",label:"PL"},
      {value:"en",label:"EN"},
      {value:"uk",label:"UA"}
    ]);
  }
  assert.match(appSource, /state\.publicLocale/);
  assert.match(appSource, /state\.publicProjection = renderPublicDocument\([\s\S]{0,300}state\.publicLocale/);
  assert.match(appSource, /url\.searchParams\.set\(PUBLIC_LANG_PARAM,state\.publicLocale\)/);
  assert.match(appSource, /normalizeLocale\(requestedLocale, localeCodes\("public"\)\)/);
  assert.match(appSource, /safe\.searchParams\.set\(PUBLIC_LANG_PARAM, normalizedRequestedLocale\)/);
});

test("targeted CV exposes short and detailed modes with independent disclosure controls", ()=>{
  for(const mode of ["short","detailed"]){
    assert.match(html,new RegExp(`name="cvMode" value="${mode}"`));
  }
  for(const section of ["qualifications","experience","languages","preferences","history","contact"]){
    assert.match(html,new RegExp(`name="cvSection" value="${section}"`));
  }
  assert.match(html,/name="cvSection" value="contact" checked/);
  assert.match(appSource,/patchAddressedCVSettings\(state\.profile,event\.target\.value,\{\}\)/);
  assert.match(appSource,/syncCvControls\(event\.target\.value\)/);
  assert.match(appSource,/model\.validateAddressedCV\(state\.profile,\{mode:selectedCvMode\(\)\}\)/);
});

test("rendering code avoids executable HTML sinks", ()=>{
  for(const sink of [/\.innerHTML\s*=/, /insertAdjacentHTML\s*\(/, /document\.write\s*\(/, /\beval\s*\(/, /new Function\s*\(/]){
    assert.doesNotMatch(appSource, sink);
  }
});

test("print stylesheet hides export controls and the public profile", ()=>{
  const printBlock = css.slice(css.indexOf("@media print"));
  assert.match(css, /@page\s*\{\s*size:A4;\s*margin:14mm 14mm 16mm;\s*\}/);
  for(const selector of ["#publicPanel", "#outputs .section-heading", "#outputs .output-tabs", "#cvPanel .cv-controls", "#cvPanel .export-summary", "#cvPanel .cv-actions"]){
    assert.ok(printBlock.includes(selector), `print CSS hides ${selector}`);
  }
  assert.match(printBlock, /#cvDocument\s*\{[^}]*display:block\s*!important/s);
  assert.match(printBlock, /#cvDocument\.short \.document-sections\s*\{[^}]*display:grid[^}]*grid-template-columns:1fr 1fr/s);
  assert.match(printBlock, /#cvDocument\.short \.recruiter-snapshot\s*\{[^}]*display:grid[^}]*grid-column:1 \/ -1[^}]*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/s);
  assert.match(printBlock, /#cvDocument\.detailed \.document-sections\s*\{[^}]*display:block/s);
  assert.match(printBlock, /#cvDocument\.detailed \.document-section,[\s\S]*break-inside:auto/);
  assert.match(printBlock, /#cvDocument\.detailed \.document-section h4\s*\{[^}]*break-after:avoid-page/s);
  assert.match(printBlock, /#cvDocument\.detailed \.fact-row\s*\{[^}]*break-inside:avoid-page/s);
  assert.match(printBlock, /#cvDocument \.fact-row\s*\{[^}]*grid-template-columns:minmax\(35mm,\.38fr\) minmax\(0,1fr\)/s);
  assert.match(printBlock, /overflow-wrap:anywhere/);
  assert.doesNotMatch(printBlock, /#cvDocument\.detailed[^\n{]*\{[^}]*display:inline-block/s);
});

test("step navigation permits optional fields while exports keep separate validation gates", ()=>{
  assert.doesNotMatch(appSource, /getElementById\("stepForm"\)[\s\S]{0,500}validateStep/);
  assert.match(appSource, /state\.step \+= 1; lifecycle\.safeSet\(storage, STEP_KEY, String\(state\.step\)\)/);
  assert.match(appSource, /copyPreviewLinkBtn[\s\S]{0,300}ensureDraft\(\)/);
  assert.match(appSource, /copyCvBtn[\s\S]{0,300}validateAddressedCV/);
  assert.match(appSource, /printCvBtn[\s\S]{0,300}validateAddressedCV/);
  assert.match(appSource, /copyCvBtn[\s\S]{0,400}output\.projectionText\(state\.cvProjection\)/);
  assert.doesNotMatch(appSource, /function documentText|querySelectorAll\("\.document-section"\)/);
});
