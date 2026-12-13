"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "..");

test("pilot messages cover each enabled UI locale", async () => {
  const {messages, message} = await import("../cv/pilot/messages.mjs");
  const registry = require("../i18n/locales.json");
  for (const [locale, meta] of Object.entries(registry.locales)) {
    if (!meta.enabled.ui) continue;
    for (const key of Object.keys(messages)) {
      const value = message(locale, key);
      assert.ok(typeof value === "string" && value.trim().length, locale + " " + key);
    }
  }
});

test("production entries have no pilot navigation or dependency", () => {
  for (const file of ["index.html","drivers.html","companies.html","cv/index.html","cv/cv.js","cv/cv-output.js"]) {
    assert.doesNotMatch(fs.readFileSync(path.join(root, file), "utf8"), /(?:cv\/)?pilot\/|driver-profile-browser\.mjs/);
  }
  const pilot = fs.readFileSync(path.join(root, "cv/pilot/index.html"), "utf8");
  assert.match(pilot, /connect-src 'none'/);
  assert.match(pilot, /form-action 'none'/);
  assert.doesNotMatch(pilot, /cv-output\.js|cv\.js|https?:\/\//);
});
