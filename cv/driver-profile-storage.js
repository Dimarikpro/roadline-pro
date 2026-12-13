"use strict";

(function(root, factory){
  if(typeof module === "object" && module.exports){
    module.exports = factory(require("./driver-profile-v3.js"), require("./driver-profile-migration-core.js"),
      require("./driver-profile-database.js"));
  }else{
    root.RoadlineDriverStorage = factory(root.RoadlineDriverProfileV3, root.RoadlineMigrationCore, root.RoadlineDriverDatabase);
  }
})(globalThis, function(model, migration, createDatabase){
  const keys = Object.freeze({
    primary:"roadline_cv_profile_v3", backup:"roadline_cv_profile_v3_backup",
    v1:"roadline_cv_answers_v1", v2:"roadline_cv_profile_v2"
  });
  const maxUnits = 512 * 1024; // UTF-16 code units per serialized slot.
  const fail = code => { throw new AdapterError(code); };
  class AdapterError extends Error {}

  async function digest(text){
    if(!globalThis.crypto?.subtle) fail("crypto-unavailable");
    const bytes = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
  }

  function parse(raw){
    try{ return JSON.parse(raw); }
    catch{ fail("malformed-json"); }
  }

  // Capture the JSON value before awaiting Web Crypto. The caller may edit it meanwhile.
  async function migrateRecord(version, record, locale){
    const serialized = JSON.stringify(record);
    const input = JSON.parse(serialized);
    const fingerprint = await digest(serialized);
    return version === "v1" ? migration.migrateV1(input, fingerprint, locale) : migration.migrateV2(input, fingerprint);
  }

  function storageError(error){
    if(error instanceof AdapterError) return error.message;
    if(error?.name === "SecurityError" || error?.name === "NotAllowedError") return "storage-denied";
    if(error?.name === "QuotaExceededError") return "quota-exceeded";
    if(error?.name === "NotSupportedError" || error?.name === "InvalidStateError") return "storage-unavailable";
    if(error?.name === "VersionError") return "unsupported-version";
    if(error?.name === "DataError") return "invalid-record";
    return "operation-failed";
  }

  async function result(operation){
    try{ return {ok:true, ...await operation()}; }
    catch(error){ return {ok:false, code:storageError(error)}; }
  }

  async function inspect(raw){
    if(raw === null) return {state:"missing", units:0, token:"-"};
    if(typeof raw !== "string") fail("invalid-record");
    const token = await digest(raw);
    const summary = {units:raw.length, token};
    if(raw.length > maxUnits) return {...summary, state:"too-large"};
    let entry;
    try{ entry = JSON.parse(raw); }
    catch{ return {...summary, state:"malformed-json"}; }
    const p = entry?.profile;
    if(entry?.storageVersion > 1 || entry?.schemaVersion > 3 || p?.schemaVersion > 3){
      return {...summary, state:"unsupported-version"};
    }
    if(entry?.storageVersion !== 1 || typeof entry.commitId !== "string" ||
      p?.schemaVersion !== 3 || p.professionCode !== "road_driver" ||
      !Number.isSafeInteger(p.revision) || p.revision < 1 ||
      await digest(JSON.stringify([entry.commitId, p])) !== entry.checksum){
      return {...summary, state:"invalid-record"};
    }
    return {...summary, state:"ready", revision:p.revision, profile:p};
  }

  function describe(slot){
    const {state, revision, units} = slot;
    return {state, revision, units};
  }

  function createStorage(options = {}){
    const database = options.database ?? createDatabase(keys);
    // Access to the localStorage getter can itself raise SecurityError.
    function storage(){
      const value = Object.hasOwn(options, "storage") ? options.storage : globalThis.localStorage;
      if(!value) fail("storage-unavailable");
      return value;
    }
    async function snapshot(){
      const raw = await database.readPair();
      const [primary, backup] = await Promise.all(raw.map(inspect));
      return {raw, primary, backup, token:primary.token + "." + backup.token};
    }
    async function replace(state, next, guard = () => {}){
      // The pilot compares its post-write read with the exact committed pair.
      // Prepare the optional receipt before the transaction can change either slot.
      let receipt = {};
      if(options.returnToken){
        const tokens = await Promise.all(next.map(raw => {
          if(raw === null) return "-";
          if(raw === state.raw[0]) return state.primary.token;
          if(raw === state.raw[1]) return state.backup.token;
          return digest(raw);
        }));
        receipt = {token:tokens.join(".")};
      }
      if(!await database.replace(state.raw, next, guard)) fail("conflict");
      return receipt;
    }
    function writable(state){
      for(const slot of [state.primary, state.backup]){
        if(slot.state === "unsupported-version") fail("unsupported-version");
      }
    }
    function ordinary(state){
      const {primary, backup} = state;
      if(primary.state === "ready" && backup.state === "ready") return;
      if(primary.state === "missing" && backup.state === "missing") return;
      fail("recovery-required");
    }

    function change(token, operation){
      return result(async () => {
        const locks = Object.hasOwn(options, "locks") ? options.locks : globalThis.navigator?.locks;
        async function run(){
          const state = await snapshot();
          if(token !== state.token) fail("conflict");
          writable(state);
          const outcome = await operation(state);
          // Notifications are optional. A committed transaction must report success.
          try{
            const channel = new BroadcastChannel(keys.primary);
            channel.postMessage({key:keys.primary});
            channel.close();
          }catch{}
          return outcome;
        }
        return locks?.request ? locks.request(keys.primary, {mode:"exclusive"}, run) : run();
      });
    }

    function read(){
      return result(async () => {
        const s = await snapshot();
        const ready = s.primary.state === "ready";
        const empty = s.primary.state === "missing" && s.backup.state === "missing";
        return {
          state:empty ? "empty" : ready && s.backup.state === "ready" ? "ready" : "attention-required",
          token:s.token, primary:describe(s.primary), backup:describe(s.backup),
          profile:ready ? s.primary.profile : null
        };
      });
    }

    async function source(version, locale){
      if(version !== "v1" && version !== "v2") fail("invalid-source");
      const raw = storage().getItem(keys[version]);
      if(raw === null) fail("source-missing");
      if(raw.length > maxUnits) fail("too-large");
      const record = parse(raw);
      if(record?.schemaVersion > (version === "v2" ? 2 : 1)) fail("unsupported-version");
      let profile;
      try{
        profile = await migrateRecord(version, record, locale);
      }catch(error){
        if(error instanceof AdapterError) throw error;
        fail("invalid-source");
      }
      return {raw, fingerprint:profile.migration.sourceFingerprint, profile};
    }
    function previewMigration(version, locale){
      return result(async () => {
        const {fingerprint, profile} = await source(version, locale);
        return {version, fingerprint, profile};
      });
    }
    function sourceGuard(version, raw){
      return () => { if(storage().getItem(keys[version]) !== raw) fail("source-changed"); };
    }

    async function commit(state, draft, {restore = false, guard = () => {}} = {}){
      const profile = model.normalizeProfile(draft);
      profile.revision = Math.max(state.primary.revision || 0, state.backup.revision || 0) + 1;
      if(!Number.isSafeInteger(profile.revision)) fail("revision-exhausted");
      profile.updatedAt = new Date().toISOString();
      if(!globalThis.crypto?.randomUUID) fail("crypto-unavailable");
      const commitId = globalThis.crypto.randomUUID();
      const payload = JSON.stringify([commitId, profile]);
      if(payload.length > maxUnits) fail("too-large");
      const checksum = await digest(payload);
      const raw = JSON.stringify({storageVersion:1, commitId, profile, checksum});
      if(raw.length > maxUnits) fail("too-large");
      const backup = restore ? state.raw[1] : state.raw[0] ?? raw;
      const receipt = await replace(state, [raw, backup], guard);
      return {revision:profile.revision, ...receipt};
    }

    function migrate(version, fingerprint, token, locale){
      return change(token, async state => {
        ordinary(state);
        if(state.primary.state !== "missing") fail("conflict");
        const selected = await source(version, locale);
        if(fingerprint !== selected.fingerprint) fail("source-changed");
        return commit(state, selected.profile, {guard:sourceGuard(version, selected.raw)});
      });
    }
    function writeDraft(draft, token){
      return change(token, state => {
        ordinary(state);
        if(draft?.schemaVersion !== 3 || draft.professionCode !== "road_driver") fail("invalid-draft");
        if(draft.revision !== (state.primary.revision ?? 0)) fail("conflict");
        if(JSON.stringify(draft.migration ?? null) !== JSON.stringify(state.primary.profile?.migration ?? null)){
          fail("migration-changed");
        }
        return commit(state, draft);
      });
    }

    function restore(token){
      return change(token, state => {
        if(state.backup.state !== "ready") fail("backup-unavailable");
        return commit(state, state.backup.profile, {restore:true});
      });
    }

    function repairBackup(token){
      return change(token, async state => {
        if(state.primary.state !== "ready") fail("primary-unavailable");
        if(state.backup.state === "ready") fail("backup-already-ready");
        const receipt = await replace(state, [state.raw[0], state.raw[0]]);
        return {revision:state.primary.revision, ...receipt};
      });
    }

    async function erase(state, guard = () => {}){
      const receipt = await replace(state, [null, null], guard);
      return {state:"empty", ...receipt};
    }
    function rollback(token){
      return change(token, async state => {
        const origin = state.primary.profile?.migration;
        if(!origin) fail("no-migration");
        const version = origin.sourceVersion === 1 ? "v1" : "v2";
        const selected = await source(version);
        if(keys[version] !== origin.source || selected.fingerprint !== origin.sourceFingerprint) fail("source-changed");
        return erase(state, sourceGuard(version, selected.raw));
      });
    }

    function subscribe(listener){
      const events = options.events ?? globalThis;
      const notify = event => {
        if((event.key === null || event.key === keys.v1 || event.key === keys.v2) && event.storageArea === storage()){
          listener({key:event.key});
        }
      };
      events.addEventListener("storage", notify);
      let channel;
      try{
        channel = new BroadcastChannel(keys.primary);
        channel.onmessage = event => {
          if(event.data?.key === keys.primary) listener({key:keys.primary});
        };
      }catch{}
      return () => {
        channel?.close();
        events.removeEventListener("storage", notify);
      };
    }

    return {read, previewMigration, migrate, writeDraft, restore, repairBackup, rollback,
      deleteProfile:token => change(token, erase), subscribe};
  }
  return {createStorage, keys, maxUnits,
    migrateV1:(raw, locale) => migrateRecord("v1", raw, locale), migrateV2:raw => migrateRecord("v2", raw)};
});
