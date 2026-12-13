#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const {chromium} = process.env.ROADLINE_NODE_MODULES
  ? require(path.join(process.env.ROADLINE_NODE_MODULES, "playwright")) : require("playwright");
const {migrateV1, migrateV2} = require("../cv/driver-profile-migration.js");
const fixtures = require("./fixtures/localization-2/profiles.json");

// Route only the public module files into two real, same-origin browser documents.
const origin = "http://127.0.0.1:8383";
const assets = new Set(["/cv/driver-profile-browser.mjs", "/i18n/format.js", "/i18n/catalog-bundles.js",
  "/cv/cv-model.js", "/cv/driver-profile-v3.js", "/cv/driver-profile-migration-core.js",
  "/cv/driver-profile-database.js", "/cv/driver-profile-storage.js"]);
async function main(){
  const browser = await chromium.launch({executablePath:process.env.BROWSER_EXE ||
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", headless:true});
  try{
    const context = await browser.newContext();
    const unexpected = [];
    await context.route("**/*", route => {
      const url = new URL(route.request().url());
      if(url.origin === origin && !url.search && route.request().method() === "GET"){
        if(url.pathname === "/") return route.fulfill({contentType:"text/html", body:"<!doctype html><title>Storage test</title>"});
        if(assets.has(url.pathname)) return route.fulfill({contentType:"text/javascript",
          path:path.join(__dirname, "..", url.pathname)});
      }
      unexpected.push("unexpected request");
      return route.abort();
    });
    async function open(page){
      await page.goto(origin);
      await page.evaluate(async () => {
        window.entry = await import("/cv/driver-profile-browser.mjs");
        window.api = entry.createStorage();
      });
    }
    const a = await context.newPage();
    const b = await context.newPage();
    await Promise.all([open(a), open(b)]);
    const v1 = {...fixtures.v1Draft.value, extra:"Синтетичний Łódź 🚚"};
    const v2 = structuredClone(fixtures.validAddressedCv);
    v2.cvVariants.short.sections = [];
    v2.cvVariants.detailed.sections = ["contact", "history"];
    v2.cvVariants.short.recipient = "Short synthetic";
    v2.cvVariants.detailed.recipient = "Detailed synthetic";
    v2.privateRecoveryOnly = "Synthetic private extension";
    const original = [JSON.stringify(v1, null, 2), JSON.stringify(v2, null, 2)];
    await a.evaluate(([one, two]) => {
      localStorage.setItem(entry.keys.v1, one);
      localStorage.setItem(entry.keys.v2, two);
    }, original);
    for(const [version, expected] of [["v1", migrateV1(v1, "uk")], ["v2", migrateV2(v2)]]){
      const preview = await a.evaluate(version => api.previewMigration(version, "uk"), version);
      assert.deepEqual(preview.profile, expected);
      const pure = await a.evaluate(([version, raw]) => version === "v1" ? entry.migrateV1(raw, "uk") : entry.migrateV2(raw),
        [version, version === "v1" ? v1 : v2]);
      assert.deepEqual(pure, expected);
    }
    assert.equal(await a.evaluate(() => localStorage.length), 2);
    await b.evaluate(() => {
      window.notifications = [];
      window.unsubscribe = api.subscribe(event => notifications.push(event));
    });
    assert.equal(await a.evaluate(async () => {
      const p = await api.previewMigration("v2");
      return (await api.migrate("v2", p.fingerprint, (await api.read()).token)).revision;
    }), 1);
    await b.waitForFunction(() => notifications.some(e => e.key === entry.keys.primary));
    assert.equal(await b.evaluate(() => notifications.every(e => Object.keys(e).join() === "key")), true);
    await b.evaluate(() => unsubscribe());
    for(const page of [a, b]) await page.evaluate(async () => { window.saved = await api.read(); });
    const results = await Promise.all([a, b].map((page, i) => page.evaluate(i => {
      saved.profile.privateIdentity.cvName = "Synthetic " + i;
      return api.writeDraft(saved.profile, saved.token);
    }, i)));
    assert.equal(results.filter(r => r.revision === 2).length, 1);
    assert.equal(results.filter(r => r.code === "conflict").length, 1);
    await open(b);
    const reloaded = await b.evaluate(() => api.read());
    assert.equal(reloaded.profile.privateIdentity.cvName, "Synthetic " + results.findIndex(r => r.ok));
    assert.deepEqual(reloaded.profile.cvVariants, migrateV2(v2).cvVariants);
    assert.deepEqual(reloaded.profile.migration.sourceRecord, v2);
    // Fail the primary request after the backup put was queued. Real IndexedDB
    // must discard both changes and the old observation must remain usable.
    const interrupted = await a.evaluate(async saved => {
      const put = IDBObjectStore.prototype.put;
      const attempted = [];
      try{
        IDBObjectStore.prototype.put = function(value, key){
          attempted.push(key);
          if(key === entry.keys.primary) throw new DOMException("Synthetic failure", "QuotaExceededError");
          return put.call(this, value, key);
        };
        return {result:await api.writeDraft(saved.profile, saved.token), attempted};
      }finally{ IDBObjectStore.prototype.put = put; }
    }, reloaded);
    assert.deepEqual(interrupted, {result:{ok:false, code:"quota-exceeded"},
      attempted:["roadline_cv_profile_v3_backup", "roadline_cv_profile_v3"]});
    assert.equal(await b.evaluate(async () => (await api.read()).token), reloaded.token);
    const fallback = await Promise.all([a, b].map(page => page.evaluate(s =>
      entry.createStorage({locks:null}).writeDraft(s.profile, s.token), reloaded)));
    assert.equal(fallback.filter(r => r.revision === 3).length, 1);
    assert.equal(fallback.filter(r => r.code === "conflict").length, 1);
    await a.evaluate(async () => {
      const db = RoadlineDriverDatabase(entry.keys);
      const pair = await db.readPair();
      await db.replace(pair, ["{", pair[1]], () => {});
    });
    assert.deepEqual(await b.evaluate(async () => {
      const s = await api.read();
      return [s.primary.state, await api.restore(s.token)];
    }), ["malformed-json", {ok:true, revision:3}]);
    assert.deepEqual(await b.evaluate(async () => api.rollback((await api.read()).token)), {ok:true, state:"empty"});
    assert.equal(await a.evaluate(async () => (await api.read()).state), "empty");
    assert.deepEqual(await a.evaluate(() => [
      localStorage.length, localStorage.getItem(entry.keys.v1), localStorage.getItem(entry.keys.v2)
    ]), [2, ...original]);
    assert.deepEqual(unexpected, []);
    process.stdout.write("PASS: browser module parity, independent CV settings, two-tab race, notification privacy, reload, fallback, recovery, rollback and legacy bytes.\n");
  }finally{ await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
