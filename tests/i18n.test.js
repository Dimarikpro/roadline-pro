"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const i18n = require("../i18n/runtime.js");
const validator = require("../scripts/check-i18n.cjs");

const root = path.join(__dirname, "..");
const registry = JSON.parse(fs.readFileSync(path.join(root, "i18n", "locales.json"), "utf8"));
const contract = JSON.parse(fs.readFileSync(path.join(root, "i18n", "catalog-contract.json"), "utf8"));

function catalog(locale, namespace){
  return JSON.parse(fs.readFileSync(path.join(root, "i18n", "catalogs", locale, `${namespace}.json`), "utf8"));
}

function catalogForUrl(url){
  const match = new URL(url).pathname.match(/\/catalogs\/(ru|pl|en|uk)\/(common|landing|companies|cv|public|terms)\.json$/);
  if(!match) throw new Error(`unexpected catalog URL ${url}`);
  return catalog(match[1], match[2]);
}

function clone(value){
  return JSON.parse(JSON.stringify(value));
}

function response(payload, status = 200){
  return {
    ok:status >= 200 && status < 300,
    status,
    async json(){ return clone(payload); }
  };
}

function runtime(fetchImpl, overrides = {}){
  return i18n.createRuntime({
    registry:overrides.registry || registry,
    contract:overrides.contract || contract,
    fetch:fetchImpl,
    baseUrl:"https://roadline.invalid/i18n/"
  });
}

test("locale registry is the single explicit allowlist and keeps de disabled", ()=>{
  assert.equal(registry.defaultLocale, "en");
  assert.deepEqual(Object.keys(registry.locales).sort(), ["de", "en", "pl", "ru", "uk"]);
  assert.equal(registry.aliases.ua, "uk");
  for(const locale of ["ru", "pl", "en", "uk"]){
    assert.deepEqual(registry.locales[locale].enabled, {ui:true, cv:true, public:true});
    assert.ok(registry.locales[locale].autonym);
    assert.ok(registry.locales[locale].formatLocale);
    assert.equal(registry.locales[locale].catalog, locale);
  }
  assert.deepEqual(registry.locales.de.enabled, {ui:false, cv:false, public:false});
  assert.deepEqual(registry.locales.de.catalogs, {
    common:"./catalogs/de/common.json",
    cv:"./catalogs/de/cv.json",
    terms:"./catalogs/de/terms.json"
  });
});

test("normalization handles aliases and regional tags without accepting unsafe input", ()=>{
  assert.equal(i18n.normalizeLocale("ua", registry), "uk");
  assert.equal(i18n.normalizeLocale("UA", registry), "uk");
  assert.equal(i18n.normalizeLocale("uk-UA", registry), "uk-UA");
  assert.equal(i18n.matchLocale("uk-UA", registry, "ui"), "uk");
  assert.equal(i18n.matchLocale("en-GB", registry, "public"), "en");
  assert.equal(i18n.matchLocale("de-DE", registry, "ui"), null);
  assert.equal(i18n.normalizeLocale("unknown", registry), "unknown");
  assert.equal(i18n.matchLocale("unknown", registry, "ui"), null);
  assert.equal(i18n.normalizeLocale("../", registry), null);
  assert.equal(i18n.matchLocale("../", registry, "cv"), null);
});

test("explicit, stored and navigator choices have stable priority and EN fallback", ()=>{
  const explicit = i18n.resolveLocaleChoice({
    registry,
    surface:"ui",
    explicit:"en-GB",
    stored:"pl",
    navigatorLocales:["ru"]
  });
  assert.equal(explicit.locale, "en");
  assert.equal(explicit.source, "explicit");
  assert.equal(explicit.preferenceToStore, "en");

  const unavailableStored = i18n.resolveLocaleChoice({
    registry,
    surface:"ui",
    stored:"de-DE",
    navigatorLocales:["pl-PL"]
  });
  assert.equal(unavailableStored.locale, "pl");
  assert.equal(unavailableStored.source, "navigator");
  assert.equal(unavailableStored.storedPreference, "de-DE");
  assert.equal(unavailableStored.preserveStoredPreference, true);
  assert.equal(unavailableStored.preferenceToStore, null);

  const fallback = i18n.resolveLocaleChoice({registry, surface:"public", explicit:"../"});
  assert.equal(fallback.locale, "en");
  assert.equal(fallback.source, "fallback");
});

test("loader uses only fixed same-origin registry paths and rejects namespace input", async ()=>{
  const requests = [];
  const instance = runtime(async (url, options)=>{
    requests.push({url, options});
    return response(catalogForUrl(url));
  });
  const loaded = await instance.loadNamespace({locale:"en-GB", surface:"ui", namespace:"common"});
  assert.equal(loaded.locale, "en");
  assert.equal(loaded.messages.heroTitle, catalog("en", "common").heroTitle);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, "https://roadline.invalid/i18n/catalogs/en/common.json");
  assert.deepEqual(requests[0].options, {
    method:"GET",
    credentials:"same-origin",
    headers:{Accept:"application/json"}
  });
  assert.equal(requests[0].url.includes("en-GB"), false, "raw user locale is never included in a request");
  await assert.rejects(
    instance.loadNamespace({locale:"en", surface:"ui", namespace:"../"}),
    error=>error.code === "INVALID_NAMESPACE"
  );
  await assert.rejects(
    instance.loadNamespace({locale:"en", surface:"ui", namespace:"cv"}),
    error=>error.code === "NAMESPACE_NOT_ALLOWED"
  );
});

test("catalog cache and in-flight request deduplication use release, locale and namespace", async ()=>{
  let fetchCount = 0;
  let releaseRequest;
  const held = new Promise(resolve=>{ releaseRequest = resolve; });
  const instance = runtime(async ()=>{
    fetchCount += 1;
    await held;
    return response(catalog("en", "common"));
  });
  const first = instance.loadNamespace({locale:"en", surface:"ui", namespace:"common"});
  const second = instance.loadNamespace({locale:"en", surface:"ui", namespace:"common"});
  assert.equal(fetchCount, 1);
  releaseRequest();
  assert.deepEqual((await first).messages, (await second).messages);
  await instance.loadNamespace({locale:"en", surface:"ui", namespace:"common"});
  assert.equal(fetchCount, 1, "resolved catalog is cached");
  instance.clearCache();
  await instance.loadNamespace({locale:"en", surface:"ui", namespace:"common"});
  assert.equal(fetchCount, 2, "clearCache starts a fresh request");
});

test("network failure falls back to EN without caching the failure", async ()=>{
  const attempts = [];
  const instance = runtime(async url=>{
    attempts.push(url);
    if(url.includes("/pl/")) throw new Error("offline");
    return response(catalogForUrl(url));
  });
  const loaded = await instance.loadNamespace({locale:"pl", surface:"ui", namespace:"common"});
  assert.equal(loaded.locale, "en");
  assert.equal(loaded.fallback, true);
  assert.equal(loaded.fallbackReason, "CATALOG_NETWORK_ERROR");
  assert.deepEqual(attempts.map(url=>new URL(url).pathname), [
    "/i18n/catalogs/pl/common.json",
    "/i18n/catalogs/en/common.json"
  ]);
});

test("CV and public bundles fall back atomically and never expose partial mixed-language exports", async ()=>{
  const requests = [];
  const instance = runtime(async url=>{
    requests.push(new URL(url).pathname);
    if(url.includes("/pl/cv.json") || url.includes("/pl/public.json")) return response(null, 503);
    return response(catalogForUrl(url));
  });

  for(const [surface, namespace] of [["cv", "cv"], ["public", "public"]]){
    let ready;
    const result = await instance.loadLatestChoice({
      surface,
      explicit:"pl",
      namespaces:[namespace],
      onReady:value=>{ ready = value; }
    });
    assert.equal(result.complete, true);
    assert.equal(result.packageLocale, "en");
    assert.equal(result.resolution.locale, "en");
    assert.equal(result.resolution.catalogFallback, true);
    assert.deepEqual(result.catalogs.common, catalog("en", "common"));
    assert.deepEqual(result.catalogs[namespace], catalog("en", namespace));
    assert.deepEqual(result.catalogs.terms, catalog("en", "terms"));
    assert.equal(ready, result, "only the complete single-language package becomes export-ready");
  }
  assert.ok(requests.includes("/i18n/catalogs/pl/common.json"));
  assert.ok(requests.includes("/i18n/catalogs/en/common.json"));

  let exportReady = false;
  const incomplete = runtime(async url=>{
    if(url.endsWith("/common.json")) return response(catalogForUrl(url));
    return response(null, 503);
  });
  await assert.rejects(
    incomplete.loadLatestChoice({
      surface:"cv",
      explicit:"pl",
      namespaces:["cv"],
      onReady:()=>{ exportReady = true; }
    }),
    error=>error.code === "CATALOG_PACKAGE_INCOMPLETE" && error.failures.length === 2
  );
  assert.equal(exportReady, false, "an incomplete requested and fallback package cannot enable export");
});

test("rapid locale switching exposes only the latest choice as current", async ()=>{
  let releasePolish;
  const polishHeld = new Promise(resolve=>{ releasePolish = resolve; });
  const ready = [];
  const instance = runtime(async url=>{
    if(url.includes("/pl/")){
      await polishHeld;
      return response(catalogForUrl(url));
    }
    return response(catalogForUrl(url));
  });
  const polish = instance.loadLatestChoice({
    surface:"ui",
    explicit:"pl",
    namespaces:["common"],
    onReady:result=>ready.push(result.resolution.locale)
  });
  const english = instance.loadLatestChoice({
    surface:"ui",
    explicit:"en",
    namespaces:["common"],
    onReady:result=>ready.push(result.resolution.locale)
  });
  const englishResult = await english;
  releasePolish();
  const polishResult = await polish;
  assert.equal(englishResult.stale, false);
  assert.equal(polishResult.stale, true);
  assert.deepEqual(ready, ["en"]);
});

test("message formatting accepts named scalars and escapes placeholder values", ()=>{
  assert.equal(
    i18n.formatMessage("Hello, {name}. You have {count} jobs.", {name:'<img src=x onerror="x">', count:2}),
    "Hello, &lt;img src=x onerror=&quot;x&quot;&gt;. You have 2 jobs."
  );
  assert.throws(()=>i18n.formatMessage("Hello, {name}", {}), error=>error.code === "MISSING_PLACEHOLDER");
  assert.throws(()=>i18n.formatMessage("Hello, {name}", {name:{unsafe:true}}), error=>error.code === "INVALID_PLACEHOLDER_VALUE");
  assert.throws(()=>i18n.formatMessage("<strong>{name}</strong>", {name:"Driver"}), error=>error.code === "HTML_TEMPLATE");
  assert.throws(()=>i18n.formatMessage("{count, plural, one {job}}", {count:1}), error=>error.code === "UNSUPPORTED_MESSAGE_GRAMMAR");
});

test("legal catalogs remain fail-closed without an exact enabled approval", async ()=>{
  const instance = runtime(async ()=>response({meta:{}, messages:{}}));
  assert.equal(instance.isLegalApproved({locale:"en", jurisdiction:"PL", revision:"2026-11-30"}), false);
  await assert.rejects(
    instance.loadNamespace({
      locale:"en",
      surface:"ui",
      namespace:"legal",
      legal:{locale:"en", jurisdiction:"PL", revision:"2026-11-30"}
    }),
    error=>error.code === "LEGAL_NOT_APPROVED"
  );
});

test("legal cache and request deduplication are isolated by locale, jurisdiction and approved revision", async ()=>{
  const legalRegistry = clone(registry);
  legalRegistry.locales.en.catalogs.legal = "./catalogs/en/legal.json";
  legalRegistry.locales.pl.catalogs.legal = "./catalogs/pl/legal.json";
  const legalContract = clone(contract);
  legalContract.namespaces.legal.requiredKeys = ["text"];
  legalContract.namespaces.legal.placeholders = {text:[]};
  legalContract.legalPolicy.enabled = true;
  legalContract.legalPolicy.approvals = [
    {locale:"en", jurisdiction:"PL", revision:"2026-11-30.1", enabled:true},
    {locale:"en", jurisdiction:"PL", revision:"2026-11-30.2", enabled:true},
    {locale:"en", jurisdiction:"DE", revision:"2026-11-30.1", enabled:true},
    {locale:"pl", jurisdiction:"PL", revision:"2026-11-30.1", enabled:true}
  ];
  const payloads = [
    {meta:{locale:"en", jurisdiction:"PL", revision:"2026-11-30.1"}, messages:{text:"EN PL r1"}},
    {meta:{locale:"en", jurisdiction:"PL", revision:"2026-11-30.2"}, messages:{text:"EN PL r2"}},
    {meta:{locale:"en", jurisdiction:"DE", revision:"2026-11-30.1"}, messages:{text:"EN DE r1"}},
    {meta:{locale:"pl", jurisdiction:"PL", revision:"2026-11-30.1"}, messages:{text:"PL PL r1"}}
  ];
  let fetchCount = 0;
  const instance = runtime(async ()=>response(payloads[fetchCount++]), {
    registry:legalRegistry,
    contract:legalContract
  });
  async function load(locale, jurisdiction, revision){
    return instance.loadNamespace({
      locale,
      surface:"ui",
      namespace:"legal",
      legal:{locale, jurisdiction, revision}
    });
  }

  assert.equal((await load("en", "PL", "2026-11-30.1")).messages.text, "EN PL r1");
  assert.equal((await load("en", "PL", "2026-11-30.2")).messages.text, "EN PL r2");
  assert.equal((await load("en", "DE", "2026-11-30.1")).messages.text, "EN DE r1");
  assert.equal((await load("pl", "PL", "2026-11-30.1")).messages.text, "PL PL r1");
  assert.equal(fetchCount, 4, "each exact approved tuple has its own cache entry");

  assert.equal((await load("en", "PL", "2026-11-30.1")).messages.text, "EN PL r1");
  assert.equal((await load("en", "PL", "2026-11-30.2")).messages.text, "EN PL r2");
  assert.equal((await load("en", "DE", "2026-11-30.1")).messages.text, "EN DE r1");
  assert.equal((await load("pl", "PL", "2026-11-30.1")).messages.text, "PL PL r1");
  assert.equal(fetchCount, 4, "only the same tuple may reuse a legal catalog");

  await assert.rejects(load("en", "PL", "2026-11-30.3"), error=>error.code === "LEGAL_NOT_APPROVED");
  await assert.rejects(
    instance.loadNamespace({
      locale:"en",
      surface:"ui",
      namespace:"legal",
      legal:{locale:"pl", jurisdiction:"PL", revision:"2026-11-30.1"}
    }),
    error=>error.code === "LEGAL_LOCALE_MISMATCH"
  );
  assert.equal(fetchCount, 4, "unapproved or mismatched legal requests fail before network access");
});

test("bootstrap requests only the two fixed configuration files", async ()=>{
  const requested = [];
  const instance = await i18n.bootstrap({
    baseUrl:"https://roadline.invalid/i18n/",
    fetch:async url=>{
      requested.push(url);
      if(url.endsWith("/locales.json")) return response(registry);
      if(url.endsWith("/catalog-contract.json")) return response(contract);
      throw new Error(`unexpected URL ${url}`);
    }
  });
  assert.deepEqual(requested, [
    "https://roadline.invalid/i18n/locales.json",
    "https://roadline.invalid/i18n/catalog-contract.json"
  ]);
  assert.equal(instance.resolveLocale({surface:"cv", explicit:"UA"}).locale, "uk");
});

test("repository validator requires every approved Task 04 catalog without a missing-catalog exemption", ()=>{
  const summary = validator.validateRepository(root);
  assert.deepEqual(summary, {
    locales:5,
    enabledLocales:4,
    registeredCatalogs:24,
    validatedCatalogs:24,
    transitionalMissingCatalogs:0,
    conceptGroups:23,
    concepts:121
  });
  assert.equal(contract.catalogPolicy.required, true);
  assert.deepEqual(contract.catalogPolicy.requiredNamespaces, ["common", "landing", "companies", "cv", "public", "terms"]);
  assert.deepEqual(contract.namespaces.companies.approvedLocales, ["en"]);
  assert.match(contract.catalogPolicy.transition, /Companies.*EN only/);
});

test("strict JSON reader rejects duplicate keys, BOM, malformed UTF-8 and invalid JSON", t=>{
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "roadline-i18n-json-"));
  t.after(()=>fs.rmSync(temporary, {recursive:true, force:true}));
  const fixtures = [
    ["duplicate.json", Buffer.from('{"key":1,"key":2}'), /duplicate object key/],
    ["bom.json", Buffer.from([0xef, 0xbb, 0xbf, 0x7b, 0x7d]), /BOM/],
    ["utf8.json", Buffer.from([0x7b, 0x22, 0x78, 0x22, 0x3a, 0x22, 0xc3, 0x28, 0x22, 0x7d]), /malformed UTF-8/],
    ["invalid.json", Buffer.from('{"key":}'), /invalid JSON value/]
  ];
  for(const [name, contents, expected] of fixtures){
    const filePath = path.join(temporary, name);
    fs.writeFileSync(filePath, contents);
    assert.throws(()=>validator.readStrictJson(filePath), expected);
  }
});

test("registry validation rejects bad tags, aliases, traversal and enabled de", ()=>{
  const cases = [
    [draft=>{ draft.defaultLocale = "pl"; }, /must remain en/],
    [draft=>{ draft.locales.en.tag = "../"; }, /valid locale tag/],
    [draft=>{ draft.aliases["../"] = "uk"; }, /invalid locale alias/],
    [draft=>{ draft.locales.en.catalogs.common = "./catalogs/../outside.json"; }, /unsafe path/],
    [draft=>{ draft.locales.pl.catalogs.companies = "./catalogs/pl/companies.json"; }, /unapproved companies catalog path/],
    [draft=>{ draft.locales.de.enabled.ui = true; }, /missing the landing catalog path|de must remain disabled/]
  ];
  for(const [mutate, expected] of cases){
    const draft = clone(registry);
    mutate(draft);
    assert.throws(()=>validator.validateRegistry(draft, contract, root), expected);
  }
});

test("catalog validation rejects required-key and placeholder drift", ()=>{
  const draft = clone(contract);
  draft.namespaces.common.requiredKeys = ["welcome"];
  draft.namespaces.common.placeholders = {welcome:["name"]};
  const registration = {locale:"en", namespace:"common"};
  assert.throws(
    ()=>validator.validateCatalog({}, registration, draft, "fixture.json"),
    /missing required key welcome/
  );
  assert.throws(
    ()=>validator.validateCatalog({welcome:"Welcome"}, registration, draft, "fixture.json"),
    /missing or extra placeholders/
  );
  assert.throws(
    ()=>validator.validateCatalog({welcome:"Welcome {name} {extra}"}, registration, draft, "fixture.json"),
    /missing or extra placeholders/
  );
  assert.doesNotThrow(
    ()=>validator.validateCatalog({welcome:"Welcome {name}"}, registration, draft, "fixture.json")
  );
});

test("legal policy validation rejects unapproved status and metadata mismatches", ()=>{
  const invalidPolicy = clone(contract);
  invalidPolicy.legalPolicy.approvals.push({
    locale:"en",
    jurisdiction:"PL",
    revision:"2026-11-30",
    enabled:true
  });
  assert.throws(()=>validator.validateContract(invalidPolicy, registry), /cannot be enabled/);

  const approved = clone(contract);
  approved.legalPolicy.enabled = true;
  approved.legalPolicy.approvals.push({
    locale:"en",
    jurisdiction:"PL",
    revision:"2026-11-30",
    enabled:true
  });
  const registration = {locale:"en", namespace:"legal"};
  assert.throws(
    ()=>validator.validateCatalog({
      meta:{locale:"en", jurisdiction:"DE", revision:"2026-11-30"},
      messages:{}
    }, registration, approved, "legal.json"),
    /not approved/
  );
  assert.doesNotThrow(()=>validator.validateCatalog({
    meta:{locale:"en", jurisdiction:"PL", revision:"2026-11-30"},
    messages:{}
  }, registration, approved, "legal.json"));
});

test("Task 04 pages use the shared runtime while the CV bridge and storage keys stay compatible", ()=>{
  const staticPages = ["index.html", "drivers.html", "companies.html"]
    .map(relative=>fs.readFileSync(path.join(root, relative), "utf8"))
    .join("\n");
  const cvProduction = ["cv/index.html", "cv/cv.js", "cv/cv-model.js"]
    .map(relative=>fs.readFileSync(path.join(root, relative), "utf8"))
    .join("\n");
  assert.match(staticPages, /i18n\/runtime\.js/);
  assert.match(staticPages, /i18n\/site\.js/);
  assert.doesNotMatch(staticPages, /data-lang(?:-inline)?=/);
  assert.doesNotMatch(cvProduction, /i18n\/runtime\.js|RoadlineI18n/);
  assert.match(cvProduction, /catalog-bundles\.js/);
  assert.match(cvProduction, /catalog-bridge\.js/);
  assert.match(cvProduction, /RoadlineCatalogBridge/);
  assert.match(fs.readFileSync(path.join(root, "i18n", "site.js"), "utf8"), /roadline_lang/);
  assert.match(cvProduction, /roadline_cv_profile_v2/);
});
