"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const appSource = fs.readFileSync(path.join(root, "cv", "cv.js"), "utf8");
const html = fs.readFileSync(path.join(root, "cv", "index.html"), "utf8");
const css = fs.readFileSync(path.join(root, "cv", "cv.css"), "utf8");

function objectLiteralAfter(marker){
  const markerIndex = appSource.indexOf(marker);
  assert.notEqual(markerIndex, -1, `${marker} is present`);
  const start = appSource.indexOf("{", markerIndex + marker.length);
  let depth = 0;
  let quote = "";
  let escaped = false;
  for(let index = start; index < appSource.length; index += 1){
    const char = appSource[index];
    if(quote){
      if(escaped) escaped = false;
      else if(char === "\\") escaped = true;
      else if(char === quote) quote = "";
      continue;
    }
    if(char === "\"" || char === "'" || char === "`"){
      quote = char;
      continue;
    }
    if(char === "{") depth += 1;
    if(char === "}"){
      depth -= 1;
      if(depth === 0) return appSource.slice(start, index + 1);
    }
  }
  throw new Error(`unterminated object after ${marker}`);
}

test("RU, UK, EN and PL dictionaries have the same complete UI key set", ()=>{
  const text = vm.runInNewContext(`(${objectLiteralAfter("const TEXT =")})`, Object.create(null));
  assert.deepEqual(Object.keys(text).sort(), ["en", "pl", "ru", "uk"]);
  const expected = Object.keys(text.en).sort();
  for(const locale of ["ru", "uk", "en", "pl"]){
    assert.deepEqual(Object.keys(text[locale]).sort(), expected, `${locale} UI keys differ from EN`);
    for(const key of expected) assert.notEqual(text[locale][key], "", `${locale}.${key} is empty`);
  }
});

test("every professional value label is translated in all four locales", ()=>{
  const labels = vm.runInNewContext(`(${objectLiteralAfter("const VALUE_LABELS =")})`, Object.create(null));
  for(const [group, entries] of Object.entries(labels)){
    for(const [code, translations] of Object.entries(entries)){
      assert.deepEqual(Object.keys(translations).sort(), ["en", "pl", "ru", "uk"], `${group}.${code} locale set`);
      for(const locale of ["ru", "uk", "en", "pl"]){
        assert.equal(typeof translations[locale], "string");
        assert.ok(translations[locale].length > 0, `${group}.${code}.${locale} is empty`);
      }
    }
  }
});

test("professional operations use neutral codes, localized terminology and the MOFFETT caution", ()=>{
  const text = vm.runInNewContext(`(${objectLiteralAfter("const TEXT =")})`, Object.create(null));
  const labels = vm.runInNewContext(`(${objectLiteralAfter("const VALUE_LABELS =")})`, Object.create(null));
  assert.deepEqual(Object.keys(labels.operation), ["manual_loading_unloading", "manual_pallet_jack", "truck_mounted_forklift"]);
  assert.match(labels.operation.manual_pallet_jack.ru,/рохля/iu);
  assert.match(labels.operation.manual_pallet_jack.pl,/paleciak.*ręczny wózek paletowy/iu);
  assert.equal(labels.operation.manual_pallet_jack.en,"Manual pallet jack");
  assert.doesNotMatch(labels.operation.manual_pallet_jack.uk,/рохля/iu);
  for(const locale of ["ru","uk","en","pl"]){
    assert.match(text[locale].moffettDisclaimer,/MOFFETT/u);
    assert.ok(text[locale].professionalOperationsCopy.length > 80);
  }
});

test("addressed CV renders compact short and non-empty detailed operation facts while public preview stays unchanged", ()=>{
  assert.match(appSource,/getAddressedOperationFacts\(profile,"short"\)/);
  assert.match(appSource,/getAddressedOperationFacts\(profile,"detailed"\)/);
  assert.match(appSource,/operation\.experience \?[^\n]+: ""/);
  const publicRenderer = appSource.slice(appSource.indexOf("function publicSections"),appSource.indexOf("function renderPublicDocument"));
  assert.doesNotMatch(publicRenderer,/professionalOperations|operationsRow|getAddressedOperationFacts/);
});

test("HTML exposes all four UI languages and privacy-safe shared-page defaults", ()=>{
  for(const locale of ["ru", "uk", "en", "pl"]) assert.match(html, new RegExp(`<option value="${locale}"`));
  assert.match(html, /<meta name="referrer" content="no-referrer">/);
  assert.ok(html.indexOf("cv-model.js") < html.indexOf("cv.js"), "model loads before the UI application");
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
  assert.match(appSource, /renderPublicDocument\([^\n]+state\.publicLocale\)/);
  assert.match(appSource, /url\.searchParams\.set\(PUBLIC_LANG_PARAM,state\.publicLocale\)/);
  assert.match(appSource, /if\(LOCALES\.includes\(requestedLocale\)\) safe\.searchParams\.set\(PUBLIC_LANG_PARAM, requestedLocale\)/);
});

test("targeted CV exposes short and detailed modes with independent disclosure controls", ()=>{
  for(const mode of ["short","detailed"]){
    assert.match(html,new RegExp(`name="cvMode" value="${mode}"`));
  }
  for(const section of ["qualifications","experience","languages","preferences","history","contact"]){
    assert.match(html,new RegExp(`name="cvSection" value="${section}"`));
  }
  assert.match(html,/name="cvSection" value="contact" checked/);
  assert.match(appSource,/updateAddressedCVSettings\(state\.profile,event\.target\.value,\{\}\)/);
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
  for(const selector of ["#publicPanel", "#outputs .section-heading", "#outputs .output-tabs", "#cvPanel .cv-controls", "#cvPanel .export-summary", "#cvPanel .cv-actions"]){
    assert.ok(printBlock.includes(selector), `print CSS hides ${selector}`);
  }
  assert.match(printBlock, /#cvDocument\s*\{[^}]*display:block\s*!important/s);
  assert.match(printBlock, /#cvDocument\.short \.document-sections/);
  assert.match(printBlock, /#cvDocument\.detailed \.document-sections\s*\{[^}]*display:block/s);
  assert.match(printBlock, /#cvDocument\.detailed \.document-section:not\(\.full\)/);
});

test("step navigation permits optional fields while exports keep separate validation gates", ()=>{
  assert.doesNotMatch(appSource, /getElementById\("stepForm"\)[\s\S]{0,500}validateStep/);
  assert.match(appSource, /state\.step \+= 1; localStorage\.setItem\(STEP_KEY,String\(state\.step\)\)/);
  assert.match(appSource, /copyPreviewLinkBtn[\s\S]{0,300}ensureDraft\(\)/);
  assert.match(appSource, /copyCvBtn[\s\S]{0,300}validateAddressedCV/);
  assert.match(appSource, /printCvBtn[\s\S]{0,300}validateAddressedCV/);
  assert.match(appSource, /copyCvBtn[\s\S]{0,700}cvRecipientLine[\s\S]{0,400}cvDate/);
});
