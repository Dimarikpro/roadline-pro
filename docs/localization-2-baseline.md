# Localization 2.0 baseline

Captured on 2026-11-30 for Issue #9. This document records current behavior; it does not approve or implement translation migration, new languages, catalogue/registry work, legal copy changes, SEO changes, or deployment.

## Source baseline

- Base branch: `origin/main`
- Base SHA: `96a8575a95b63fc809c56cb8ee9d00497122bb0a`
- PR #8: merged at 2026-11-30 19:29:49 UTC with the same merge SHA.
- Issue #7: closed at 2026-11-30 19:29:50 UTC.
- Previous audit SHA: `7e9e74c`.
- Delta from the audit SHA: one commit, `96a8575 Add professional operations to targeted CVs (#8)`; 10 files changed, 234 insertions and 4 deletions. The delta adds optional professional-operation data/rendering/tests plus the reviewed Issue #7 screenshots and example PDF.

Tracked browser pages at the baseline are `/index.html`, `/drivers.html`, `/companies.html`, and `/cv/index.html`. Roadline CV is a static application with no package manifest or build step.

The pre-Issue #9 baseline had 33 Node tests in three files:

- `tests/app-structure.test.js`: entrypoint, assets, IDs and script loading.
- `tests/cv-model.test.js`: migration, validation, privacy, public links and CV settings.
- `tests/cv-static.test.js`: four dictionaries, render contracts, disclosure controls and print CSS.

CI is `.github/workflows/ci.yml`, triggered for pull requests and manually. Its single Ubuntu job uses current Node LTS, runs `node --check` over `cv/` and `tests/`, runs `node --test tests/*.test.js`, and runs `git diff --check`.

## Reproducible compatibility fixtures

All fixtures under `tests/fixtures/localization-2/` are synthetic. Contacts use `example.invalid` or the reserved North American `555-0100` range.

| Fixture | Baseline contract |
| --- | --- |
| v1 local draft | Migrates old answers without inferring work rights, current document validity, shifts or overnight preferences. |
| v2 single `cvVariant` | Becomes detailed mode and retains the old disclosure choices; contact is added by the existing compatibility rule. |
| v2 dual `cvVariants` | Short and detailed locale, recipient and even empty section selections remain independent. |
| v1/v2/v3 public URLs | Every version decodes both with and without `lang`; `lang` remains independent from the payload. |
| Valid addressed CV | Full professional profile and syntactically valid synthetic contact pass short and detailed validation. |
| Incomplete addressed CV | Valid name/contact do not hide missing professional fields. |
| Long text | Current sanitizer limits are snapshotted for public/private names, locality, history and recipient. |
| Availability month | Exact date becomes a public month before sharing; the current v3 round-trip loss is frozen as a known deviation. |
| PR #8 operations | Short/detailed projections are snapshotted and operations remain absent from the public DTO. |

`compatibility.snapshots.json` intentionally stores compact semantic snapshots rather than serialized whole profiles, so timestamps and unrelated optional defaults do not make the baseline brittle.

## Verified observations

The following checks were performed from this baseline branch on Windows with Node 24.22.3 and headless Google Chrome 157.0.8103.79:

- All 44 Node tests pass, including 11 new Localization 2.0 baseline tests.
- All JavaScript files under `cv/` and `tests/` pass `node --check`.
- A valid fixture reopens in the browser in short and detailed addressed-CV modes; RU, UK, EN and PL UI choices and all four public-preview choices are present.
- A v3 public URL with `lang=uk` opens read-only, hides the editor, selects UK and reports no page errors.
- The valid fixture reports ready-to-copy/print summaries in both addressed modes.
- The incomplete fixture has a valid name and contact, but copy and print both show the current generic message: `Complete the name and any contact details selected for this CV.`
- Browser print-to-PDF generated true A4 media boxes (`594.96 × 841.92` points). The short fixture is one page and was visually inspected with no clipping or overlap.
- The detailed fixture is three pages. Its first page contains only the document header and a large blank area, the main facts start on page 2, and history/contact continue on page 3. All three rendered pages were visually inspected; this pagination is baseline evidence, not a fix in this PR.

The browser screenshots and PDFs used for inspection were generated under `tmp/pdfs/localization-2/`. They are not tracked because this PR keeps only reproducible fixtures, tests and the written baseline; Issue #7 already supplies repository examples of the current UI and PDF.

## Known deviations retained without fixes

1. A stored `roadline_lang=de` is passed directly to the landing page UI even though landing content has only RU, UK, EN and PL. The CV page separately rejects `de` as a UI locale and falls back to a supported detected locale. The German professional-language value is unrelated to UI locale support.
2. `buildPublicProfile` correctly reduces `2027-01-15` to `{type:"date", period:"2027-01"}`, but the current v3 encode/decode sanitization returns `{type:"date", period:""}`. The public availability month therefore does not survive a share-link round trip.
3. Addressed-CV copy and print use one generic error message for every validation failure. A partially filled profile with a valid name and contact is still told to complete its name/contact.
4. The inspected detailed A4 fixture starts its facts on page 2 after an almost-empty header page.

## Not exercised

- The operating-system print dialog and a user-selected PDF printer were not automated; Chromium's print renderer was used directly.
- Clipboard permission behavior was not exercised. Copy composition and validation gates are covered by source-contract and model tests.
- Firefox, Safari, mobile browsers, assistive technologies and deployed-site caching were not tested.
- No site was published and no production data was used.
