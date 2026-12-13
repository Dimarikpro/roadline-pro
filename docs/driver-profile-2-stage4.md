# Driver Profile 2.0 · stage 4 review

Issue #40 implements the three-screen private editor designed in #33 on top of stages 1–3. The review base is `b480b43845470830049fe16ec557aa33e4c4ccde`. To rehearse, serve this checkout on localhost with JavaScript MIME types for JS and MJS, then open `/cv/pilot/` directly. The live CE editor remains at `/cv/`.

## Driver flow

| Screen | Decisions the driver makes |
| --- | --- |
| Driver and licences | Private CV name, optional professional alias, each licence status, issue date with known precision, country, expiry, scope and B code 96. Work interests have their own checkboxes. An empty draft can be saved immediately. |
| Professional experience | A separate duration, zero, unknown or unspecified duration for each category. Optional sections cover vehicles, bodies, equipment, operations, cargo and jobs. MOFFETT practice, authorisation and willingness are edited together under operations. The equipment help distinguishes HDS/HIAB, sidelifter and hooklift. |
| Qualifications and CV | CPC and ADR records, card and actual tachograph use, courses and employer authorisations, working languages, base, routes and rotation. Each CV has its own language, recipient and disclosure mask. The short CV also has automatic, empty and selected equipment settings. |

Optional groups collapse to keep the mobile form short. The driver can visit any screen in any order. Work interests never filter out other qualifications. Changing the CV mode edits that variant in place. Omitting contact prompts a recruiter-reachability notice. The driver chooses when to save. A future addressed export requires a declared licence category with a reported valid or expired status. Expiry is recorded separately from eligibility to work. A pending, absent or unknown legacy CE status cannot satisfy that gate. The pilot offers no export action.

## Migration, concurrent edits and recovery

On an empty v3 store the editor previews both legacy sources through the stage 3 adapter. Comparison shows the source generation, licence statuses, CV languages and job count. The driver can select either available source, confirm the import, or start empty. A verified v3 draft resumes directly. The editor never writes legacy keys.

The editable copy retains the read token on which it was based. A channel notification refreshes the storage observation. A stale save leaves the local inputs available. Review shows the saved values that differ on the current screen. Reloading over local edits needs confirmation. All mutations re-read storage before reporting success. An optional token from the committed transaction distinguishes even a delete/recreate race that reuses a revision number.

The recovery controls use the verified slots reported by the adapter. Restore replaces the current draft with the verified backup. Repair rebuilds a damaged backup from the current verified draft. Rollback checks the imported source before clearing the two v3 slots. Delete clears both private slots. Future storage versions disable mutation. The source material, checksums and private recovery metadata are excluded from comparisons. Browser storage is unencrypted, origin-local and subject to eviction or deletion. The pilot has no network submission, analytics, share link or public DTO.

## Verification

Local runs used Node 24.22.3 and Playwright with Microsoft Edge 159.0.4402.55 on Windows. The browser data below came from synthetic fixtures and isolated contexts.

| Check | Observed result |
| --- | --- |
| Node and i18n | All 136 Node tests passed. Catalog validation passed for four enabled locales and the generated bundle matched its source. |
| Mobile and desktop | EN at 360 px, PL at 375 px, RU at 390 px and UK at 1280 px completed the three screens. Mobile contexts enabled touch and a mobile viewport. Every screen fit the viewport with its optional groups expanded. Controls had associated labels. Keyboard navigation moved focus to the next screen heading. |
| Profile semantics | Separate empty, B, BE, C, CE and mixed profiles were saved and reopened. B96, category duration, work interests, HDS practice, MOFFETT, employer authorisation, CPC, ADR and tachograph use round-tripped independently. Both CVs retained their settings, including empty masks and all three featured-equipment states. Validation survived screen navigation. |
| Migration | Both source previews appeared together. Cancelling import left v3 empty. Explicit v1 and v2 imports and rollback retained both original strings byte for byte. Unknown CE remained unknown. A changed source and malformed JSON produced visible errors. |
| Concurrency and recovery | Two actual tabs retained unsaved input after notification and after a stale save with a missed notification. Tests exercised Web Locks and the IndexedDB fallback, quota abort and retry, denied access, size limit, future version, verified restore, backup repair, and cancellation of rollback and deletion. |
| CE compatibility and privacy | The existing browser suites passed. Both addressed PDFs were generated (94,730 and 154,827 bytes for short and detailed in this run). Existing public copy and preview excluded private contact and employer. Requests from the new editor matched only its static asset allowlist. The page URL contained no input, and the synthetic private marker did not reach the console. |

### Browser evidence

- [360 px · licence B, code 96 and separate CE work interest](pr/issue-40/mobile-identity-360.png)
- [390 px · both legacy sources, Ukrainian interface](pr/issue-40/mobile-import-390.png)

### Reproduce

Run from the repository root with Node and Playwright. The browser scripts accept `ROADLINE_NODE_MODULES` and `BROWSER_EXE`. Set `ROADLINE_EDITOR_SCREENSHOTS` to an output directory to capture the two synthetic screenshots.

```sh
node --test tests/*.test.js
node scripts/check-i18n.cjs
node scripts/build-i18n-bundle.cjs --check
node tests/browser-smoke.cjs
node tests/browser-checkbox-groups.cjs
node tests/browser-driver-profile-storage.cjs
node tests/browser-driver-profile-editor.cjs
```

On this Windows checkout Git initially converted the generated catalog bundle to CRLF. Regenerating it with `node scripts/build-i18n-bundle.cjs` restored the tracked LF content before the byte-for-byte check. The PR contains no catalog bundle change.

## Changed files

| Files | Purpose |
| --- | --- |
| `cv/pilot/index.html`, `editor.css` | Isolated entry, local resource policy and responsive layout |
| `cv/pilot/editor.mjs`, `form.mjs`, `messages.mjs` | Session, recovery, three screens and pilot-only messages. Shared term labels, existing UI copy and enabled locales use the catalog bridge. |
| `cv/driver-profile-storage.js`, `cv/driver-profile-v3.js` | Optional write receipt and future addressed-export licence minimum |
| `tests/driver-profile-editor.test.js`, `tests/browser-driver-profile-editor.cjs` | Pilot localization, isolation and real-browser UI coverage |
| `tests/driver-profile-storage.test.js`, `tests/driver-profile-v3.test.js` | Exact committed-pair and draft/export regressions |
| `docs/driver-profile-2-stage4.md`, `docs/pr/issue-40/*.png` | Review report and screenshots |

## Review limits and handoff

The mobile results are Chromium emulation. Physical iOS/Android devices, Safari, Firefox, spoken screen-reader output and sessions with actual drivers remain untested. The page has a direct opt-in URL. Device access and same-origin scripts can expose local data. Browser notifications can be missed, so the transaction compares both slots on each mutation.

For a separately approved stage 5, use the stored short and detailed settings and the tightened export validator. Preserve the explicit masks and the distinction between automatic and deliberately empty featured equipment. The public allowlist and both CE PDF generators remain owned by the existing CE path.
