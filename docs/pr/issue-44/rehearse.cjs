"use strict";

// Synthetic, disposable contexts only. All application requests use the loopback fixture.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {spawnSync} = require("node:child_process");
const {chromium, firefox} = require(process.env.ROADLINE_NODE_MODULES
  ? path.join(process.env.ROADLINE_NODE_MODULES, "playwright") : "playwright");
const {setup, open, read, faults, panel} = require("../../../tests/browser-driver-profile-editor.cjs");
const {pilotProfile} = require("../../../tests/fixtures/driver-profile-2/pilot-cv.cjs");

async function rehearsal() {
  const gecko = process.argv[2] === "firefox";
  const browser = gecko ? await firefox.launch() : await chromium.launch({executablePath:process.env.BROWSER_EXE});
  console.log(gecko ? "Firefox" : "Chromium", browser.version());
  const output = path.join(__dirname, "../../../tmp/issue44", gecko ? "firefox" : "locales");
  fs.mkdirSync(output, {recursive:true});
  const manifest = [];
  try {
    const context = await setup(browser, 1000, "en");
    context.setDefaultTimeout(30000);
    const faviconDiagnostics = [];
    context.on("console", message => {
      const text = message.text();
      if (gecko && message.type() === "error" && !text.includes("PRIVATE_") &&
          text.includes("resource:///modules/FaviconLoader.sys.mjs") &&
          text.includes("(img-src) at http://127.0.0.1:8431/favicon.ico because") &&
          text.includes("default-src 'none'")) faviconDiagnostics.push("console");
    });
    await context.addInitScript(() => { window.print = () => {}; });
    const page = await open(context);
    await page.selectOption("#licence-B", "valid");
    await page.fill("#identity-cvName", "Audit Driver");
    await page.click("#save");
    await page.waitForFunction(() => !document.querySelector("main").inert);
    await page.reload();
    assert.equal(await page.inputValue("#identity-cvName"), "Audit Driver");
    const other = await open(context);
    await other.fill("#identity-cvName", "Tab B");
    await page.fill("#identity-cvName", "Tab A");
    await page.click("#save");
    await other.waitForFunction(() => document.querySelector("#save").disabled);
    assert.equal(await other.inputValue("#identity-cvName"), "Tab B");
    assert.equal((await read(other)).profile.privateIdentity.cvName, "Tab A");
    await other.close();
    await page.focus("#next");
    await page.keyboard.press("Enter");
    assert.equal(await page.evaluate(() => document.activeElement.id), "screen-heading");

    for (const [category, locale] of [["B","en"], ["BE","pl"], ["C","ru"], ["CE","uk"]]) {
      const fixture = pilotProfile(category, locale);
      fixture.migration = null;
      const saved = await page.evaluate(async profile => {
        const {createStorage} = await import("/cv/driver-profile-browser.mjs");
        const storage = createStorage();
        const current = await storage.read();
        profile.revision = current.profile.revision;
        return storage.writeDraft(profile, current.token);
      }, fixture);
      assert.ok(saved.ok, saved.code);
      await page.reload();
      await page.click("#step-2");
      if (category === "C") {
        await page.locator("#screen-heading").scrollIntoViewIfNeeded();
        await page.screenshot({path:path.join(output, "step-three.png")});
      }
      await panel(page, "cv");
      for (const mode of ["short", "detailed"]) {
        await page.selectOption("#cv-mode", mode);
        await page.selectOption("#cv-locale", locale);
        await page.uncheck("#section-contact");
        await page.uncheck("#section-history");
        const preview = page.locator("#cv-preview");
        assert.equal(await preview.getAttribute("lang"), locale);
        const content = await preview.innerText();
        assert.match(content, /Олексій/);
        assert.doesNotMatch(content, /PRIVATE_/);
        await page.click("#export-pdf");
        const title = "Roadline-CV-" + mode + "-" + locale;
        assert.equal(await page.title(), title);
        assert.equal(await page.locator("#cv-print").textContent(), await preview.textContent());
        const id = mode + "-" + locale;
        if (gecko) {
          // Inspect the Firefox print tree. This event does not exercise the native dialog.
          await page.emulateMedia({media:"print"});
          assert.equal(await page.locator("main").isVisible(), false);
          assert.equal(await page.locator("#cv-print").isVisible(), true);
          await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
          await page.emulateMedia({media:"screen"});
        } else {
          await page.pdf({path:path.join(output, id + ".pdf"), preferCSSPageSize:true, displayHeaderFooter:false});
          manifest.push({id, title, pages:1, content, forbidden:["PRIVATE_"]});
        }
        assert.equal(await page.locator("#cv-print").textContent(), "");
        console.log("PASS", category, locale, mode);
      }
    }
    if (!gecko) {
      // Clear only the synthetic origin in this newly created browser context.
      const session = await context.newCDPSession(page);
      await session.send("Storage.clearDataForOrigin", {origin:new URL(page.url()).origin, storageTypes:"all"});
      await page.reload();
      await page.waitForSelector("#save");
      assert.equal((await read(page)).state, "empty");
      console.log("PASS full origin clear loses current and recovery data");
      const check = spawnSync(process.env.PYTHON || "python",
        [path.join(__dirname, "../../../tests/check-pilot-pdfs.py"), output],
        {input:JSON.stringify(manifest), encoding:"utf8"});
      if (check.error) throw check.error;
      assert.equal(check.status, 0, check.stderr);
      process.stdout.write(check.stdout);
    }
    assert.deepEqual(faults, faviconDiagnostics);
    console.log("Blocked Firefox favicon diagnostics:", faviconDiagnostics.length);
  } finally { await browser.close(); }
}

rehearsal().catch(error => { console.error(error); process.exitCode = 1; });
