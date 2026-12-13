# Driver Profile v3 · private CV preview and PDF

Review for [issue #42](https://github.com/Dimarikpro/roadline-pro/issues/42), based on `f28353ad95b17eff539bb5788930b0b3e2991f7a`. The stage 2 model, stage 3 storage, stage 4 editor and the [parent architecture](https://github.com/Dimarikpro/roadline-pro/issues/33) supply the data and disclosure contracts. Rehearse on localhost at `/cv/pilot/`. On step 3 choose the variant, open its CV settings and inspect the private preview. The preview updates as the driver edits, including before saving.

## Document and disclosure contract

`projectAddressed(profile, mode, today, tools)` produces localized document strings and ordered sections. The inputs include a civil date, the v3 model, formatter and catalog bridge. The renderer accepts only this projection. Field selection is explicit. Unknown catalog codes are filtered before translation. There is no dependency from either existing CE entry point into the pilot.

| Source | Addressed output rule |
| --- | --- |
| Identity and recipient | CV name and the active variant’s recipient. All professional facts are labelled as driver declarations. |
| Qualifications | Individual category/status, code 96 on B, expiry, country and stated scope. Detailed adds supplied issue dates at their recorded precision and separate training/authorisation records. CPC, ADR and card have independent statuses. A past expiry changes valid/held to expired on the document date. |
| Experience | Per-category declared practice, including zero and historic v1 ranges. For short equipment, automatic selects up to three by practice level with stable input order at equal levels. A list follows the driver's selection, including an empty list. MOFFETT comes from operations. Detailed adds operational practice, authorisation, willingness, cargo and actual tachograph use. |
| Preferences and languages | Recorded work interests, base, routes, work pattern, availability and languages. Detailed also shows selected working conditions and willingness to train. |
| History and contact | Only under their respective section choices. History uses supplied employer, role, start/end month and summary. Missing dates stay unspecified. Contact uses the selected type, value and associated contact time. |
| Empty mask | No optional sections. Name and the chosen recipient still identify the addressed document. Each variant keeps its own settings. |

The editor reads the in-memory draft for preview and export. Neither action writes storage. The existing `validateAddressedExport` gate requires an explicitly declared valid or expired licence, a CV name and a valid contact when contact is selected. Export also requires an enabled output locale. Incomplete profiles can be saved and previewed. Validation messages refer to the field or licence row in the interface language. The output uses the variant language.

## PDF behavior

The explicit export action fills the print-only document after validation. CSS prints that document with A4 margins and excludes the private form, comparisons and recovery UI. The print document is cleared after the dialog closes. There is no upload, external font, share URL or change to the original storage keys.

Chromium’s **Save as PDF** dialog proposes a filename such as `Roadline-CV-short-ru.pdf`. The browser controls the destination, final filename, paper settings and optional headers/footers. The UI asks for A4 and disabled browser headers/footers. Long content can flow across pages in either mode. The test drives the actual export button and Chromium print compositor, substituting for the interactive OS dialog.

## Observed results

Node 24.22.3 and Microsoft Edge 159.0.4402.55 on Windows. The examples below use synthetic drivers and organisations.

| Fixture or check | Result |
| --- | --- |
| B van, EN | 1 short A4. Code 96 on B. No BE, CPC or ADR inferred. |
| BE towing, PL | 1 short A4. Explicit zero professional BE experience and separate vehicle/trailer practice. |
| C rigid and HDS/HIAB, RU | 1 short A4. Equipment practice shown. |
| CE international, UK | 1 short A4. Selected BDF and canonical MOFFETT. Expired CPC, absent ADR, unknown card and pending operation authorisation stay distinct. |
| Mixed C/CE, long Unicode history | 14 jobs with a summary spanning a page break. Detailed and deliberately history-inclusive short both produced 3 A4 pages including the final job. |
| Migrated v1 and v2 | Each produced 1 short A4 after explicit import. Unknown v1 CE initially blocked export. An unsaved declaration of expired CE allowed export and the historic range survived. V2 hidden contact/employer and recovery markers stayed private. Both original strings remained byte-identical. |
| Independent disclosure | BE unsaved recipient, disclosed detailed CV and explicitly empty short mask each produced 1 A4. Selected contact/history appeared only in the intended variant. Unsaved preview and PDF left the saved recipient intact. |
| PDF privacy and layout | All 11 PDFs (15 pages) matched the full visible preview text after Unicode/whitespace normalization. Every page was A4, contained text, and all glyphs stayed inside the checked margins. Hidden markers were absent from extracted text and document metadata. Poppler rasters were reviewed for wrapping and glyphs. |
| Incomplete drafts | Blank and unconfirmed v1 profiles showed localized field errors. The export action created no print request. |
| Node and i18n | 144 tests passed. Catalog validator passed (4 enabled locales, 143 concepts). Generated catalog matched its sources. |
| Existing browser suites | CE smoke generated both PDFs (94,730 / 154,827 bytes). Issue #32 short PDFs passed in all four languages. Checkbox flows, public disclosure, v3 mobile editing, two-tab conflict/recovery, migration and rollback checks passed. |

[Russian short CV · A4](pr/issue-42/C-short.pdf) · [Private preview](pr/issue-42/C-short.png)

[Ukrainian detailed CV · three A4 pages](pr/issue-42/long-detailed.pdf) · [Long history in the editor](pr/issue-42/long-detailed.png)

## Reproduction

Run from the repository root. Browser suites accept `ROADLINE_NODE_MODULES` for Playwright and `BROWSER_EXE` for Chromium. The PDF suite needs Python with `pdfplumber` and `pypdf`. Set `PYTHON` to its executable if necessary. It writes local evidence to `tmp/pdfs/issue-42/`.

```sh
node --test tests/*.test.js
node scripts/check-i18n.cjs
node scripts/build-i18n-bundle.cjs --check
node tests/browser-pilot-cv.cjs
node tests/browser-driver-profile-editor.cjs
node tests/browser-driver-profile-storage.cjs
node tests/browser-smoke.cjs
node tests/browser-checkbox-groups.cjs
node tests/browser-issue-32.cjs
```

## Changed files and review handoff

| Files | Purpose |
| --- | --- |
| `cv/driver-profile-v3.js` | Check the selected variant against the enabled CV locale registry on final export. |
| `cv/pilot/projection.mjs`, `document.mjs` | Pure allowlisted document projection, DOM text rendering, print lifecycle and filename. |
| `cv/pilot/editor.mjs`, `form.mjs`, `index.html`, `editor.css`, `messages.mjs` | Variant control, live preview, localized diagnostics, PDF action and A4 layout. |
| `tests/pilot-cv.test.js`, `fixtures/driver-profile-2/pilot-cv.cjs` | Projection and fixture matrix. |
| `tests/browser-pilot-cv.cjs`, `browser-driver-profile-editor.cjs`, `check-pilot-pdfs.py` | Browser and PDF assertions using the pilot’s static request allowlist. |
| This report and `docs/pr/issue-42/` | Synthetic review samples and screenshots. |

Owner review should cover disclosure choices, translated terminology and readability of the samples. Physical mobile print dialogs, Safari, Firefox and sessions with actual drivers remain untested. The next-stage decision belongs to the owner after technical review.
