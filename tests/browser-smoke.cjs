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
const detailedPdfPath = path.join(root, "tmp", "pdfs", "issue-27-cv-only-smoke-detailed.pdf");
const shortPdfPath = path.join(root, "tmp", "pdfs", "issue-27-cv-only-smoke-short.pdf");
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

async function main(){
  fs.mkdirSync(path.dirname(detailedPdfPath), {recursive:true});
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
    await context.grantPermissions(["clipboard-read", "clipboard-write"], {origin});
    const page = await context.newPage();
    const errors = [];
    page.on("console", message=>{ if(message.type() === "error") errors.push(`console: ${message.text()}`); });
    page.on("pageerror", error=>errors.push(`page: ${error.message}`));
    await page.goto(`${origin}/cv/`, {waitUntil:"networkidle"});
    await page.evaluate(saved=>localStorage.setItem("roadline_cv_profile_v2", JSON.stringify(saved)), profile);
    await page.reload({waitUntil:"networkidle"});

    for(const id of ["langSelect", "publicLanguage", "sharedPublicLanguage", "cvLanguage"]){
      assert.deepEqual(await page.locator(`#${id} option`).evaluateAll(options=>options.map(option=>option.value)), ["ru", "pl", "en", "uk"], `${id} production options`);
    }
    assert.equal(await page.locator('option[value="de"]').count(), 0, "German is absent from every selector");

    await page.selectOption("#langSelect", "pl");
    await page.selectOption("#publicLanguage", "ru");
    await page.click("#cvTab");
    await page.selectOption("#cvLanguage", "en");
    await page.fill("#cvRecipient", "Browser Fixture Carrier");
    await page.locator('#cvRecipient').press("Tab");
    await page.locator('input[name="cvMode"][value="detailed"]').check({force:true});
    await page.selectOption("#cvLanguage", "uk");
    await page.fill("#cvRecipient", "Перевізник O\u0308resund");
    await page.locator('#cvRecipient').press("Tab");

    const stored = await page.evaluate(()=>JSON.parse(localStorage.getItem("roadline_cv_profile_v2")));
    assert.equal(stored.cvVariants.short.locale, "en");
    assert.equal(stored.cvVariants.short.recipient, "Browser Fixture Carrier");
    assert.equal(stored.cvVariants.detailed.locale, "uk");
    assert.equal(stored.cvVariants.detailed.recipient, "Перевізник O\u0308resund");
    assert.equal(await page.locator("#cvDocument").getAttribute("lang"), "uk");
    assert.equal(await page.locator("#publicDocument").getAttribute("lang"), "ru");

    await page.locator("#copyCvBtn").click({force:true});
    const copiedCv = await page.evaluate(()=>navigator.clipboard.readText());
    assert.match(copiedCv, /Перевізник O\u0308resund/);
    assert.match(copiedCv, /fixture\.driver@example\.invalid/);
    await page.locator("#publicTab").click({force:true});
    await page.locator("#copyPublicTextBtn").click({force:true});
    const copiedPublic = await page.evaluate(()=>navigator.clipboard.readText());
    assert.doesNotMatch(copiedPublic, /fixture\.driver@example\.invalid|Example Logistics/i);
    await page.locator("#cvTab").click({force:true});

    const publicText = await page.locator("#publicDocument").innerText();
    assert.doesNotMatch(publicText, /fixture\.driver@example\.invalid|Example Logistics|Private/i);
    assert.equal(errors.length, 0, errors.join("\n"));

    const syntheticContext = await browser.newContext();
    await syntheticContext.grantPermissions(["clipboard-read", "clipboard-write"], {origin});
    await syntheticContext.addInitScript(()=>{
      Object.defineProperty(globalThis, "RoadlineCatalogData", {
        configurable:true,
        set(data){
          data.locales.push("fr");
          data.localeMeta.fr = {autonym:"Test CV only", direction:"ltr", enabled:{ui:false,cv:true,public:false}};
          data.catalogs.fr = {
            common:{...data.catalogs.en.common, qualifications:"[CV-ONLY] Qualifications", contact:"[CV-ONLY] Contact"},
            cv:{...data.catalogs.en.cv, recipientRow:"[CV-ONLY] Recipient"},
            terms:{...data.catalogs.en.terms, "status.valid":"[CV-ONLY] Valid"}
          };
          Object.defineProperty(globalThis, "RoadlineCatalogData", {value:data, writable:true, configurable:true});
        }
      });
    });
    const syntheticPage = await syntheticContext.newPage();
    const syntheticErrors = [];
    syntheticPage.on("console", message=>{ if(message.type() === "error") syntheticErrors.push(`console: ${message.text()}`); });
    syntheticPage.on("pageerror", error=>syntheticErrors.push(`page: ${error.message}`));
    await syntheticPage.goto(`${origin}/cv/`, {waitUntil:"networkidle"});
    await syntheticPage.evaluate(saved=>{
      saved.privateIdentity.cvName = "Марія O\u0308stergård";
      saved.cvVariants.active = "short";
      saved.cvVariants.short = {locale:"fr", recipient:"CV-only Fixture", sections:["qualifications","experience","languages"]};
      saved.cvVariants.detailed = {locale:"fr", recipient:"Перевізник O\u0308resund", sections:["qualifications","experience","languages","preferences","history","contact"]};
      localStorage.setItem("roadline_cv_profile_v2", JSON.stringify(saved));
    }, profile);
    await syntheticPage.reload({waitUntil:"networkidle"});
    assert.deepEqual(await syntheticPage.locator("#cvLanguage option").evaluateAll(options=>options.map(option=>option.value)), ["ru","pl","en","uk","fr"]);
    for(const id of ["langSelect", "publicLanguage", "sharedPublicLanguage"]){
      assert.equal(await syntheticPage.locator(`#${id} option[value="fr"]`).count(), 0, `${id} excludes CV-only locale`);
    }
    await syntheticPage.locator("#cvTab").click({force:true});
    assert.equal(await syntheticPage.locator("#cvDocument").getAttribute("lang"), "fr");
    const syntheticShortText = await syntheticPage.locator("#cvDocument").innerText();
    assert.match(syntheticShortText, /\[CV-ONLY\] QUALIFICATIONS/);
    assert.doesNotMatch(syntheticShortText, /fixture\.driver@example\.invalid/);
    await syntheticPage.locator("#copyCvBtn").click({force:true});
    assert.match(await syntheticPage.evaluate(()=>navigator.clipboard.readText()), /CV-only Fixture/);

    await syntheticPage.emulateMedia({media:"print"});
    const shortPdf = await syntheticPage.pdf({path:shortPdfPath, format:"A4", printBackground:true, preferCSSPageSize:true});
    assert.equal(shortPdf.subarray(0, 4).toString("ascii"), "%PDF");
    assert.ok(shortPdf.length > 10_000, "short CV-only A4 PDF contains rendered output");
    await syntheticPage.evaluate(()=>{
      const input = document.querySelector('input[name="cvMode"][value="detailed"]');
      input.checked = true;
      input.dispatchEvent(new Event("change", {bubbles:true}));
    });
    await syntheticPage.waitForFunction(()=>document.getElementById("cvDocument").dataset.cvMode === "detailed");
    const syntheticDetailedText = await syntheticPage.locator("#cvDocument").innerText();
    assert.match(syntheticDetailedText, /Перевізник O\u0308resund/);
    assert.match(syntheticDetailedText, /fixture\.driver@example\.invalid/);
    await syntheticPage.emulateMedia({media:"screen"});
    await syntheticPage.locator("#copyCvBtn").click({force:true});
    assert.match(await syntheticPage.evaluate(()=>navigator.clipboard.readText()), /fixture\.driver@example\.invalid/);
    await syntheticPage.emulateMedia({media:"print"});
    const detailedPdf = await syntheticPage.pdf({path:detailedPdfPath, format:"A4", printBackground:true, preferCSSPageSize:true});
    assert.equal(detailedPdf.subarray(0, 4).toString("ascii"), "%PDF");
    assert.ok(detailedPdf.length > 10_000, "detailed CV-only A4 PDF contains rendered output");
    assert.equal(syntheticErrors.length, 0, syntheticErrors.join("\n"));
    await syntheticContext.close();
    process.stdout.write(JSON.stringify({
      browser:"chromium/edge",
      selectors:{ui:4,cv:4,public:4,german:false},
      locales:{ui:"pl",shortCv:"en",detailedCv:"uk",public:"ru"},
      copy:{cv:"includes selected detailed recipient/contact",public:"excludes private contact/employer"},
      privacy:"public output excludes private contact and employer",
      syntheticCvOnly:{selector:true,ui:false,public:false,render:true,copy:true},
      pdf:{
        short:{path:shortPdfPath,bytes:shortPdf.length},
        detailed:{path:detailedPdfPath,bytes:detailedPdf.length}
      }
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
