#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const {chromium} = process.env.ROADLINE_NODE_MODULES
  ? require(path.join(process.env.ROADLINE_NODE_MODULES, "playwright")) : require("playwright");
const fixtures = require("./fixtures/localization-2/profiles.json");
const root = path.resolve(__dirname, "..");
const origin = "http://127.0.0.1:8431";
const url = origin + "/cv/pilot/";
const files = [
  "cv/pilot/projection.mjs","cv/pilot/document.mjs",
  "cv/pilot/index.html","cv/pilot/editor.css","cv/pilot/editor.mjs","cv/pilot/form.mjs","cv/pilot/messages.mjs",
  "cv/driver-profile-browser.mjs","cv/cv-model.js","cv/driver-profile-v3.js","cv/driver-profile-storage.js",
  "cv/driver-profile-database.js","cv/driver-profile-migration-core.js","i18n/catalog-bridge.js",
  "i18n/format.js","i18n/catalog-bundles.js"
];
const mime = {".html":"text/html",".css":"text/css",".mjs":"text/javascript",".js":"text/javascript"};
const faults = [];
async function setup(browser, width, locale = "en") {
  const context = await browser.newContext({viewport:{width, height:800}, isMobile:width < 400, hasTouch:width < 400, locale});
  context.setDefaultTimeout(7500);
  context.on("page", page => {
    page.on("pageerror", () => faults.push("page error"));
    page.on("console", msg => { if (msg.type() === "error" || /PRIVATE_/.test(msg.text())) faults.push("console"); });
  });
  await context.route("**/*", route => {
    const target = new URL(route.request().url());
    const file = target.pathname === "/cv/pilot/" ? "cv/pilot/index.html" : target.pathname.slice(1);
    if (target.origin !== origin || target.search || !files.includes(file) || route.request().method() !== "GET") {
      faults.push("unexpected request");
      return route.abort();
    }
    return route.fulfill({path:path.join(root, file), contentType:mime[path.extname(file)]});
  });
  return context;
}
async function open(context) {
  const page = await context.newPage();
  await page.goto(url);
  await page.waitForSelector("#locale-select");
  return page;
}
const read = page => page.evaluate(async () => {
  const {createStorage} = await import("/cv/driver-profile-browser.mjs");
  return createStorage().read();
});
async function idle(page) { await page.waitForFunction(() => !document.querySelector("main").inert); }
async function save(page) {
  await page.click("#save");
  await idle(page);
  assert.equal(await page.locator("#errors").textContent(), "");
  assert.ok(await page.locator("#status").textContent());
  return (await read(page)).profile;
}
async function panel(page, id) {
  if (!await page.locator("#" + id).evaluate(el => el.open)) await page.locator("#" + id + " > summary").click();
}
async function confirmAction(page, id, accept) {
  page.once("dialog", dialog => accept ? dialog.accept() : dialog.dismiss());
  await page.click("#" + id);
  await idle(page);
}
async function capture(page, name) {
  const dir = process.env.ROADLINE_EDITOR_SCREENSHOTS;
  if (!dir) return;
  fs.mkdirSync(dir, {recursive:true});
  await page.screenshot({path:path.join(dir, name + ".png"), fullPage:true});
}

async function newProfiles(browser) {
  for (const [index, category] of ["B","BE","C","CE"].entries()) {
    const locale = ["en","pl","ru","uk"][index];
    const width = [360,375,390,1280][index];
    const ctx = await setup(browser, width, locale);
    const page = await open(ctx);
    assert.deepEqual(await page.locator("#locale-select option").evaluateAll(items => items.map(i => i.value)), ["ru","pl","en","uk"]);
    assert.equal(await page.locator("html").getAttribute("lang"), locale);
    assert.equal((await read(page)).state, "empty");
    assert.equal((await save(page)).licences.entries.length, 0);
    await page.selectOption("#licence-" + category, "valid");
    if (category === "B") await page.check("#licence-B-b_code_96");
    await page.fill("#identity-cvName", "Alex Example");
    await page.check("#interest-ce_combination");
    if (width === 360) await capture(page, "mobile-identity-360");
    await page.focus("#next");
    await page.keyboard.press("Enter");
    assert.equal(await page.evaluate(() => document.activeElement.id), "screen-heading");
    await page.selectOption("#practice-BE", "none");
    await page.selectOption("#practice-C", "1_2y");
    await panel(page, "gear");
    await page.selectOption("#asset-add", "loader_crane");
    await page.selectOption("#asset-0-level", "independent");
    await page.selectOption("#asset-0-duration", "2_5y");
    assert.equal(await page.locator("#asset-add option[value=truck_mounted_forklift]").count(), 0);
    await panel(page, "operations");
    await page.selectOption("#op-add", "truck_mounted_forklift");
    await page.selectOption("#op-0-experience", "assisted");
    assert.equal(await page.inputValue("#op-0-authorization"), "");
    await page.selectOption("#op-0-authorization", "held");
    await page.click("#step-2");
    await panel(page, "training");
    await page.click("#training-record-add");
    await page.selectOption("#training-record-0-kind", "employer_authorization");
    await page.selectOption("#training-record-0-asset", "loader_crane");
    await panel(page, "cv");
    await page.selectOption("#contact-type", "email");
    await page.fill("#contact-value", "PRIVATE_SENTINEL@example.invalid");
    await page.selectOption("#cv-locale", "pl");
    await page.fill("#cv-recipient", "Synthetic short");
    const checkedIds = await page.locator('[id^="section-"]:checked').evaluateAll(items => items.map(el => el.id));
    for (const id of checkedIds) await page.uncheck("#" + id);
    await page.selectOption("#feature-mode", "custom");
    await page.check("#feature-truck_mounted_forklift");
    await page.selectOption("#cv-mode", "detailed");
    await page.selectOption("#cv-locale", "uk");
    await page.fill("#cv-recipient", "Synthetic detailed");
    await page.uncheck("#section-contact");
    const p = await save(page);
    assert.deepEqual(p.licences.entries.map(e => e.category), [category]);
    if (category === "B") assert.deepEqual(p.licences.entries[0].endorsements, ["b_code_96"]);
    assert.deepEqual(p.workInterests.roles, ["ce_combination"]);
    assert.deepEqual(p.experience.byCategory.map(e => [e.category,e.state,e.range]), [["BE","none",undefined],["C","declared","1_2y"]]);
    assert.deepEqual(p.experience.assets.map(e => [e.code,e.durationRange]), [["loader_crane","2_5y"]]);
    assert.deepEqual(p.trainingRecords.map(e => [e.kind,e.status]), [["employer_authorization","unknown"]]);
    assert.deepEqual(p.qualifications, {cpc:[],adr:[],tachographCard:null});
    assert.deepEqual(p.cvVariants.short, {locale:"pl",recipient:"Synthetic short",sections:[],featuredAssetCodes:["truck_mounted_forklift"]});
    assert.equal(p.cvVariants.detailed.locale, "uk");
    assert.equal(p.cvVariants.detailed.recipient, "Synthetic detailed");
    assert.equal(p.cvVariants.active, "detailed");
    assert.ok(!p.cvVariants.detailed.sections.includes("contact"));
    await page.reload();
    await page.waitForSelector("#save");
    assert.equal(await page.inputValue("#identity-cvName"), "Alex Example");
    for (let screen = 0; screen < 3; screen++) {
      await page.click("#step-" + screen);
      await page.locator("details").evaluateAll(items => items.forEach(item => { item.open = true; }));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), locale + " screen fits");
      assert.ok(await page.locator("input,select").evaluateAll(items => items.every(item => item.labels?.length)), "visible control labels");
    }
    await page.selectOption("#cv-mode", "short");
    await page.uncheck("#feature-truck_mounted_forklift");
    assert.deepEqual((await save(page)).cvVariants.short.featuredAssetCodes, []);
    await page.selectOption("#feature-mode", "automatic");
    assert.equal((await save(page)).cvVariants.short.featuredAssetCodes, null);
    await page.click("#step-0");
    await page.selectOption("#licence-" + (category === "CE" ? "B" : "CE"), "valid");
    assert.equal((await save(page)).licences.entries.length, 2);
    if (category === "C") {
      await page.click("#step-2");
      await panel(page, "cpc");
      await page.click("#cpc-record-add");
      await page.selectOption("#cpc-record-0-type", "eu_code_95");
      await page.selectOption("#cpc-record-0-status", "valid");
      await panel(page, "adr");
      await page.click("#adr-record-add");
      await page.check("#adr-record-0-tank");
      await panel(page, "tachograph");
      await page.selectOption("#tacho-use", "assisted");
      await panel(page, "languages");
      await page.selectOption("#lang-add", "uk");
      const diagnostic = await page.locator("#errors").textContent();
      assert.ok(diagnostic.length);
      await page.click("#step-1");
      assert.equal(await page.locator("#errors").textContent(), diagnostic);
      await page.click("#step-2");
      await panel(page, "languages");
      await page.selectOption("#lang-0-level", "operational");
      await panel(page, "preferences");
      await page.fill("#pref-baseCity", "Poznań");
      await page.check("#pref-routeTypes-international");
      await page.selectOption("#pref-rotation", "3_1");
      const updated = await save(page);
      assert.equal(updated.qualifications.cpc[0].status, "valid");
      assert.deepEqual(updated.qualifications.adr[0].specialisations, ["tank"]);
      assert.equal(updated.qualifications.tachographCard, null);
      assert.equal(updated.experience.tachographUse.state, "assisted");
      assert.equal(updated.preferences.baseCity, "Poznań");
    }
    assert.equal(page.url(), url);
    await ctx.close();
    console.log("PASS profile, CV settings, labels and layout", category, locale, width);
  }
}

async function migration(browser, version) {
  const ctx = await setup(browser, 390, "uk");
  const page = await open(ctx);
  const old = structuredClone(fixtures.validAddressedCv);
  old.cvVariants.detailed.sections = [];
  old.cvVariants.short.featuredAssetCodes = [];
  old.qualifications.ce.status = "unknown";
  old.extra = "PRIVATE_SENTINEL_RECOVERY";
  const originals = [JSON.stringify(fixtures.v1Draft.value, null, 2), JSON.stringify(old, null, 2)];
  await page.evaluate(([v1,v2]) => {
    localStorage.setItem("roadline_cv_answers_v1", v1);
    localStorage.setItem("roadline_cv_profile_v2", v2);
  }, originals);
  await page.reload();
  await page.waitForSelector("#import-v2");
  assert.ok(await page.locator("#import-v1").isVisible());
  assert.equal(await page.locator("#sources").textContent().then(s => s.includes("PRIVATE_SENTINEL")), false);
  assert.equal((await read(page)).state, "empty");
  if (version === "v2") await capture(page, "mobile-import-390");
  await confirmAction(page, "import-" + version, false);
  assert.equal((await read(page)).state, "empty");
  await confirmAction(page, "import-" + version, true);
  const imported = (await read(page)).profile;
  assert.equal(imported.migration.sourceVersion, version === "v2" ? 2 : 1);
  if (version === "v2") {
    assert.deepEqual(imported.cvVariants, old.cvVariants);
    assert.equal(await page.inputValue("#licence-CE"), "unknown");
  } else {
    assert.equal(imported.locale, "uk");
    assert.equal(imported.licences.answer, null);
    assert.equal(await page.inputValue("#licence-CE"), "unknown");
  }
  await page.fill("#identity-cvName", "Edited");
  await save(page);
  await panel(page, "recovery");
  await confirmAction(page, "rollback", false);
  assert.equal((await read(page)).profile.privateIdentity.cvName, "Edited");
  await confirmAction(page, "rollback", true);
  assert.equal((await read(page)).state, "empty");
  assert.deepEqual(await page.evaluate(() => ["roadline_cv_answers_v1","roadline_cv_profile_v2"].map(k => localStorage.getItem(k))), originals);
  await ctx.close();
  console.log("PASS explicit preview, import, rollback and original bytes", version);
}

async function racesAndRecovery(browser) {
  const ctx = await setup(browser, 375);
  await ctx.addInitScript(() => Object.defineProperty(navigator, "locks", {value:undefined}));
  const a = await open(ctx);
  await save(a);
  const b = await open(ctx);
  await b.fill("#identity-cvName", "Unsaved in second tab");
  await a.fill("#identity-cvName", "Saved in first tab");
  await save(a);
  await b.waitForFunction(() => document.querySelector("#errors").textContent.includes("stored draft changed"));
  assert.equal(await b.inputValue("#identity-cvName"), "Unsaved in second tab");
  assert.ok(await b.isDisabled("#save"));
  await b.click("#review");
  await idle(b);
  assert.match(await b.locator("#recovery").textContent(), /Saved in first tab/);
  await confirmAction(b, "reload", false);
  assert.equal(await b.inputValue("#identity-cvName"), "Unsaved in second tab");
  await confirmAction(b, "reload", true);
  assert.equal(await b.inputValue("#identity-cvName"), "Saved in first tab");
  await a.evaluate(async () => {
    const {keys} = await import("/cv/driver-profile-browser.mjs");
    const db = RoadlineDriverDatabase(keys);
    const pair = await db.readPair();
    await db.replace(pair, ["{",pair[1]], () => {});
  });
  await b.reload();
  await b.waitForSelector("#restore");
  await confirmAction(b, "restore", false);
  assert.equal((await read(b)).state, "attention-required");
  await confirmAction(b, "restore", true);
  assert.equal((await read(b)).profile.privateIdentity.cvName, "");
  await panel(b, "recovery");
  await confirmAction(b, "rollback", true);
  assert.match(await b.locator("#errors").textContent(), /no imported source/);
  await confirmAction(b, "erase", false);
  assert.equal((await read(b)).state, "ready");
  await confirmAction(b, "erase", true);
  assert.equal((await read(b)).state, "empty");
  await ctx.close();
  console.log("PASS two tabs without Web Locks, unsaved conflict review, verified recovery and confirmed deletion");
}

async function failures(browser) {
  const ctx = await setup(browser, 360);
  const page = await open(ctx);
  const initial = await read(page);
  await page.fill("#identity-cvName", "Keep my input");
  await page.evaluate(() => {
    window.originalPut = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = () => { throw new DOMException("Test", "QuotaExceededError"); };
  });
  await page.click("#save");
  await idle(page);
  assert.match(await page.locator("#errors").textContent(), /Storage is full/);
  assert.equal((await read(page)).token, initial.token);
  assert.equal(await page.inputValue("#identity-cvName"), "Keep my input");
  await page.evaluate(() => { IDBObjectStore.prototype.put = window.originalPut; });
  await save(page);
  await page.evaluate(async () => {
    const {keys} = await import("/cv/driver-profile-browser.mjs");
    const db = RoadlineDriverDatabase(keys);
    const pair = await db.readPair();
    await db.replace(pair, [pair[0],null], () => {});
  });
  await page.reload();
  await page.waitForSelector("#repair");
  assert.ok(await page.isDisabled("#save"));
  await confirmAction(page, "repair", true);
  assert.equal((await read(page)).state, "ready");
  await page.evaluate(async () => {
    const {keys} = await import("/cv/driver-profile-browser.mjs");
    const db = RoadlineDriverDatabase(keys);
    const pair = await db.readPair();
    await db.replace(pair, [pair[0], JSON.stringify({storageVersion:2})], () => {});
  });
  await page.reload();
  await page.waitForSelector("#save");
  assert.match(await page.locator("#errors").textContent(), /newer version/);
  assert.ok(await page.isDisabled("#save"));
  assert.equal(await page.locator("#erase").count(), 0);
  await ctx.close();
  const denied = await setup(browser, 390);
  await denied.addInitScript(() => { IDBFactory.prototype.open = () => { throw new DOMException("Test", "SecurityError"); }; });
  const blocked = await open(denied);
  assert.match(await blocked.locator("#errors").textContent(), /access was denied/);
  assert.equal(await blocked.locator("#save").count(), 0);
  await denied.close();
  console.log("PASS quota, retry, unsupported storage version and denied access");
}

async function changedSourcesAndMissedNotifications(browser) {
  const ctx = await setup(browser, 360);
  await ctx.addInitScript(() => { window.BroadcastChannel = undefined; });
  const a = await open(ctx);
  await a.evaluate(() => {
    localStorage.setItem("roadline_cv_profile_v2", '{"schemaVersion":2}');
    localStorage.setItem("roadline_cv_answers_v1", "{");
  });
  await a.reload();
  await a.waitForSelector("#import-v2");
  assert.match(await a.locator("#sources").textContent(), /cannot be read/);
  await a.evaluate(() => localStorage.setItem("roadline_cv_profile_v2", '{"schemaVersion":2,"locale":"pl"}'));
  await confirmAction(a, "import-v2", true);
  assert.match(await a.locator("#errors").textContent(), /source changed/);
  assert.equal((await read(a)).state, "empty");
  await a.click("#blank");
  await save(a);
  const b = await open(ctx);
  await b.fill("#identity-cvName", "Keep my stale edit");
  await a.fill("#identity-cvName", "Committed elsewhere");
  await save(a);
  await b.click("#save");
  await idle(b);
  assert.match(await b.locator("#errors").textContent(), /stored draft changed/);
  assert.equal(await b.inputValue("#identity-cvName"), "Keep my stale edit");
  assert.equal((await read(b)).profile.privateIdentity.cvName, "Committed elsewhere");
  await confirmAction(b, "reload", true);
  await b.locator("#identity-cvName").fill("x".repeat(520 * 1024));
  await b.click("#save");
  await idle(b);
  assert.match(await b.locator("#errors").textContent(), /size limit/);
  assert.equal((await read(b)).profile.privateIdentity.cvName, "Committed elsewhere");
  await ctx.close();
  console.log("PASS malformed and changed sources, missed notification, stale save and oversized draft");
}

module.exports = {setup, open, read, faults, panel};
if (require.main === module) (async () => {
  const browser = await chromium.launch({executablePath:process.env.BROWSER_EXE ||
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", headless:true});
  try {
    console.log("Chromium", browser.version());
    await newProfiles(browser);
    await migration(browser,"v1");
    await migration(browser,"v2");
    await racesAndRecovery(browser);
    await failures(browser);
    await changedSourcesAndMissedNotifications(browser);
    assert.deepEqual(faults, []);
    console.log("PASS private inputs produced no unexpected network requests, URLs or console output");
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
