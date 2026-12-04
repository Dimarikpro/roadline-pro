# Issue #32 evidence - short addressed CV recruiter snapshot

## Behaviour and compatibility

- New profiles select `preferences` in the short CV by default.
- A saved `cvVariants.short.sections` array remains authoritative, including an empty array or an explicit omission of `preferences`.
- Profiles with the legacy single `cvVariant` keep the historical short selection (`qualifications`, `experience`, `languages`, `contact`) so migration does not broaden disclosure.
- The short snapshot contains only base, routes/geography, work pattern and availability. Empty facts are omitted. The detailed CV projection is unchanged.
- No work-authorisation field or inference is included.

## Visual comparison

The before images were printed from unmodified `origin/main` at `22e1f2a`. The after images use the same synthetic profile and browser print settings.

| Locale | Before | After |
| --- | --- | --- |
| Polish | [PNG](before-short-pl.png) | [PNG](after-short-pl.png) / [PDF](short-pl.pdf) |
| English | [PNG](before-short-en.png) | [PNG](after-short-en.png) / [PDF](short-en.pdf) |
| Russian | - | [PNG](after-short-ru.png) / [PDF](short-ru.pdf) |
| Ukrainian | - | [PNG](after-short-uk.png) / [PDF](short-uk.pdf) |

All four after PDFs are one-page A4 documents rendered by headless Microsoft Edge. Poppler renders were visually inspected for clipping, overlap, glyph errors and wrapping. Text extraction confirms base, route geography, `3/1` and the exact start date in every locale, with no replacement glyphs.

## Automated coverage

- `node --test tests/*.test.js`
- `node tests/browser-issue-32.cjs <source-root> <output-root> after`
- Existing checkbox-group browser regression
- Existing Edge browser smoke flow

The Issue #32 browser check also verifies saved section exclusion after reload, the unchanged detailed preferences layout, public-preview privacy, and PL/EN/RU/UK PDF output.
