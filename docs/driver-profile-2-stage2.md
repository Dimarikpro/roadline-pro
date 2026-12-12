# Driver Profile 2.0 stage 2 · private model and migration

Issue #36 builds on the stage 1 vocabulary at `4d94a29de6385cd01927a52a349e1b6f3e4ce43f`. The two CommonJS modules have no live application entry point. The editor, share reader and both addressed CVs continue to use v2.

## Migration matrix

| Parsed private input | Editable v3 facts | Recovery and compatibility |
| --- | --- | --- |
| New profile | Empty independent licences, work interests, experience, credentials and identities. Short CV includes preferences by default. | Revision starts at zero. The caller supplies real update time on a future write. |
| v1 answers | Existing trailer, region, work type and schedule mappings. Name and phone are private. Document ticks carry unknown status and legacy scope. The compatibility CE entry has unknown status and the licence question remains unanswered. | All four historic experience buckets retain their original bounds in `legacyRange`. EU status remains private. The old public reader’s range mapping is confined to the CE compatibility adapter. |
| v2 CE draft | CE declaration with status, country, expiry and scope. No credential grants a role or implies professional duration. A missing CE range produces no entry, `none` produces an explicit zero. Assets retain practice levels. Routes, working conditions, availability, languages, history, training interests and both identities use the established v2 fields. | The source record retains the distinction between absent and empty fields, as well as unknown codes, duplicate entries and text beyond v2 field limits. A contradictory equipment list under `equipmentAnswer=none` stays in recovery. Known cargo remains editable. |
| v2 with v1 ancestry | The saved v2 CE range stays editable, including a possible manual correction. | `migration.experienceReview` records both saved and historical ranges. Earlier migration metadata is preserved. |
| One historical `cvVariant` | Detailed mode receives its original locale, recipient and explicit mask, including an empty mask or excluded contact. Short receives its historical initial sections and locale. | A missing detailed mask gets the historical detailed default. Recovery retains the exact input mask. |
| Two `cvVariants` | Both locales, recipients, masks and the active mode migrate independently. Missing short sections get the historical default. | A short `featuredAssetCodes` value of `null`, `[]` or a list keeps its meaning. A malformed explicit sections value closes that mask. |
| Native v3 draft | Normalization fills missing containers and detaches all nested values. Explicit empty arrays, partial values and extensions survive repeated normalization. | Readers must check the private schema and profession. Public share envelope version 3 is a different contract. |

`migration.sourceRecord` is a private copy of the parsed input. The source key, version, original migration metadata and SHA-256 of the UTF-8 JSON serialization identify the input to this conversion. The fingerprint covers the serialization of the parsed record in key order. It does not cover whitespace from an original storage string. The snapshot can contain private contacts and historical immigration answers. Only the editable facts feed the CE adapter. Previously erased cargo or a contact choice already overwritten by an older editor can only be recovered if a source still contains it.

## Model and adapter contracts

- Licence dates use `issuedOn: {value, precision}` with precision `year`, `month` or `day`. Ordering compares only known digits. Expiry is an exact calendar day and remains current on that day. `effectiveStatus(record, today)` takes an explicit clock day and leaves the declaration intact. Code 96 belongs to B. `licences.answer=declared` records an answer, and individual entries determine the actual status.
- Each category has at most one experience entry. `declared` can omit duration. A driving licence date, work interest, job or asset never creates another category or experience range. Native facts use `self_declared` provenance and imports use `v1` or `v2`.
- Assets use the stage 1 vehicle, body and equipment codes with `level` and optional `durationRange`. The canonical MOFFETT fact uses the existing operation fields for experience, declared authorisation and willingness. Its code may be selected for short CV features. A second MOFFETT asset is invalid. Individually identified training records describe courses, certificates, employer authorisations or unspecified legacy evidence. A willingness to train stays in `training`.
- CPC and ADR are lists, each with its own status, country, scope and expiry. CPC can specify categories. ADR can leave its specialisations empty. The tachograph card is separate from optional `experience.tachographUse` with state, equipment types and duration.
- `validateDraft` reports field diagnostics without editing input. `validateAddressedExport` checks the qualification response, name and contact for the chosen mask. Optional unfinished facts remain available for correction. The future projector owns omission of unfinished facts and the complete disclosure mask.
- `legacyCEInput` constructs private input for the unchanged v2 public allowlist. It requires legacy origin and a remaining CE entry. Multiple CPC or ADR records cannot be represented unambiguously by the single legacy slot, so the adapter returns `null`. `validateLegacyPublic` applies the existing CE public minimum. These interfaces neither render nor issue a link.

## Stage 3 handoff

The next stage owns storage selection, revision checks, concurrent tabs, Web Locks, quota and denial handling, recovery, deletion of all private copies and rollback. Its future key is `roadline_cv_profile_v3`. Use the pure adapters on parsed private records, preserve old keys for rollback and account for the size and privacy of the recovery snapshot. The current modules run under Node. A browser consumer will need a compatible module entry point and the same SHA-256 serialization contract.

Regression cases reuse the repository’s synthetic v1, single-variant, dual-variant and complete CE inputs. Stage 2 snapshots and fixed-calendar tests cover the private conversion and the legacy public boundary. The existing browser smoke and checkbox suites exercise the live v2 interface.
