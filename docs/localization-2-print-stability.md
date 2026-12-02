# Localization 2.0 / Task 08 print stability

## Scope and diagnosis

This task starts from merged PR #22 (`ac251ef0fe1122e5c4aeaf7231ef642a73d07752`) and changes only the addressed-CV print stylesheet, print readiness flow, tests and this evidence note. It does not change professional facts, public DTOs or URLs, locale packages, the enabled-locale list, or later Localization 2.0 features.

The baseline detailed fixture reproduced a three-page A4 PDF. Page 1 contained only the document heading (101 extracted characters); the first facts started on page 2. The print stylesheet combined `inline-block` detailed sections with `break-inside: avoid-page`. Chromium treated the section line boxes as atomic pagination units and moved the whole section flow after the heading.

Detailed print now uses normal block flow. A section may fragment, while its heading, each fact row and each ordinary history entry keep sensible break constraints. Long titles, labels, values, recipients, notes and contacts use non-lossy wrapping. Short print retains its two-column grid and section-level avoidance. Print rules explicitly restore the A4 heading and fact-row layout so narrow screen media queries do not change Android-emulated print output.

The print button still performs the existing addressed-CV validation before printing. It synchronously refreshes the current projection, waits for `document.fonts.ready` and two animation frames, then invokes the ordinary `window.print()` dialog. It does not patch or save the profile, change any locale, bypass privacy gates, or select browser printer settings.

## Measured browser/PDF evidence

Chrome headless print-to-PDF used CSS print media, `preferCSSPageSize`, print backgrounds and the repository's synthetic Localization 2.0 fixture. Media boxes were `594.96 × 841.92` points on every page (A4). Generated evidence stayed under `tmp/pdfs/issue-23-baseline/` and is not committed.

| Case | Result |
| --- | --- |
| Reference short, PL, contact on | 1 page before and after; 1,033 extracted characters; readable two-column layout |
| Reference detailed, UK, all six sections | Before: 3 pages with per-page character counts `101 / 1345 / 224`; after: 2 pages with `1447 / 224`; facts now start on page 1 |
| Reference detailed, Android emulation | 412 × 915 viewport plus print media produced the same 2 pages and per-page text counts as desktop |
| Stress short, EN, contact off | 1 readable A4 page; only qualifications, experience and languages were present |
| Stress detailed, EN, contact on | 2 A4 pages; five long history entries, wrapped notes, a long heading, recipient and email were present without clipping |
| Stress detailed, Android emulation | Same page count, extracted text counts and section/contact visibility as desktop |
| User-triggered print flow | The print stub was reached only after `document.fonts.status === "loaded"`; localStorage was byte-for-byte unchanged and no page error occurred |

The smoke set exercises PL short, UK detailed, RU detailed and EN stress output. Unit projection tests additionally cover all four enabled CV locales. PDF extraction was compared with the projected document semantics: selected headings and history entries were present, the long contact was absent from the contact-off short PDF and present in the contact-on detailed PDF, and no replacement or NUL characters appeared.

## Unicode and fonts

The stress projection includes `Łódź, Żaneta`, `Київ, ї, є, ґ`, `Straße, Übergröße`, `Étoile, œ`, and decomposed `Café, Ångström`, alongside mixed original text. DOM/copy projection tests preserve the decomposed code points exactly and prove projection does not mutate the sanitized profile. Chrome's PDF text map canonically composes the decomposed sequences to `Café, Ångström`; extraction remains NFC-equivalent and visually identical, with no transliteration or missing text.

No font asset was added. The regular and bold Windows Segoe UI faces cover all 18 distinct non-ASCII/combining code points in the stress set. Chrome embedded subset fonts for Segoe UI, Segoe UI Bold and Segoe UI Black in the PDFs. Using installed platform fonts avoids redistributing font files or introducing a new font licence.

## Browser and print-dialog matrix

| Target | Automated result | Actual OS dialog follow-up |
| --- | --- | --- |
| Chromium desktop (Chrome on Windows) | Reference and stress PDFs, print-click readiness, A4, section/privacy and visual render checks passed | Open the existing Print / save PDF button; keep A4 and default scale; verify preview page count, then cancel or save locally |
| Android-emulated Chromium | 412 × 915 viewport with print media matched desktop pagination and text | On a physical Android device, verify the system print service keeps A4 and does not add vendor headers/footers |
| Edge/Chromium | Same CSS/engine is expected; Chrome is the measured Chromium target | Check the Windows Edge preview with A4, default scale and headers/footers off if the user normally disables them |
| Firefox | Browser engine unavailable in this workspace | Check A4, first-page content, history breaks and long email wrapping in Firefox print preview |
| Safari/WebKit | Safari is unavailable on Windows and Playwright WebKit is not installed | Check the same items in macOS Safari print preview, especially system-font substitution |

The operating-system destination picker and a real PDF printer were not automated because they are modal, environment-specific user choices. The checks do not silently force margins, scale, headers/footers or a destination, and do not bypass the system print dialog.

## Reproducible checks

- `node --test tests/*.test.js`
- `node scripts/check-i18n.cjs`
- `node scripts/build-i18n-bundle.cjs` followed by a clean diff check for bundle determinism
- `node --check` for every `.js` and `.cjs` file under `cv`, `i18n`, `scripts` and `tests`
- `git diff --check`
- Chromium PDF smoke plus text/media-box inspection with `pypdf`
- Poppler page rendering followed by visual inspection of every reference and stress page
