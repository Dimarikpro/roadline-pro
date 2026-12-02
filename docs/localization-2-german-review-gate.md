# Localization 2.0 / 09 — German addressed-CV review gate

Status: **Phase A draft; disabled; not approved for production**

Draft revision: 2026-12-02

Scope: addressed CV only (`common`, `cv`, and all 121 `terms` messages)

The German catalog is an unreviewed, machine-assisted draft. It is not a certified translation, legal opinion, or statement that any qualification, document, training, authorisation, or right to work is equivalent or valid in a particular jurisdiction. `de.enabled.ui`, `de.enabled.cv`, and `de.enabled.public` remain `false`. The generated browser bundle therefore still exposes only RU, PL, EN, and UK.

## Review matrix

The owner must name the reviewers and record an approval artifact and revision before Phase B. A role label alone is not approval.

| Area | Draft terms / keys requiring review | Required reviewer | Decision to record | Status |
| --- | --- | --- | --- | --- |
| Native German and employer tone | `privateCv`, `shortCv`, `detailedCv`, `recipient`, `professionValue`; “Adressierter Lebenslauf”, “Berufskraftfahrer/in C+E”, all validation and employer-facing sentences | Native German editor/translator with professional CV experience | Approved wording, spelling, register, inclusive-language convention, and DE/AT/CH variants if applicable | Unreviewed |
| C+E driving licence | `ceStatus`, `experience.*`, `validation.qualification_ce`; “Führerschein Klasse CE”, “Fahrpraxis mit Fahrzeugen der Klasse CE” | German-speaking transport HR reviewer | Confirm terminology understood by employers without implying recognition or validity | Unreviewed |
| Professional driver qualification | `cpc.*`, `cpcStatus`, `validation.qualification_cpc`; “Berufskraftfahrerqualifikation”, “EU-Schlüsselzahl 95”, UK National/International Driver CPC | Transport HR reviewer and legal reviewer for every intended jurisdiction | Decide whether terms may be grouped, must remain distinct, or need jurisdiction labels/disclaimers | Unreviewed |
| Tachograph | `tachoStatus`, `validation.qualification_tachograph`; “Fahrerkarte für den digitalen Tachographen” | Transport HR/compliance reviewer | Confirm current industry term and that status wording does not assert entitlement | Unreviewed |
| ADR | `adr.*`, `adrStatus`; “ADR-Basiskurs”, “ADR-Aufbaukurs Tank”, “Klasse 1”, “Klasse 7” | ADR-qualified transport reviewer and applicable legal/compliance reviewer | Confirm course/certificate terminology, scope, and jurisdictional applicability | Unreviewed |
| Curtain-side and refrigerated equipment | `equipment.tautliner`, `equipment.reefer`; “Curtainsider / Schiebeplanenauflieger”, “Kühlauflieger” | C+E fleet or transport HR reviewer | Choose common employer-facing names and acceptable synonyms | Unreviewed |
| Containers and swap bodies | `equipment.sea_container`, `equipment.bdf`; “Seecontainer”, “BDF / Wechselbrücke” | C+E fleet or transport HR reviewer | Confirm distinction between container, swap body, and vehicle configuration | Unreviewed |
| Hook-lift, tanker, silo, carrier, low-bed, walking floor | `equipment.hook_lift`, `tanker`, `silo`, `car_carrier`, `low_bed`, `walking_floor`; “Abrollkipper / Hakenlift”, “Tankauflieger”, “Siloauflieger”, “Autotransporter”, “Tieflader”, “Schubbodenauflieger” | C+E fleet or transport HR reviewer | Confirm equipment names and whether broader/narrower terms are required | Unreviewed |
| Cargo | `cargo.*`; “Allgemeine Fracht”, “temperaturgeführte Fracht”, “flüssige Lebensmittel”, “Gefahrgut”, “trockenes Schüttgut” | Transport HR/operations reviewer | Confirm cargo categories match employer usage and do not imply ADR from cargo alone | Unreviewed |
| Loading operations | `operation.manual_loading_unloading`, `operation.manual_pallet_jack`; “manuelles Be- und Entladen”, “Handhubwagen” | Warehouse/transport operations reviewer | Confirm practical-task wording and independence levels | Unreviewed |
| Truck-mounted forklift | `operation.truck_mounted_forklift`, `moffettDisclaimer`; “Mitnahmestapler (z. B. MOFFETT)” | Fleet/warehouse equipment reviewer plus applicable legal reviewer | Confirm generic term, brand reference, required training/commission wording, and disclaimer | Unreviewed |
| Training / authorisation states | `authorization.*`, `operationAuthorization`, `professionalOperationsCopy`; “Schulung / Berechtigung”, “vorhanden”, “in Bearbeitung” | Applicable jurisdictional legal/compliance reviewer | Define what may be self-declared and remove any wording that could imply verified authority | Unreviewed |
| Work geography and right to work | `baseCountry`, `base`, `geographyHelp`, `stepIntros.3`; “Einsatzort”, “keine Aussage zu … Arbeitsberechtigung” | Employment/legal reviewer for every intended market | Confirm that preferences cannot be read as citizenship, residence, visa, or work-authorisation claims | Unreviewed |
| Routes and schedules | `route.*`, `rotation.*`, `homeTime.*`, `overnight.*`; “Nahverkehr”, “nationaler/internationaler Fernverkehr”, “Turnus”, “Heimkehr” | Transport HR reviewer | Confirm operational meaning of route and rotation labels | Unreviewed |
| Language levels | `languageLevel.*`; “für den Arbeitsalltag ausreichend”, “sicher”, “Muttersprache” | Native editor and transport HR reviewer | Confirm levels are understandable and do not resemble an unsupported certification scale | Unreviewed |
| Privacy-facing wording | `localFirst*`, `outputsCopy`, `privateOnly`, `displayNameHelp`, `noUpload` | Product/privacy reviewer | Confirm the German wording exactly matches implemented storage, public DTO, and contact exclusion | Unreviewed |

## Official reference points — not approvals

- [§ 7 BKrFQG](https://www.gesetze-im-internet.de/bkrfqg_2020/__7.html) distinguishes the German `Fahrerqualifizierungsnachweis` from an EU/EEA/Swiss licence entry with harmonised code 95 and lists limited equivalent evidence. This is why the draft deliberately keeps `Berufskraftfahrerqualifikation`, `Schlüsselzahl 95`, and CPC wording review-gated instead of declaring them interchangeable.
- [BKrFQV](https://www.gesetze-im-internet.de/bkrfqv_2020/BJNR290510020.html) describes the German Fahrerqualifizierungsnachweis and its fields. A qualified reviewer must decide whether and where the employer-facing catalog should mention `Fahrerqualifizierungsnachweis (FQN)`.
- [IHK Köln's ADR training overview](https://www.ihk.de/koeln/hauptnavigation/weiterbildung/fortbildungspruefungen/gefahrgutfahrer-5029548) uses `Basiskurs`, `Aufbaukurs Tank`, `Aufbaukurs Klasse 1`, and `Aufbaukurs Klasse 7`. These sources support terminology only; the profile must not infer scope or validity from a selected label.
- [DGUV Grundsatz 308-001](https://publikationen.dguv.de/widgets/pdf/download/article/48) concerns qualification and commissioning of industrial-truck drivers. It does not by itself settle every rule for a truck-mounted forklift, employer, machine, or jurisdiction, so `Mitnahmestapler (z. B. MOFFETT)` and its authorisation disclaimer remain explicitly unreviewed.

## Phase A evidence and invariants

- `i18n/catalogs/de/common.json` has exact key parity with the `common` contract.
- `i18n/catalogs/de/cv.json` has exact key parity with the `cv` contract.
- `i18n/catalogs/de/terms.json` has exact parity with all 121 semantic IDs in `i18n/terms/concepts.json`.
- The registry registers only those three catalogs for `de`; there is no German `landing`, `public`, `companies`, or `legal` catalog.
- All German surfaces remain disabled, and the deterministic generated bundle excludes `de`.
- Projection tests cover short and detailed addressed CVs, recipient text, selected sections, contact excluded/included, mixed Cyrillic, decomposed Unicode, work-country preservation, and working-language preservation.
- Existing regression suites cover the four active languages, public EN/PL behavior, old drafts and share links, public privacy allowlists, failed catalog fetch with atomic EN fallback, DOM/copy semantic parity, and print preparation.

## Verification recorded for Phase A

Run on 2026-12-02 from `7b335f62f681cd837e64ef67cfb47e9925c30515`:

- Full Node suite: 98 tests passed, 0 failed.
- JavaScript syntax: every repository `.js` and `.cjs` file passed `node --check`.
- i18n validator: 5 registered locales, 4 enabled locales, 24 present catalogs, 121 concepts in 23 groups, and 0 missing catalogs.
- Deterministic build: two consecutive builds produced SHA-256 `42063218C28AB87508A3723F8E1447CF16834D227554A00926338C2C6F9A8927`; the generated bundle did not change and contains no `de` package.
- Headless Google Chrome check against the local HTTP server: all UI, public, shared-public, and addressed-CV selectors exposed only RU/UK/EN/PL; a stored `de-DE` preference fell back to EN without being overwritten; PL UI, PL short CV, UK detailed CV, and EN public preview remained independent; synthetic name, contact, and employer values were absent from the public output; there were no page errors.
- Print/PDF check: print media hid the header and public panel, kept the CV panel visible, and produced no horizontal document overflow (`1118px` content width and `1118px` scroll width). Chromium generated a valid 170,579-byte A4 PDF in memory.
- `git diff --check`: passed.

Interactive control of the already-open native Chrome window was unavailable because the automation safety layer could not determine that window's current URL with sufficient confidence. No input was sent to that window. The isolated headless Chrome and PDF checks above completed successfully; visual human review of the unapproved German copy itself remains part of the release gate, not Phase A evidence.

## Conditions for a separate Phase B PR

Phase B must not begin until all of the following are recorded by the owner:

1. Intended German-language employment market(s) and legal jurisdiction(s).
2. Named native German editor/translator, named C+E transport HR/domain reviewer, and named legal/compliance reviewer with the applicable jurisdiction and review scope.
3. Approved catalog revision or an explicit replacement/removal decision for every unresolved group above.
4. Written confirmation that no wording asserts licence equivalence, qualification recognition, equipment authorisation, ADR scope, immigration status, or right to work beyond verified context.
5. Product/privacy approval of the German privacy-facing wording against the implemented public DTO and local-storage behavior.

The Phase B implementation must be a separate PR. It may enable only `de.enabled.cv`; `ui` and `public` must remain `false`. Because the current CV application intentionally uses one four-locale allowlist and the preloaded bridge currently treats a locale as complete only when both CV and public catalogs exist, Phase B must narrowly separate surface-specific locale readiness and persistence without changing the professional data schema, concept/enum codes, public DTO, URLs, migrations, or public locale availability. Only the addressed-CV selector may gain `Deutsch`; UI and public selectors must not.

Phase B verification must include:

- UI PL + short DE, detailed UK, and public EN/PL in the same profile;
- German selection surviving reload without changing the UI language, public language, base country, route countries, or `workingLanguages`;
- contact on/off, every section combination, recipient, copy/DOM/A4/PDF, mixed Cyrillic, NFC and decomposed input;
- old drafts and links, privacy allowlists, failed German catalog/package load with atomic EN fallback, preserved German preference, and rollback to disabled CV;
- the full Node suite, JavaScript syntax checks, i18n validator, two deterministic bundle builds, browser checks, PDF/A4 inspection, and `git diff --check`.

Rollback means disabling only `de.enabled.cv`, rebuilding the deterministic bundle, and retaining the stored German CV preference without exposing or partially rendering German until the package is enabled again. German UI, public profile output, landing pages, and site publication remain outside this issue.
