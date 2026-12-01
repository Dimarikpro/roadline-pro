# Localization 2.0 Task 05: language state and storage lifecycle

## Pre-change audit

The Task 04 application used four storage keys in `cv/cv.js`:

| Key | Previous read/write behaviour |
| --- | --- |
| `roadline_lang` | Read during every bootstrap and written by the interface-language selector. |
| `roadline_public_preview_lang` | Read during every bootstrap and written by both the editor preview and shared-reader selectors. |
| `roadline_cv_profile_v2` | Read, sanitized and sometimes rewritten during bootstrap. It was also rewritten by every addressed-CV render, including renders triggered by interface or public-language changes. |
| `roadline_cv_answers_v1` | Read during bootstrap to migrate or backfill a v2 profile. Migration wrote `roadline_cv_profile_v2` but deliberately retained the legacy draft. |

`roadline_cv_step_v2` was read during every bootstrap and written for step navigation. `loadShared()` decoded and canonicalized the public URL first, but the common bootstrap then still read the interface preference, step, private v2 profile and legacy draft. Consequently a shared URL could load or migrate the viewer's unrelated local draft. `renderCV()` mixed three responsibilities: reading controls, updating the active CV settings, and rendering. Because `renderOutputs()` called it, display-only interface/public switches rewrote the whole private profile after a full sanitize pass. `saveProfile()` also copied the interface locale into legacy `profile.locale`, refreshed `updatedAt`, rewrote the step key, and rendered both outputs for every professional input edit.

The model already contained separate `cvVariants.short` and `cvVariants.detailed` settings and a backward-compatible `cvVariant` migration. The public link was and remains an allowlisted snapshot decoded by `decodeSharedProfile`; no private fields are required for shared rendering.

## State and persistence after Task 05

| Context | Runtime source order | Persistence | Permitted side effects |
| --- | --- | --- | --- |
| Interface | valid `roadline_lang`, then `navigator.languages`/`navigator.language`, then EN | `roadline_lang` on explicit editor selection | Re-translate and re-render only. It never writes the private profile. |
| Short addressed CV | `profile.cvVariants.short.locale`; old profiles fall back to `profile.locale` | only `cvVariants.short` inside `roadline_cv_profile_v2` | An explicit short-CV setting edit preserves detailed settings, professional facts, original text and `updatedAt`. |
| Detailed addressed CV | `profile.cvVariants.detailed.locale`; legacy `cvVariant` becomes the detailed settings | only `cvVariants.detailed` inside `roadline_cv_profile_v2` | An explicit detailed-CV setting edit preserves short settings, professional facts, original text and `updatedAt`. |
| Public editor preview | valid `roadline_public_preview_lang`, otherwise current interface locale | `roadline_public_preview_lang` on explicit editor selection | Re-render the allowlisted public projection only. It never writes the private profile. |
| Shared reader | valid URL `lang`, then `navigator.languages`/`navigator.language`, then EN | URL `lang` only | Decode and render the URL payload. No storage API is read, written, migrated or deleted while a `profile` parameter is present. |

The `ua` alias and regional tags normalize to enabled base locales; malformed tags, stored `de`, and other disabled locales are ignored without deleting or replacing them. Storage exceptions fall back to in-memory state, and failed writes do not block synchronous rendering.

## Transition rules

1. The URL is classified as shared before any storage access. A present `profile` parameter, including a malformed payload, selects the isolated reader bootstrap.
2. Shared bootstrap decodes only the allowlisted payload. Invalid links fail closed in the read-only shared shell and still do not fall through to private editor loading.
3. Editor bootstrap may load/migrate the existing profile exactly as before. Migration is non-destructive: the legacy key is retained and professional facts are not inferred or replaced.
4. Professional input edits are the only ordinary edits that refresh `updatedAt`; they sanitize and persist the edited profile. Step navigation persists only the step key.
5. Active-CV selection updates only `cvVariants.active`. Language, recipient and section changes patch only the selected variant and persist without changing `updatedAt`.
6. Output functions are pure with respect to storage. Public, addressed-CV, copy and print rendering read the current in-memory snapshot and never persist it.
7. `lang` and `dir` are applied independently to the page UI, public output and addressed-CV document. All currently enabled locales are left-to-right; the direction calculation remains explicit for future catalog support.

The public allowlist, share versions, professional codes, CV sections, copy/print projection and static-hosting architecture are unchanged.
