# Localization 2.0 public URL compatibility

Issue #21 / Task 07 starts from merged PR #20 at `f2a98fef43534698b3768522ade776524d35206b`. It audits the public share path without changing the private profile schema, public URL version, enabled locales or A4 layout.

## A07 failure and boundary fix

The editor path first called `buildPublicProfile()`, which reduced a private availability date such as `2027-01-15` to the allowlisted public value `{type:"date", period:"2027-01"}`. `encodePublicProfile()` then called `sanitizePublicProfile()` again. Before Task 07, that boundary reused a helper that looked only for `availability.date`; because a public DTO correctly has only `period`, sanitization returned an empty period. The resulting v3 link and shared reader lost the month.

Public availability normalization now follows these rules:

- for `type:"date"`, a valid, strict `YYYY-MM` `period` is retained;
- a compatible legacy `YYYY-MM-DD` `date` may supply the month only when it is a real local calendar date;
- the public result always contains only `{type, period}` and never retains or serializes day precision;
- impossible or non-exact months and dates are rejected; a valid period takes precedence over a legacy date;
- every other availability type has an empty `period`.

The editor preview and decoded shared reader both consume the same allowlisted DTO and structured output projection. RU, UK, EN and PL therefore render the same retained month using their existing locale formatter.

## Compatibility and privacy

- Frozen v1 and v2 `answers` links still migrate through the existing legacy path. Frozen and newly generated v3 public DTO links remain readable with or without `lang`.
- The share contract remains `?profile=...`, optional supported `lang`, and `#public-profile`; the share version remains 3 and the public DTO version remains 1.
- The legacy empty-name fallback remains the literal `Driver C+E`.
- Reader language switching changes only the supported `lang` parameter. It preserves the encoded payload, unrelated query parameters and anchor.
- Shared mode is classified before obtaining `localStorage`; it does not read, migrate, write or delete the viewer's private profile or legacy draft.
- Public URL payloads, DOM projections and copied text are built only from the public DTO allowlist. Private name, contacts, employers, exact dates, migration metadata and professional operations remain excluded.
- `cv/index.html` retains `<meta name="referrer" content="no-referrer">`. The CV application does not transmit a public profile through `fetch`, XHR or beacon requests.

Malformed, unsupported-version and over-limit payloads continue to fail closed. Task 07 does not change A4 pagination, add locales or professional categories, rewrite professional data, update marketing copy, deploy the site or address Task 08.
