# Localization 2.0 output projection

Issue #19 replaces the former DOM-to-copy path with a structured output contract. `cv/cv-output.js` produces either a public projection from the allowlisted public DTO or an addressed-CV projection from the private profile plus the selected mode, locale, recipient and sections. The two inputs remain deliberately separate. DOM rendering, accessible labels and clipboard text consume the same section, field, entry and metadata objects.

`i18n/format.js` is the display-only formatting boundary. It validates Gregorian `YYYY-MM-DD` and `YYYY-MM` values before using `Intl.DateTimeFormat` with a UTC calendar anchor, and uses `Intl.ListFormat` for localized lists. Invalid dates fail closed, while existing unknown and ongoing states receive localized labels. Projection never writes formatted values back to the profile or rewrites professional free text.

Addressed-CV validation gates remain in `cv/cv-model.js`. Every current validation code maps to an exact catalog reason. Invalid export feedback uses the active interface locale, independently of the short or detailed CV output locale, and is exposed through the existing status region with `aria-live="polite"` and `aria-atomic="true"`.

Compatibility boundaries remain unchanged:

- v1 drafts, v2 profiles, legacy single-CV settings and v1/v2/v3 public URLs still migrate through the existing model;
- UI, public preview, short CV and detailed CV language choices remain independent;
- the public URL contains only the existing allowlist and shared readers do not access private browser storage;
- recipient, selected sections, contact disclosure, mode ordering, synchronous rendering and original professional text are preserved;
- public availability-month serialization remains reserved for Task 07;
- detailed A4 pagination remains reserved for Task 08;
- DE UI/CV activation and B/D professional categories remain out of scope.

Verification uses `node scripts/check-i18n.cjs`, deterministic bundle comparison, syntax checks and the complete `node --test tests/*.test.js` suite. Browser smoke covers the valid fixture in both modes, DOM/copy field parity, four preview locales, independently configured UI/CV locales, localized invalid-export feedback, shared-reader storage isolation and private-field exclusion. Chromium print-to-PDF keeps the short fixture on one `594.96 × 841.92` point A4 page. The detailed fixture remains three A4 pages with the known header-first pagination behavior reserved for Task 08.
