#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const {chromium} = process.env.ROADLINE_NODE_MODULES
  ? require(path.join(process.env.ROADLINE_NODE_MODULES, "playwright"))
  : require("playwright");

const root = path.resolve(__dirname, "..");
const profile = JSON.parse(fs.readFileSync(path.join(root, "tests", "fixtures", "localization-2", "profiles.json"), "utf8")).validAddressedCv;
const profileKey = "roadline_cv_profile_v2";
const mime = new Map([
  [".css", "text/css; charset=utf-8"],
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"]
]);

function staticServer(){
  return http.createServer((request, response)=>{
    const url = new URL(request.url, "http://127.0.0.1");
    if(url.pathname === "/favicon.ico"){
      response.writeHead(204).end();
      return;
    }
    const relative = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    const requested = path.resolve(root, relative || "index.html");
    if(requested !== root && !requested.startsWith(`${root}${path.sep}`)){
      response.writeHead(403).end("Forbidden");
      return;
    }
    const filePath = fs.existsSync(requested) && fs.statSync(requested).isDirectory()
      ? path.join(requested, "index.html")
      : requested;
    if(!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()){
      response.writeHead(404).end("Not found");
      return;
    }
    response.writeHead(200, {"content-type":mime.get(path.extname(filePath)) || "application/octet-stream"});
    fs.createReadStream(filePath).pipe(response);
  });
}

function sorted(values){ return [...values].sort(); }

async function storedProfile(page){
  return page.evaluate(key=>JSON.parse(localStorage.getItem(key)), profileKey);
}

async function storedValues(page, pick){
  return pick(await storedProfile(page));
}

async function expectStored(page, pick, expected, message){
  assert.deepEqual(sorted(await storedValues(page, pick)), sorted(expected), message);
}

async function setStep(page, index){
  await page.locator("#stepList button").nth(index).click();
  await page.waitForFunction(expected=>document.querySelector("#stepList button.active") === document.querySelectorAll("#stepList button")[expected], index);
}

function checkbox(page, value){
  return page.locator(`#questionArea input[type="checkbox"][value="${value}"]`);
}

async function check(page, value){
  await checkbox(page, value).evaluate(input=>{
    input.checked = true;
    input.dispatchEvent(new Event("change", {bubbles:true}));
  });
}

async function uncheck(page, value){
  await checkbox(page, value).evaluate(input=>{
    input.checked = false;
    input.dispatchEvent(new Event("change", {bubbles:true}));
  });
}

async function main(){
  const server = staticServer();
  await new Promise((resolve,reject)=>{
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({
    executablePath:process.env.BROWSER_EXE || "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    headless:true
  });
  try{
    const context = await browser.newContext();
    const page = await context.newPage();
    const errors = [];
    page.on("console", message=>{ if(message.type() === "error") errors.push(`console: ${message.text()}`); });
    page.on("pageerror", error=>errors.push(`page: ${error.message}`));
    await page.goto(`${origin}/cv/`, {waitUntil:"networkidle"});
    await page.evaluate(({key, saved})=>{
      localStorage.clear();
      localStorage.setItem(key, JSON.stringify(saved));
      localStorage.setItem("roadline_cv_step_v2", "0");
    }, {key:profileKey, saved:profile});
    await page.reload({waitUntil:"networkidle"});

    // ADR: sequential additions and a removal must use the live group state.
    await check(page, "base");
    await check(page, "tank");
    await expectStored(page, current=>current.qualifications.adr.specialisations, ["base", "tank"], "ADR accumulates sequential selections");
    await uncheck(page, "base");
    await check(page, "class_1");
    await expectStored(page, current=>current.qualifications.adr.specialisations, ["tank", "class_1"], "ADR removal preserves later selections");

    // Move through the real wizard controls while covering rerendering groups.
    await page.locator("#nextBtn").click();
    await check(page, "reefer");
    await check(page, "tanker");
    await uncheck(page, "reefer");
    await expectStored(page, current=>current.experience.equipment.map(item=>item.code), ["tautliner", "tanker"], "equipment selections survive rerenders");
    assert.equal((await storedProfile(page)).experience.equipment.find(item=>item.code === "tautliner").level, "independent", "existing equipment level is preserved");

    await check(page, "refrigerated");
    await check(page, "vehicles");
    await uncheck(page, "refrigerated");
    await expectStored(page, current=>current.experience.cargo.map(item=>item.code), ["general", "vehicles"], "cargo selections survive rerenders");

    await check(page, "equipment");
    await uncheck(page, "adr");
    await expectStored(page, current=>current.training, ["routes", "equipment"], "training removal preserves a later selection");

    await page.locator("#nextBtn").click();
    await check(page, "uk");
    await check(page, "ru");
    await uncheck(page, "pl");
    await expectStored(page, current=>current.workingLanguages.map(item=>item.code), ["en", "uk", "ru"], "working languages accumulate and remove sequentially");
    assert.equal((await storedProfile(page)).workingLanguages.find(item=>item.code === "en").level, "basic", "existing language level is preserved");

    await page.locator("#nextBtn").click();
    await check(page, "any");
    await expectStored(page, current=>current.preferences.routeTypes, ["any"], "any remains exclusive when selected");
    await check(page, "local");
    await check(page, "domestic");
    await uncheck(page, "local");
    await expectStored(page, current=>current.preferences.routeTypes, ["domestic"], "specific routes replace any and remain independently removable");
    await check(page, "any");
    await check(page, "international");
    await expectStored(page, current=>current.preferences.routeTypes, ["international"], "a specific route replaces any after rerender");

    await check(page, "scandinavia");
    await uncheck(page, "benelux");
    await expectStored(page, current=>current.preferences.routeRegions, ["scandinavia", "europe"], "region removal preserves a later selection");

    await check(page, "PL");
    await check(page, "BE");
    await uncheck(page, "DE");
    await expectStored(page, current=>current.preferences.routeCountries, ["PL", "NL", "BE"], "countries accumulate sequentially and remove independently");

    await page.locator("#nextBtn").click();
    await page.locator("#backBtn").click();
    await expectStored(page, current=>current.preferences.routeCountries, ["PL", "NL", "BE"], "step transitions preserve checkbox state");
    await page.locator("#nextBtn").click();
    assert.notEqual(await page.locator("#saveState").innerText(), "", "profile reports a saved state");

    // Reopen the profile in a new page sharing the browser's persisted local storage.
    const reopened = await context.newPage();
    const reopenedErrors = [];
    reopened.on("console", message=>{ if(message.type() === "error") reopenedErrors.push(`console: ${message.text()}`); });
    reopened.on("pageerror", error=>reopenedErrors.push(`page: ${error.message}`));
    await reopened.goto(`${origin}/cv/`, {waitUntil:"networkidle"});
    await setStep(reopened, 0);
    assert.equal(await checkbox(reopened, "tank").isChecked(), true);
    assert.equal(await checkbox(reopened, "class_1").isChecked(), true);
    await setStep(reopened, 1);
    assert.equal(await checkbox(reopened, "tanker").isChecked(), true);
    assert.equal(await checkbox(reopened, "vehicles").isChecked(), true);
    assert.equal(await checkbox(reopened, "equipment").isChecked(), true);
    await setStep(reopened, 2);
    assert.equal(await checkbox(reopened, "ru").isChecked(), true);
    assert.equal(await checkbox(reopened, "uk").isChecked(), true);
    await setStep(reopened, 3);
    assert.equal(await checkbox(reopened, "scandinavia").isChecked(), true);
    assert.equal(await checkbox(reopened, "PL").isChecked(), true);
    assert.equal(await checkbox(reopened, "BE").isChecked(), true);

    const publicText = await reopened.locator("#publicDocument").innerText();
    assert.doesNotMatch(publicText, /fixture\.driver@example\.invalid|Example Logistics/i, "public preview remains private");
    await reopened.locator("#cvTab").click({force:true});
    await reopened.locator('input[name="cvMode"][value="detailed"]').check({force:true});
    for(const field of ["adr", "equipment", "cargo", "working-languages", "routes", "training", "contact"]){
      assert.equal(await reopened.locator(`#cvGrid [data-output-field="${field}"]`).count(), 1, `detailed CV renders ${field}`);
    }
    assert.match(await reopened.locator('#cvGrid [data-output-field="contact"]').innerText(), /fixture\.driver@example\.invalid/);
    assert.equal(errors.length, 0, errors.join("\n"));
    assert.equal(reopenedErrors.length, 0, reopenedErrors.join("\n"));
    await context.close();

    process.stdout.write(JSON.stringify({
      browser:"chromium/edge",
      checkboxGroups:["ADR", "equipment", "cargo", "training", "working languages", "route regions", "route countries"],
      routesAny:"exclusive behavior preserved",
      flows:["sequential selection", "unchecking", "step navigation", "save", "profile reopen"],
      privacy:"public preview excludes private contact and employer",
      cv:"detailed CV renders updated profile"
    }, null, 2) + "\n");
  }finally{
    await browser.close();
    await new Promise(resolve=>server.close(resolve));
  }
}

main().catch(error=>{
  process.stderr.write(`${error.stack || error}\n`);
  process.exitCode = 1;
});
