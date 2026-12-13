// Opt-in entry for an isolated, private page. Loading the module performs no storage I/O.
import "../i18n/format.js";
import "../i18n/catalog-bundles.js";
import "./cv-model.js";
import "./driver-profile-v3.js";
import "./driver-profile-migration-core.js";
import "./driver-profile-database.js";
import "./driver-profile-storage.js";

export const {createProfile, normalizeProfile, validateDraft, validateAddressedExport} = globalThis.RoadlineDriverProfileV3;
export const {legacyCEInput, validateLegacyPublic} = globalThis.RoadlineMigrationCore;
export const {createStorage, keys, maxUnits, migrateV1, migrateV2} = globalThis.RoadlineDriverStorage;
