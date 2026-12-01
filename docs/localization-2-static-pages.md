# Localization 2.0 Task 04: static Roadline pages

## Integrated pages

`index.html`, `drivers.html` and `companies.html` now use the shared `i18n/runtime.js` resolver through `i18n/site.js`. Home and Drivers load the same RU, PL, EN or UK `landing` catalog. The former duplicated inline language blocks and page-specific detection functions were removed.

The resolver order is explicit selection, `roadline_lang`, browser preferences, then EN. `ua` and `UA` normalize to `uk`; disabled DE and malformed values cannot hide the default HTML. Merely opening a page never writes storage, and an unavailable stored choice is not deleted or replaced. Catalog requests remain fixed, same-origin and relative to the runtime script, including subpath hosting.

Every localized element has readable EN text in the HTML. If JavaScript is disabled, configuration cannot load or both the requested and EN catalog packages fail, the page therefore remains readable. Successful updates use `textContent` and fixed `content`/`aria-label` attributes; catalog HTML is never injected.

## Catalog approval policy

- `landing` is required for RU, PL, EN and UK and contains only copy already present on Home and Drivers. Existing headings and descriptions were reused for localized metadata; the original EN metadata remains the no-JavaScript baseline.
- `common` supplies the already approved accessible language label.
- `companies` is explicitly approved for EN only. A non-EN UI preference requests the full Landing + Common + Companies package and atomically falls back to EN, so the page never presents mixed navigation as an approved Companies translation.
- All registered catalogs are required. The Task 03 missing-Landing exemption is removed, and the validator rejects a Companies registration outside its explicit approved-locale list.

The existing Companies claims, including “verified professionals” and “verified drivers & operators”, are preserved verbatim. No additional verification, legal or marketing claim was introduced.

## Compatibility boundaries

Routes, links, anchor targets, layout styles and `roadline_lang` remain unchanged. The CV bridge, profile schema, professional categories, public URL allowlist, addressed-CV variants, PDF behavior and model files are untouched. Known public availability-month, generic validation feedback and detailed A4 pagination deviations remain separate baselines.
