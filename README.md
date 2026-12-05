# Roadline

Static Roadline website with Roadline CV 2.0 in `cv/`.

## CV 2.0 development

- Open `cv/index.html` through a local HTTP server.
- The versioned profile is stored under `roadline_cv_profile_v2` in localStorage.
- Legacy `roadline_cv_answers_v1` drafts and v1/v2 profile URLs are migrated through `cv/cv-model.js`.
- One profile produces independently configured short and detailed targeted CVs; each mode keeps its own language, recipient and disclosed sections. New profiles include the compact work-preferences snapshot in the short CV by default. Existing saved section arrays remain authoritative, so a previously disabled preferences section stays disabled.
- Interface, short CV, detailed CV and public/reader language choices persist independently. Shared profile URLs are decoded before any private browser storage is obtained and never load or migrate the viewer's local draft.
- Locale readiness is surface-specific: addressed CV requires a complete `common+cv+terms` package, public requires `common+public+terms`, and disabled preferences are preserved while rendering rolls back atomically to English.
- Optional loading/unloading, manual pallet-jack and truck-mounted-forklift facts keep experience, self-declared training/authorisation and willingness separate. They appear only in targeted CVs, not in the public preview DTO.
- Validate the Localization 2.0 registry and any present catalogs with `node scripts/check-i18n.cjs`.
- Run all model, privacy, locale and print-contract tests with `node --test tests/*.test.js`.
- Run the checkbox-group browser regression with `node tests/browser-checkbox-groups.cjs` (set `ROADLINE_NODE_MODULES` when Playwright is provided outside this repository).
- Home and Drivers use the approved RU/PL/EN/UK landing catalogs; Companies intentionally falls back to its approved EN-only catalog.

The public preview is produced by an explicit allowlist. It excludes private identity, contacts, employers, exact availability dates and document details. The preview URL is an encoded static snapshot, not encryption or revocable publication.
