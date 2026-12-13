"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {spawnSync} = require("node:child_process");
const {chromium} = process.env.ROADLINE_NODE_MODULES
  ? require(path.join(process.env.ROADLINE_NODE_MODULES,"playwright")) : require("playwright");
const {setup, open, read, faults, panel} = require("./browser-driver-profile-editor.cjs");
const {pilotProfile, longProfile} = require("./fixtures/driver-profile-2/pilot-cv.cjs");
const legacy = require("./fixtures/localization-2/profiles.json");
const dir = path.join(__dirname,"..","tmp","pdfs","issue-42");
const manifest = [];
fs.mkdirSync(dir,{recursive:true});

async function loaded(browser, profile, source) {
  const ctx = await setup(browser, 900, "en");
  // Replace only the interactive system dialog. The export button, validation,
  // print document, suggested title and Chromium PDF compositor all run normally.
  await ctx.addInitScript(() => { window.print = () => { window.printRequests = (window.printRequests || 0) + 1; }; });
  const page = await open(ctx);
  if (source) {
    await page.evaluate(({key,raw}) => localStorage.setItem(key,JSON.stringify(raw)),source);
    await page.reload();
    page.once("dialog", dialog => dialog.accept());
    await page.click("#import-" + source.version);
    await page.waitForSelector("#save");
  } else if (profile) {
    const result = await page.evaluate(async p => {
      const {createStorage} = await import("/cv/driver-profile-browser.mjs");
      const store = createStorage();
      return store.writeDraft(p, (await store.read()).token);
    }, {...profile,migration:null});
    assert.ok(result.ok,result.code);
    await page.reload();
  }
  await page.click("#step-2");
  return {ctx,page};
}
async function pdf(page, id, pages, forbidden = ["PRIVATE_"], expected = []) {
  const preview = page.locator("#cv-preview");
  const content = await preview.innerText();
  for (const word of forbidden) assert.ok(!content.includes(word), id + " private preview");
  for (const word of expected) assert.ok(content.includes(word), id + " missing visible fact " + word);
  const title = "Roadline-CV-" + await preview.getAttribute("data-mode") + "-" + await preview.getAttribute("lang");
  await page.click("#export-pdf");
  assert.equal(await page.title(),title);
  assert.equal(await page.locator("#cv-print").textContent(),await preview.textContent());
  if (["C-short","long-detailed"].includes(id)) {
    await preview.scrollIntoViewIfNeeded();
    await (id === "C-short" ? preview : page).screenshot({path:path.join(dir,id + ".png")});
  }
  await page.pdf({path:path.join(dir,id + ".pdf"), printBackground:true, preferCSSPageSize:true, displayHeaderFooter:false});
  assert.equal(await page.locator("#cv-print").textContent(),"", "afterprint clears private document");
  manifest.push({id,pages,title,content,forbidden});
  assert.equal(new URL(page.url()).pathname,"/cv/pilot/");
  assert.equal(new URL(page.url()).search + new URL(page.url()).hash,"");
}

async function main() {
  const browser = await chromium.launch({executablePath:process.env.BROWSER_EXE ||
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",headless:true});
  try {
    console.log("Chromium",browser.version());
    for (const [i,category] of ["B","BE","C","CE"].entries()) {
      const {ctx,page} = await loaded(browser,pilotProfile(category, ["en","pl","ru","uk"][i]));
      await pdf(page,category + "-short",1,["PRIVATE_"],["Łódź","Олексій"]);
      if (category === "BE") {
        await panel(page,"cv");
        await page.fill("#cv-recipient","Local unsaved recipient");
        assert.ok((await page.locator("#preview-state").innerText()).length);
        await pdf(page,"unsaved-short",1,["PRIVATE_"],["Local unsaved recipient"]);
        await page.selectOption("#cv-mode","detailed");
        assert.equal(await page.inputValue("#cv-recipient"), "Detailed Fleet");
        await pdf(page,"disclosed-detailed",1,["PRIVATE_RECOVERY","PRIVATE_METADATA","PRIVATE_ALIAS","PRIVATE_EXTENSION","Local unsaved recipient"],
          ["PRIVATE_EMPLOYER","PRIVATE_CONTACT@example.invalid","PRIVATE_TIME"]);
        await page.selectOption("#cv-mode","short");
        const selected = await page.locator('[id^="section-"]:checked').evaluateAll(nodes => nodes.map(node => node.id));
        for (const id of selected) await page.uncheck("#" + id);
        assert.equal(await page.locator("#cv-preview section").count(),0);
        await pdf(page,"empty-mask",1,["PRIVATE_","Łódź"],["Local unsaved recipient"]);
        assert.equal((await read(page)).profile.cvVariants.short.recipient,"Transport Europa");
      }
      await ctx.close();
    }
    const long = await loaded(browser,longProfile());
    await long.page.selectOption("#cv-mode","detailed");
    await pdf(long.page,"long-detailed","multiple",["PRIVATE_"],["Koniec7","Koniec14"]);
    await long.page.selectOption("#cv-mode","short");
    await panel(long.page,"cv");
    await long.page.check("#section-history");
    await pdf(long.page,"long-short","multiple",["PRIVATE_"],["Koniec7","Koniec14"]);
    await long.ctx.close();
    for (const version of ["v1","v2"]) {
      const raw = structuredClone(version === "v1" ? legacy.v1Draft.value : legacy.validAddressedCv);
      raw.extension = "PRIVATE_RECOVERY";
      raw.migration = {note:"PRIVATE_METADATA"};
      if (version === "v2") {
        raw.experience.employmentHistory[0].employer = "PRIVATE_EMPLOYER";
        raw.privateIdentity.contact.value = "PRIVATE_CONTACT@example.invalid";
        raw.cvVariants.short.sections = ["qualifications","experience"];
      }
      const key = version === "v1" ? legacy.v1Draft.storageKey : "roadline_cv_profile_v2";
      const {ctx,page} = await loaded(browser,null,{key,raw,version});
      if (version === "v1") {
        await page.click("#export-pdf");
        assert.ok(await page.locator("#export-errors").innerText());
        assert.equal(await page.evaluate(() => window.printRequests || 0),0);
        await page.click("#step-0");
        await page.selectOption("#licence-CE","expired");
        await page.click("#step-2");
      }
      await pdf(page,version + "-short",1,["PRIVATE_"]);
      assert.equal(await page.evaluate(k => localStorage.getItem(k),key),JSON.stringify(raw));
      await ctx.close();
    }
    const blank = await loaded(browser);
    await blank.page.click("#export-pdf");
    assert.match(await blank.page.locator("#export-errors").innerText(),/Declare a licence.*CV name.*valid contact/s);
    assert.equal(await blank.page.evaluate(() => window.printRequests || 0),0);
    assert.equal(await blank.page.locator("#cv-print").textContent(),"");
    assert.equal((await read(blank.page)).state,"empty");
    await blank.ctx.close();
    assert.deepEqual(faults,[]);
  } finally { await browser.close(); }
  const check = spawnSync(process.env.PYTHON || "python",[path.join(__dirname,"check-pilot-pdfs.py"),dir],
    {input:JSON.stringify(manifest),encoding:"utf8"});
  if (check.error) throw check.error;
  process.stdout.write(check.stdout);
  assert.equal(check.status,0,check.stderr);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
