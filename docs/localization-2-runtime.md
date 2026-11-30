# Localization 2.0 runtime and catalog policy

Issue #11 adds infrastructure only. `i18n/locales.json` is the single source of truth for locale metadata, aliases, enabled surfaces and fixed catalog paths. The current production pages do not load `i18n/runtime.js`; existing page dictionaries, localStorage keys, public URLs and PDF behavior therefore remain unchanged.

The supported production locale set stays RU, PL, EN and UK. The legacy `ua`/`UA` spelling resolves to `uk`. DE is recorded so that future data can be recognized safely, but it is disabled for UI, addressed CV and public surfaces and has no catalog paths.

## Transitional catalog policy

Task 03 will extract the current inline dictionaries into catalogs. Until that work lands, `catalog-contract.json` sets `catalogPolicy.required` to `false`: a missing catalog is expected and does not fail CI. This exception applies only to absence. Any catalog file that is added under `i18n/catalogs/`, or any registered catalog path that exists, is parsed as strict UTF-8 JSON and must satisfy the full contract. Unregistered catalog files fail validation.

The validator rejects a BOM, malformed UTF-8, invalid JSON, duplicate object keys, non-string messages, HTML-like templates, unsupported placeholder grammar, missing required keys, missing or extra named placeholders, invalid locale tags or aliases, unsafe or cross-origin catalog paths, and enabled locales without registered namespace paths.

Legal catalogs are fail-closed. They require an exact locale, jurisdiction and revision tuple in `legalPolicy.approvals`, and both the global policy and that approval must be enabled. There are no approvals in Task 02, so adding or loading a legal catalog is rejected.

## Runtime integration contract

`i18n/runtime.js` works as a browser global (`RoadlineI18n`) and as a CommonJS module for Node tests. Integration code supplies the parsed registry and contract to `createRuntime`, or uses `bootstrap` to fetch the two fixed configuration files from the runtime directory.

Locale resolution evaluates an explicit choice, stored preference and browser preferences in that order, then falls back to EN. An unavailable stored locale is reported through `preserveStoredPreference`; consumers must not overwrite that stored value merely because the locale is temporarily unavailable on a surface.

Catalog requests use only paths already present in the registry and namespaces present in the contract. General cache and in-flight request keys include release, locale and namespace. Legal keys additionally include the exact approved jurisdiction and revision, so one approved legal tuple can never satisfy another.

CV and public-profile bundles are declared in `catalog-contract.json`. `loadCatalogPackage` loads every required namespace in one locale. If one requested-locale namespace fails, the whole bundle is retried in EN; if the full EN bundle also cannot load, the call fails without returning partial catalogs. `loadLatestChoice` uses this atomic loader, marks superseded results as stale and calls `onReady` only for a complete latest bundle.
