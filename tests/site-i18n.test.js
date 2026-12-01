"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const i18n = require("../i18n/runtime.js");
const bundledCatalogs = require("../i18n/catalog-bundles.js");
const root = path.join(__dirname, "..");
const registry = readJson("i18n/locales.json");
const contract = readJson("i18n/catalog-contract.json");
const locales = ["ru", "pl", "en", "uk"];

function read(relative){
  return fs.readFileSync(path.join(root, relative), "utf8");
}

function readJson(relative){
  return JSON.parse(read(relative));
}

function response(payload, status = 200){
  return {
    ok:status >= 200 && status < 300,
    status,
    async json(){ return JSON.parse(JSON.stringify(payload)); }
  };
}

function catalogResponse(url){
  const match = new URL(url).pathname.match(/\/catalogs\/(ru|pl|en|uk)\/(common|landing|companies)\.json$/);
  if(!match) throw new Error(`unexpected catalog URL ${url}`);
  return response(readJson(`i18n/catalogs/${match[1]}/${match[2]}.json`));
}

test("landing catalogs preserve the approved four-language copy with exact key parity", ()=>{
  const expected = [...contract.namespaces.landing.requiredKeys].sort();
  for(const locale of locales){
    const messages = readJson(`i18n/catalogs/${locale}/landing.json`);
    assert.deepEqual(Object.keys(messages).sort(), expected, `${locale}/landing key set`);
    assert.ok(Object.values(messages).every(message=>typeof message === "string" && message.length > 0));
  }
  for(const locale of locales) assert.deepEqual(bundledCatalogs.catalogs[locale].landing, readJson(`i18n/catalogs/${locale}/landing.json`));
  assert.deepEqual(bundledCatalogs.catalogs.en.companies, readJson("i18n/catalogs/en/companies.json"));
});

test("Companies is explicitly approved and registered for EN only", ()=>{
  assert.deepEqual(contract.namespaces.companies.approvedLocales, ["en"]);
  assert.ok(registry.locales.en.catalogs.companies);
  for(const locale of ["ru", "pl", "uk"]){
    assert.equal(registry.locales[locale].catalogs.companies, undefined);
  }
  const messages = readJson("i18n/catalogs/en/companies.json");
  assert.deepEqual(Object.keys(messages).sort(), [...contract.namespaces.companies.requiredKeys].sort());
  assert.equal(messages.companiesLeadStrong, "Direct access to verified professionals.");
  assert.equal(messages.companiesValueCaution, "No посредников. No “empty profiles”.");
});

test("Companies falls back as one complete EN package without mixed navigation", async ()=>{
  const requested = [];
  const runtime = i18n.createRuntime({
    registry,
    contract,
    baseUrl:"https://roadline.invalid/subpath/i18n/",
    fetch:async url=>{
      requested.push(new URL(url).pathname);
      return catalogResponse(url);
    }
  });
  const result = await runtime.loadLatestChoice({
    surface:"ui",
    explicit:"pl",
    namespaces:["companies"]
  });
  assert.equal(result.complete, true);
  assert.equal(result.packageLocale, "en");
  assert.equal(result.resolution.catalogFallback, true);
  assert.equal(result.catalogs.landing.navHome, "Home");
  assert.equal(result.catalogs.companies.companiesTitle, "Companies / Employers");
  assert.ok(requested.includes("/subpath/i18n/catalogs/pl/landing.json"));
  assert.ok(requested.includes("/subpath/i18n/catalogs/en/landing.json"));
  assert.ok(requested.includes("/subpath/i18n/catalogs/en/companies.json"));
});

test("static pages keep readable EN defaults and use only safe shared text bindings", ()=>{
  const pages = ["index.html", "drivers.html", "companies.html"];
  const contracted = new Set([
    ...contract.namespaces.common.requiredKeys,
    ...contract.namespaces.landing.requiredKeys,
    ...contract.namespaces.companies.requiredKeys
  ]);
  for(const page of pages){
    const html = read(page);
    assert.match(html, /<html lang="en" dir="ltr" data-i18n-page="[^"]+">/);
    assert.match(html, /<script src="i18n\/runtime\.js"><\/script>/);
    assert.match(html, /<script src="i18n\/site\.js"><\/script>/);
    assert.doesNotMatch(html, /data-lang(?:-inline)?=|\son[a-z]+\s*=/i);
    assert.match(html, /Roadline/);
    for(const [,key] of html.matchAll(/data-i18n(?:-content|-aria-label)?="([^"]+)"/g)){
      assert.ok(contracted.has(key), `${page}:${key} is contracted`);
    }
  }

  const source = read("i18n/site.js");
  assert.match(source, /\.textContent\s*=/);
  assert.doesNotMatch(source, /\.innerHTML\s*=|insertAdjacentHTML|document\.write|\beval\s*\(|new Function/);
});

test("landing runtime retries a failed locale as a complete EN package", async ()=>{
  const runtime = i18n.createRuntime({
    registry,
    contract,
    baseUrl:"https://roadline.invalid/i18n/",
    fetch:async url=>url.includes("/uk/") ? response(null, 503) : catalogResponse(url)
  });
  const result = await runtime.loadLatestChoice({surface:"ui", explicit:"UA"});
  assert.equal(result.packageLocale, "en");
  assert.equal(result.resolution.catalogFallbackReason, "CATALOG_HTTP_ERROR");
  assert.equal(result.catalogs.landing.homeSummaryTitle, "In short");
});
