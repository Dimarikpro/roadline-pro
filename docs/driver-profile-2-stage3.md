# Driver Profile 2.0 stage 3 · private browser storage

The opt-in adapter persists one private v3 draft with independent short and detailed CV settings. The live v2 editor, share reader and PDF generator have no import of the adapter. Tests use synthetic records.

## Ownership and privacy

| Location | Key or record | Owner and contents |
| --- | --- | --- |
| localStorage | `roadline_cv_answers_v1` | Legacy editor. Read only on explicit v1 preview, import or rollback. |
| localStorage | `roadline_cv_profile_v2` | Live CE editor. Read only on explicit v2 preview, import or rollback. |
| IndexedDB database `roadline_cv_profile_v3`, version 1, object store `records` | `roadline_cv_profile_v3` | Current private v3 envelope. |
| Same IndexedDB store | `roadline_cv_profile_v3_backup` | One independently checksummed last-known-good envelope. Initial save seeds both slots. |

Each envelope stores its format version, random commit ID, profile and SHA-256 checksum of the UTF-8 JSON serialization of `[commitId, profile]`. An editable profile stores its source fingerprint and parsed original under `migration`. This may include private contacts, historical immigration answers and unknown fields. Ordinary saves preserve the migration metadata. Each slot contains at most one profile with its source snapshot and original metadata. No backup chains, temporary records or journals are maintained by the adapter. Each serialized slot and each legacy input is limited to 524,288 UTF-16 code units. Reads report per-slot size. The browser's shared quota may be smaller.

Browser storage is device-, browser-profile- and origin-local. The adapter provides no encryption. Same-origin code can read or modify it. Checksums detect accidental damage and provide no authentication. Clearing site data, eviction, device loss and damage to both slots can remove all v3 recovery options. A retained legacy source can recover the imported facts only. No raw profile, fingerprint or contact is sent to a server, logged or broadcast. Explicit deletion removes both v3 records, including recovery metadata, in one transaction. Database/store definitions remain empty. Both legacy keys and unrelated site data are retained.

## Entry and API

On a secure origin (including localhost), import `cv/driver-profile-browser.mjs` as a native ES module. Its relative imports load the existing formatter, catalog data, v2 helpers, v3 model, migration core and storage modules. Serve JS and MJS with a JavaScript MIME type. The classic modules' CommonJS branches are inactive in browsers. Node's synchronous `cv/driver-profile-migration.js` entry retains its original interface and owns the only Node crypto dependency. The browser's pure `migrateV1(parsed, locale)` and `migrateV2(parsed)` return promises. Both runtimes use the same conversion rules and hash the UTF-8 bytes of `JSON.stringify(parsedRecord)` in property order. Whitespace outside the parsed values does not affect the source fingerprint.

```js
import {createStorage} from "./cv/driver-profile-browser.mjs";
const store = createStorage();
const observed = await store.read();
const preview = await store.previewMigration("v2");
// Only after the user chooses the previewed source and confirms import.
if (observed.ok && observed.state === "empty" && preview.ok) {
  const saved = await store.migrate("v2", preview.fingerprint, observed.token);
  // Inspect saved.ok and saved.code before reporting success.
}
```

All storage operations return promises with `{ok:true, ...}` or `{ok:false, code}`. A read failure provides no token. A successful read reports the state of both slots, a private primary profile when verified, and an opaque token covering the exact pair. Pass the original token to the requested mutation. A revision alone is insufficient after deletion, recovery or recreation. Newly created drafts have revision zero. Every successful profile write stamps UTC time, a unique commit ID and one more than the highest **readable** revision. A damaged latest revision can lead to reuse of its numeric value during recovery. The token still changes.

## Migration, recovery and rollback matrix

| Observed state or action | Request | Result |
| --- | --- | --- |
| No v3 records, v1 and/or v2 present | `previewMigration("v1", locale)` or `previewMigration("v2")` | Return the selected parsed source's fingerprint and private v3 preview. Both legacy keys keep their original bytes. Reading v3 never triggers import. |
| Explicitly accepted preview and empty v3 | `migrate(version, fingerprint, token, locale)` | Re-read the selected source, convert using the same preview locale, recheck source bytes before queuing writes, save primary and backup together. A changed parsed record reports `source-changed`. |
| Empty v3 or two verified slots | `writeDraft(jsonDraft, token)` | Check token and draft revision, normalize the private JSON draft, preserve explicit empty masks and unknown extensions, rotate the former primary into the backup. Incomplete answers may be saved. |
| Two tabs edit the same observation | Any mutation | One transaction can replace that pair. The stale caller receives `conflict`; keep its unsaved draft available and read fresh state. |
| Primary lost or damaged, or user requests previous revision | `restore(token)` | Copy the verified backup into a new primary revision. Preserve that backup. Recovery requires an explicit decision. |
| Verified primary with missing or damaged backup | `repairBackup(token)` | Copy the verified primary into the backup. Ordinary saves are blocked until repair. |
| Corrupt JSON, checksum failure or a missing slot | `read()` | Return `attention-required` with diagnostics. Both slots must be absent for `empty`. Future database or envelope versions block mutation. Unsupported foreign IndexedDB value types produce a read error. |
| Write or backup fails, permission denied, quota exhausted, size cap exceeded | Retry after resolving the reported failure | Both v3 records retain the last committed state. A browser interruption around transaction completion requires a fresh read to discover whether the entire commit happened. |
| Imported profile, verified retained source | `rollback(token)` | Validate the source fingerprint, then discard both v3 copies atomically. Later v3 edits are discarded by explicit choice. Existing v1/v2 editor precedence still applies. |
| Native v3, missing or changed legacy source | `rollback(token)` | Return `no-migration`, `source-missing` or `source-changed`. All surviving records remain available. |
| User explicitly discards v3 | `deleteProfile(token)` | Delete primary, backup and their embedded migration copies together. Works for damaged serialized v3 records. |

## Concurrency and failure boundaries

Mutations request an origin-scoped exclusive Web Lock named `roadline_cv_profile_v3` when available. They read and hash a consistent pair, prepare the replacement outside the database transaction, then compare both serialized slots again inside one IndexedDB read/write transaction before changing either. An aborted backup or primary request aborts the transaction. This same atomic comparison works without Web Locks. If IndexedDB is denied or unavailable, the caller receives a failure. The adapter never substitutes an in-memory successful save or attempts a localStorage compare-and-swap.

The v2 editor writes localStorage independently and cannot participate in an IndexedDB transaction. An import or rollback checks the selected source again immediately before writing. A concurrent legacy edit can still occur after that check. Legacy bytes always remain under the legacy editor's ownership. A later rollback detects a changed fingerprint and stops. Reading can create empty IndexedDB metadata on first access.

`subscribe(listener)` returns an unsubscribe function. V3 commits publish a key-only BroadcastChannel message. Native storage events identify legacy source changes. Notifications may be missed; the next read and transactional comparison determine the outcome. Within an isolated stage 4 editor, handle `conflict`, `attention-required`, unsupported versions and quota/permission failures explicitly. Ask the driver to choose migration, restore, rollback or deletion and explain which copies each operation retains. Profiles and recovery snapshots belong only on private surfaces. Continue to route public output through the established allowlist.

## Verification

Run `node --test tests/*.test.js`, `node scripts/check-i18n.cjs` and `node scripts/build-i18n-bundle.cjs --check`. The two-tab integration suite is `node tests/browser-driver-profile-storage.cjs`. It loads the browser entry against a synthetic loopback origin and exercises real Web Locks, IndexedDB and BroadcastChannel. The existing `tests/browser-smoke.cjs` exports both PDFs, and `tests/browser-checkbox-groups.cjs` exercises the live editor. Browser scripts accept `ROADLINE_NODE_MODULES` for Playwright and `BROWSER_EXE` for the local Chromium executable.
