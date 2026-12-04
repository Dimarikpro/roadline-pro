#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const {chromium} = process.env.ROADLINE_NODE_MODULES
  ? require(path.join(process.env.ROADLINE_NODE_MODULES, "playwright"))
  : require("playwright");

const sourceRoot = path.resolve(process.argv[2] || path.join(__dirname, ".."));
const outputRoot = path.resolve(process.argv[3] || path.join(__dirname, "..", "tmp", "pdfs", "issue-32"));
const phase = process.argv[4] === "before" ? "before" : "after";
const locales = phase === "before" ? ["pl", "en"] : ["pl", "en", "ru", "uk"];
const profilePath = path.join(sourceRoot, "tests", "fixtures", "localization-2", "profiles.json");
const profile = JSON.parse(fs.readFileSync(profilePath, "utf8")).validAddressedCv;
delete profile.cvVariants;
delete profile.cvVariant;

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
    const requested = path.resolve(sourceRoot, relative || "index.html");
    if(requested !== sourceRoot && !requested.startsWith(`${sourceRoot}${path.sep}`)){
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
  fs.mkdirSync(outputRoot, {recursive:true});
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
  const results = [];
  try{
    const page = await browser.newPage();
    const errors = [];
    page.on("console", message=>{ if(message.type() === "error") errors.push(`console: ${message.text()}`); });
    page.on("pageerror", error=>errors.push(`page: ${error.message}`));
    await page.goto(`${origin}/cv/`, {waitUntil:"networkidle"});
    await page.evaluate(saved=>localStorage.setItem("roadline_cv_profile_v2", JSON.stringify(saved)), profile);
    await page.reload({waitUntil:"networkidle"});
    await page.locator("#cvTab").click({force:true});

    const defaultSections = await page.locator('input[name="cvSection"]:checked').evaluateAll(inputs=>inputs.map(input=>input.value));
    assert.equal(defaultSections.includes("preferences"), phase === "after", `${phase} default preferences disclosure`);

    for(const locale of locales){
      await page.selectOption("#cvLanguage", locale);
      await page.waitForFunction(expected=>document.getElementById("cvDocument").lang === expected, locale);
      const snapshot = page.locator('#cvDocument [data-output-section="preferences"]');
      if(phase === "before"){
        assert.equal(await snapshot.count(), 0, `${locale} baseline has no recruiter snapshot`);
      }else{
        assert.equal(await snapshot.count(), 1, `${locale} recruiter snapshot is visible`);
        assert.equal(await snapshot.getAttribute("class"), "document-section recruiter-snapshot full");
        assert.deepEqual(
          await snapshot.locator("[data-output-field]").evaluateAll(nodes=>nodes.map(node=>node.dataset.outputField)),
          ["base", "routes", "rotation", "availability"]
        );
        assert.match(await snapshot.locator('[data-output-field="base"] .value').innerText(), /Sample Region/u);
        assert.match(await snapshot.locator('[data-output-field="routes"] .value').innerText(), /Benelux|Бенилюкс|Бенілюкс/u);
        assert.equal(await snapshot.locator('[data-output-field="rotation"] .value').innerText(), "3/1");
        assert.match(await snapshot.locator('[data-output-field="availability"] .value').innerText(), /15.*2027/u);
      }

      const publicText = await page.locator("#publicDocument").innerText();
      assert.doesNotMatch(publicText, /fixture\.driver@example\.invalid|Example Logistics/i);
      const pdfPath = path.join(outputRoot, `issue-32-${phase}-${locale}.pdf`);
      await page.emulateMedia({media:"print"});
      const pdf = await page.pdf({path:pdfPath, format:"A4", printBackground:true, preferCSSPageSize:true});
      await page.emulateMedia({media:"screen"});
      assert.equal(pdf.subarray(0,4).toString("ascii"), "%PDF");
      assert.ok(pdf.length > 10_000, `${locale} PDF contains rendered output`);
      results.push({locale,path:pdfPath,bytes:pdf.length});
    }

    if(phase === "after"){
      const preferences = page.locator('input[name="cvSection"][value="preferences"]');
      await preferences.uncheck({force:true});
      assert.equal(await page.locator('#cvDocument [data-output-section="preferences"]').count(), 0, "explicit exclusion hides snapshot");
      await page.reload({waitUntil:"networkidle"});
      await page.locator("#cvTab").click({force:true});
      assert.equal(await page.locator('#cvDocument [data-output-section="preferences"]').count(), 0, "saved exclusion survives reload");

      await page.evaluate(()=>{
        const input = document.querySelector('input[name="cvMode"][value="detailed"]');
        input.checked = true;
        input.dispatchEvent(new Event("change", {bubbles:true}));
      });
      await page.waitForFunction(()=>document.getElementById("cvDocument").dataset.cvMode === "detailed");
      const detailedPreferences = page.locator('#cvDocument [data-output-section="preferences"]');
      assert.equal(await detailedPreferences.count(), 1, "detailed preferences remain present");
      assert.equal((await detailedPreferences.getAttribute("class")).includes("recruiter-snapshot"), false, "detailed layout is unchanged");
      assert.deepEqual(
        await detailedPreferences.locator("[data-output-field]").evaluateAll(nodes=>nodes.map(node=>node.dataset.outputField)),
        ["base","routes","rotation","home-time","conditions","overnights","availability","training"]
      );
    }

    assert.equal(errors.length, 0, errors.join("\n"));
    process.stdout.write(JSON.stringify({phase,browser:"Edge/Chromium",sourceRoot,locales,privacy:"public output excludes contact and employer",pdfs:results}, null, 2) + "\n");
  }finally{
    await browser.close();
    await new Promise(resolve=>server.close(resolve));
  }
}

main().catch(error=>{
  process.stderr.write(`${error.stack || error}\n`);
  process.exitCode = 1;
});
