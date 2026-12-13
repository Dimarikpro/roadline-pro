"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {createStorage, keys, maxUnits} = require("../cv/driver-profile-storage.js");
const {createProfile, normalizeProfile} = require("../cv/driver-profile-v3.js");
const {migrateV1, migrateV2} = require("../cv/driver-profile-migration.js");
const fixtures = require("./fixtures/localization-2/profiles.json");

function setup(){
  const data = new Map();
  const storage = {
    getItem:key => data.get(key) ?? null,
    setItem:(key, raw) => data.set(key, raw),
    removeItem:key => data.delete(key)
  };
  const slots = [keys.primary, keys.backup];
  const database = {
    readPair:() => slots.map(key => storage.getItem(key)),
    replace(expected, next, guard){
      if(this.readPair().some((raw, i) => raw !== expected[i])) return false;
      guard();
      const before = new Map(data);
      try{
        for(const i of [1, 0]){
          if(expected[i] === next[i]) continue;
          if(next[i] === null) storage.removeItem(slots[i]);
          else storage.setItem(slots[i], next[i]);
        }
      }catch(error){
        data.clear();
        for(const [key, raw] of before) data.set(key, raw);
        throw error;
      }
      return true;
    }
  };
  let queue = Promise.resolve();
  const locks = {request(name, options, action){
    assert.equal(name, keys.primary);
    assert.equal(options.mode, "exclusive");
    const next = queue.then(action);
    queue = next.catch(() => {});
    return next;
  }};
  const adapter = () => createStorage({database, storage, locks});
  return {data, storage, database, api:adapter(), adapter, locks};
}
const failed = (result, code) => assert.deepEqual(result, {ok:false, code});
test("pilot write receipt identifies the exact committed pair even after revision reuse", async () => {
  const {database, storage, locks} = setup();
  const api = createStorage({database, storage, locks, returnToken:true});
  const empty = await api.read();
  const first = await api.writeDraft(createProfile(), empty.token);
  assert.equal(first.token, (await api.read()).token);
  const erased = await api.deleteProfile(first.token);
  assert.equal(erased.token, (await api.read()).token);
  const recreated = await api.writeDraft(createProfile(), erased.token);
  assert.equal(recreated.revision, first.revision);
  assert.equal(recreated.token, (await api.read()).token);
  assert.notEqual(recreated.token, first.token);
  failed(await api.restore(first.token), "conflict");
});
async function saveNew(api){
  const first = await api.read();
  assert.equal(first.state, "empty");
  assert.deepEqual(await api.writeDraft(createProfile(), first.token), {ok:true, revision:1});
  return api.read();
}

for(const [version, fixture] of [["v1", fixtures.v1Draft.value], ["v2", fixtures.v2DualCvVariantsEmptySections]]){
  test(version + " explicit migration, independent CV settings, reload, rollback and byte preservation", async () => {
    const {api, adapter, data} = setup();
    const raw = {...fixture, unknownPrivate:"Łódź синтетика", historicAnswer:{unused:true}};
    const original = JSON.stringify(raw, null, 2);
    data.set(keys.v1, JSON.stringify(fixtures.v1Draft.value));
    data.set(keys.v2, JSON.stringify(fixtures.validAddressedCv));
    data.set(keys[version], original);
    const before = new Map(data);
    const expected = version === "v1" ? migrateV1(raw, "pl") : migrateV2(raw);
    const preview = await api.previewMigration(version, "pl");
    assert.deepEqual(preview.profile, expected);
    assert.deepEqual(data, before);
    const {token} = await api.read();
    assert.deepEqual(await api.migrate(version, preview.fingerprint, token, "pl"), {ok:true, revision:1});
    const after = await adapter().read();
    assert.deepEqual(after.profile, normalizeProfile({...expected, revision:1, updatedAt:after.profile.updatedAt}));
    assert.deepEqual(after.profile.migration.sourceRecord, raw);
    assert.deepEqual(after.profile.cvVariants, expected.cvVariants);
    assert.equal(data.get(keys.v1), before.get(keys.v1));
    assert.equal(data.get(keys.v2), before.get(keys.v2));
    after.profile.migration.sourceRecord.unknownPrivate = "";
    failed(await api.writeDraft(after.profile, after.token), "migration-changed");
    assert.deepEqual(await api.rollback(after.token), {ok:true, state:"empty"});
    assert.deepEqual(data, before);
  });
}

test("rechecks source at migration and rollback and retains both versions on mismatch", async () => {
  const {api, data} = setup();
  const {token} = await api.read();
  const first = '{"schemaVersion":2}';
  data.set(keys.v2, first);
  const preview = await api.previewMigration("v2");
  data.set(keys.v2, '{"schemaVersion":2,"locale":"pl"}');
  failed(await api.migrate("v2", preview.fingerprint, token), "source-changed");
  assert.equal(data.size, 1);
  data.set(keys.v2, first);
  assert.equal((await api.migrate("v2", preview.fingerprint, token)).ok, true);
  const saved = await api.read();
  data.delete(keys.v2);
  failed(await api.rollback(saved.token), "source-missing");
  data.set(keys.v2, '{"schemaVersion":2,"locale":"uk"}');
  failed(await api.rollback(saved.token), "source-changed");
  assert.deepEqual(await api.read(), saved);
});

test("persistence preserves the public disclosure contract and deletion clears both private copies", async () => {
  const {api, data} = setup();
  const legacy = require("../cv/cv-model.js");
  const {legacyCEInput} = require("../cv/driver-profile-migration.js");
  const raw = {...fixtures.validAddressedCv, unknownPrivate:"synthetic recovery only"};
  const before = new Map([[keys.v1, JSON.stringify(fixtures.v1Draft.value)], [keys.v2, JSON.stringify(raw, null, 2)]]);
  for(const [key, value] of before) data.set(key, value);
  const preview = await api.previewMigration("v2");
  const options = {now:"2026-12-12T12:00:00Z", today:"2026-12-12"};
  const expected = legacy.buildPublicProfile(raw, options);
  assert.equal((await api.migrate("v2", preview.fingerprint, (await api.read()).token)).ok, true);
  const saved = await api.read();
  const actual = legacy.buildPublicProfile(legacyCEInput(saved.profile), options);
  // The v3 commit records today's edit. Compare disclosure with the same edit date.
  expected.updatedOn = saved.profile.updatedAt.slice(0, 10);
  assert.deepEqual(actual, expected);
  assert.equal(legacy.encodePublicProfile(actual), legacy.encodePublicProfile(expected));
  assert.deepEqual(await api.deleteProfile(saved.token), {ok:true, state:"empty"});
  assert.deepEqual(data, before);
});

test("one winner across two adapters; stale token, stale revision and delete/recreate rejected", async () => {
  const {api, adapter} = setup();
  const saved = await saveNew(api);
  const other = structuredClone(saved.profile);
  other.privateIdentity.cvName = "Synthetic";
  const results = await Promise.all([api.writeDraft(saved.profile, saved.token), adapter().writeDraft(other, saved.token)]);
  assert.deepEqual(results, [{ok:true, revision:2}, {ok:false, code:"conflict"}]);
  const next = await api.read();
  failed(await api.writeDraft(other, next.token), "conflict");
  failed(await api.deleteProfile(saved.token), "conflict");
  assert.equal((await api.deleteProfile(next.token)).ok, true);
  await saveNew(api);
  failed(await api.writeDraft(other, saved.token), "conflict");
});

test("without Web Locks the storage transaction arbitrates competing writers", async () => {
  const {storage, database, data} = setup();
  const api = createStorage({storage, database, locks:null});
  const read = await api.read();
  data.set(keys.v1, "{}");
  const preview = await api.previewMigration("v1");
  assert.equal(preview.ok, true);
  const results = await Promise.all([api.writeDraft(createProfile(), read.token), api.migrate("v1", preview.fingerprint, read.token)]);
  assert.equal(results.filter(r => r.revision === 1).length, 1);
  assert.equal(results.filter(r => r.code === "conflict").length, 1);
  assert.equal(data.get(keys.v1), "{}");
});

test("read failures have no writable empty token; quota/denied/absent are distinct", async () => {
  const {api, storage, data} = setup();
  const {token} = await api.read();
  storage.getItem = () => { throw new DOMException("private synthetic detail", "SecurityError"); };
  failed(await api.read(), "storage-denied");
  failed(await api.previewMigration("v2"), "storage-denied");
  failed(await api.writeDraft(createProfile(), token), "storage-denied");
  failed(await createStorage({storage:null}).previewMigration("v1"), "storage-unavailable");
  failed(await createStorage({database:{readPair(){ throw new DOMException("", "NotSupportedError"); }}}).read(), "storage-unavailable");
  assert.equal(data.size, 0);
});

test("malformed, incomplete, tampered and future records never become an empty draft", async () => {
  const {api, data} = setup();
  const saved = await saveNew(api);
  const good = data.get(keys.primary);
  const bad = JSON.parse(good);
  bad.profile.privateIdentity.cvName = "tampered";
  for(const [raw, reason] of [["{", "malformed-json"], ["{}", "invalid-record"], [JSON.stringify(bad), "invalid-record"],
    ['{"schemaVersion":4}', "unsupported-version"], ['{"storageVersion":2}', "unsupported-version"]]){
    data.set(keys.primary, raw);
    const state = await api.read();
    assert.equal(state.state, "attention-required");
    assert.equal(state.primary.state, reason);
    assert.equal(state.profile, null);
    failed(await api.writeDraft(saved.profile, state.token), reason === "unsupported-version" ? reason : "recovery-required");
    if(reason === "unsupported-version"){
      failed(await api.restore(state.token), reason);
      failed(await api.deleteProfile(state.token), reason);
    }
    assert.equal(data.get(keys.primary), raw);
  }
  data.set(keys.primary, good);
  data.set(keys.backup, "{");
  let s = await api.read();
  assert.equal(s.profile.revision, 1);
  failed(await api.writeDraft(s.profile, s.token), "recovery-required");
  assert.equal((await api.repairBackup(s.token)).ok, true);
  s = await api.read();
  assert.equal(s.state, "ready");
  data.set(keys.v2, "{");
  failed(await api.previewMigration("v2"), "malformed-json");
  data.set(keys.v2, '{"schemaVersion":4}');
  failed(await api.previewMigration("v2"), "unsupported-version");
});

test("failed backup never replaces primary; interrupted primary and restore preserve verified backup", async () => {
  const {api, storage, data, adapter} = setup();
  const previous = await saveNew(api);
  previous.profile.cvVariants.short.sections = [];
  assert.equal((await api.writeDraft(previous.profile, previous.token)).ok, true);
  const saved = await api.read();
  const before = new Map(data);
  const normal = storage.setItem;
  storage.setItem = (key, raw) => {
    if(key === keys.backup) throw new DOMException("fixture", "QuotaExceededError");
    normal(key, raw);
  };
  failed(await api.writeDraft(saved.profile, saved.token), "quota-exceeded");
  assert.deepEqual(data, before);
  storage.setItem = (key, raw) => {
    if(key === keys.primary) throw new Error("interrupted");
    normal(key, raw);
  };
  failed(await api.writeDraft(saved.profile, saved.token), "operation-failed");
  assert.equal(data.get(keys.primary), before.get(keys.primary));
  assert.equal(data.get(keys.backup), before.get(keys.backup));
  data.set(keys.primary, "{");
  const damaged = await adapter().read();
  failed(await api.restore(damaged.token), "operation-failed");
  assert.equal(data.get(keys.backup), before.get(keys.backup));
  storage.setItem = normal;
  assert.deepEqual(await api.restore(damaged.token), {ok:true, revision:2});
  const recovered = await adapter().read();
  assert.deepEqual(recovered.profile.cvVariants.short.sections, createProfile().cvVariants.short.sections);
  assert.equal(recovered.state, "ready");
});

test("interrupted first write is atomic; a surviving backup requires explicit recovery", async () => {
  const {api, storage, data} = setup();
  const write = storage.setItem;
  storage.setItem = (key, raw) => { if(key === keys.primary) throw new Error(); write(key, raw); };
  failed(await api.writeDraft(createProfile(), (await api.read()).token), "operation-failed");
  assert.equal(data.size, 0);
  storage.setItem = write;
  await saveNew(api);
  data.delete(keys.primary);
  const partial = await api.read();
  assert.equal(partial.primary.state, "missing");
  assert.equal(partial.backup.state, "ready");
  failed(await api.writeDraft(createProfile(), partial.token), "recovery-required");
  storage.setItem = write;
  assert.deepEqual(await api.restore(partial.token), {ok:true, revision:2});
  const saved = await api.read();
  failed(await api.rollback(saved.token), "no-migration");
  const remove = storage.removeItem;
  storage.removeItem = key => { if(key === keys.primary) throw new Error(); remove(key); };
  failed(await api.deleteProfile(saved.token), "operation-failed");
  assert.equal(data.size, 2);
  storage.removeItem = remove;
  assert.equal((await api.deleteProfile((await api.read()).token)).ok, true);
  assert.equal(data.size, 0);
});

test("bounded recovery slots and size cap; explicit previous revision restore", async () => {
  const {api, data} = setup();
  let s = await saveNew(api);
  for(let i = 1; i <= 8; i++){
    s.profile.extension = i;
    assert.equal((await api.writeDraft(s.profile, s.token)).ok, true);
    s = await api.read();
  }
  assert.equal(data.size, 2);
  assert.ok(s.primary.units + s.backup.units < 10000);
  const before = new Map(data);
  s.profile.extension = "x".repeat(maxUnits);
  failed(await api.writeDraft(s.profile, s.token), "too-large");
  assert.deepEqual(data, before);
  assert.equal((await api.restore(s.token)).revision, 10);
  assert.equal((await api.read()).profile.extension, 7);
});
