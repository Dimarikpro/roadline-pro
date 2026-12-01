# Localization 2.0 Task 03: CV catalog inventory

## Scope and coverage

The approved RU, PL, EN and UK copy formerly embedded in `cv/cv.js` is now stored as UTF-8 JSON. No wording was edited during extraction.

| Legacy source | New source | Coverage |
| --- | --- | ---: |
| `TEXT.<locale>.<key>` editor/shared copy | `i18n/catalogs/<locale>/common.json` | 137 keys per locale |
| `TEXT.<locale>.<key>` addressed-CV copy | `i18n/catalogs/<locale>/cv.json` | 21 keys per locale |
| `TEXT.<locale>.<key>` public-preview copy | `i18n/catalogs/<locale>/public.json` | 13 keys per locale |
| `VALUE_LABELS.<group>.<code>.<locale>` | `i18n/catalogs/<locale>/terms.json` via a semantic concept ID | 121 terms in 23 groups per locale |
| `TEXT` arrays `stepNames`, `stepTitles`, `stepIntros` | flat keys `<name>.0` through `<name>.5` in `common.json` | 18 keys per locale |
| HTML `aria-label` values | `brandLabel`, `language`, `profileStepsAria`, `outputTypeAria` in `common.json` | all four static accessible names |
| HTML recipient placeholder | `recipientPlaceholder` in `cv.json` | all four locales |

The contract lists every key and its exact placeholder set. The validator rejects missing or unexpected keys, placeholder drift, malformed UTF-8, BOMs, duplicate JSON keys, unregistered catalogs and a stale browser bundle. Only the four future `landing.json` catalogs remain exempt until Task 04.

## Namespace mapping

- `common`: editor shell, steps, form labels/help, statuses/errors, shared professional section headings, hidden/screen-reader copy and generic copy feedback.
- `cv`: addressed short/detailed controls, recipient metadata, copy/print status and addressed operation row label.
- `public`: public-preview controls, privacy warning, read-only badge and shared-preview status.
- `terms`: display labels for professional values only.

Every legacy scalar keeps its original key in its assigned namespace. The only key-shape change is the intentional flattening of the three six-item step arrays. Professional labels use the semantic IDs recorded in `i18n/terms/concepts.json`; the model codes remain separate values such as `manual_pallet_jack` and never come from translation-object keys.

## Compatibility bridge

`scripts/build-i18n-bundle.cjs` deterministically builds `i18n/catalog-bundles.js` from the JSON sources and contract. The page loads that same-origin package and `i18n/catalog-bridge.js` synchronously before `cv/cv.js`. This is the transitional adapter for the existing static site:

- rendering, language changes, copy and print remain synchronous;
- a locale becomes usable only when all four migrated namespaces have exact key parity;
- an incomplete requested locale falls back as one complete EN package, never as mixed-language output;
- incomplete EN fails closed during bridge startup;
- `ua` input still resolves to `uk`, while DE remains disabled as a UI/CV/public locale;
- storage keys, public URL encoding, profile schema and existing data need no migration.

The dependency-free Task 02 runtime remains available for future asynchronous consumers. Its CV and public bundles now include `terms`, and its same-origin loader validates the same strict catalog contract.

## Deliberately unchanged baselines

The known public availability-month round-trip deviation, generic addressed-CV validation message and detailed A4 pagination limitation are unchanged. Landing/Companies localization, DE activation, UI-language state redesign and projection/format refactoring remain outside this task.
