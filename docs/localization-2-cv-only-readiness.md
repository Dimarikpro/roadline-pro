# Localization 2.0: independent CV-only locale readiness

Issue #27 separates locale readiness by output surface without activating a new production language.

## Surface contracts

- `ui` readiness is controlled by `enabled.ui` and the complete UI bundle.
- `cv` readiness is controlled by `enabled.cv` and one complete `common + cv + terms` bundle.
- `public` readiness is controlled by `enabled.public` and one complete `common + public + terms` bundle.

The static catalog bridge computes readiness independently for each surface. A locale is listed only in selectors for surfaces where both the registry flag and the complete bundle are present. A missing key makes that surface package unavailable; rendering then uses the complete English package instead of combining languages.

## Saved preferences and rollback

Addressed-CV preferences store a valid canonical base locale independently for short and detailed CVs. Storage does not convert an unavailable preference to English. At render time the bridge resolves the effective locale for `cv`:

1. If the saved locale is enabled and complete for CV, use it.
2. Otherwise render the complete English CV package and show English as the effective selector value.
3. Keep the saved preference unchanged, so re-enabling the same complete locale restores it without data loss.

UI, editor public preview and shared-reader choices continue to use separate keys and surface allowlists. A CV-only locale is absent from UI/public selectors and cannot be accepted from a public `lang` URL parameter.

## Privacy and output behavior

Locale selection changes presentation only. It does not change the professional model, infer a market, nationality, work authorisation or working language, or expand the public-profile allowlist. Addressed-CV contact and section choices remain explicit. Copy uses the same structured projection as screen rendering; print keeps the existing A4 preparation and stylesheet.

## Production German gate

German remains disabled for `ui`, `cv` and `public`, is excluded from the generated browser bundle and is not shown in any selector. Its draft catalogs and wording are unchanged. Activation still requires the separate approvals recorded in `localization-2-german-review-gate.md`.
