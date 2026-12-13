"use strict";

const {createHash} = require("node:crypto");
const core = require("./driver-profile-migration-core.js");

function fingerprint(raw){
  return createHash("sha256").update(JSON.stringify(raw)).digest("hex");
}

module.exports = {
  migrateV1:(raw, locale) => core.migrateV1(raw, fingerprint(raw), locale),
  migrateV2:raw => core.migrateV2(raw, fingerprint(raw)),
  legacyCEInput:core.legacyCEInput,
  validateLegacyPublic:core.validateLegacyPublic
};
