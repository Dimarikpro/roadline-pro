# Driver Profile 2.0: stage 1 vocabulary contract

This stage adds vocabulary and synthetic examples only. The live profile remains
schema v2, `truck_driver_ce`; the editor, two independent CV settings, public DTO
and share links keep their current behavior. The registry in
`i18n/terms/concepts.json` is the source of stable codes, and the term catalogs
are the source of labels. Labels and search aliases never become saved codes.

## Independent concepts

| Group | Codes | Meaning |
| --- | --- | --- |
| `licenceCategory` | `B`, `BE`, `C`, `CE` | Categories explicitly reported as held; no category is inferred from another. |
| `licenceEndorsement` | `b_code_96` | An optional code 96 notation on B, never a BE licence. |
| `workInterest` | `b_van`, `be_towing`, `c_rigid`, `ce_combination` | Work the driver wants; it does not assert a licence or qualification. |
| `vehicle` | `van`, `light_vehicle_with_trailer`, `rigid_truck`, `tractor_semitrailer`, `truck_drawbar_trailer` | Vehicle or combination experience. |
| `trailerBody` | `light_goods_trailer`, `box_body`, `flatbed`, `tipper` | Trailer or body experience. |
| `handlingEquipment` | `loader_crane`, `container_sidelifter`, `tail_lift`, `truck_mounted_forklift` | Distinct handling equipment. |

The existing `equipment` group remains the current editor's specialization
list: `tautliner`, `reefer`, `sea_container`, `bdf`, `hook_lift`, `tanker`,
`silo`, `car_carrier`, `low_bed`, `walking_floor`. The `operation` group
remains `manual_loading_unloading`, `manual_pallet_jack`,
`truck_mounted_forklift`. Neither list was expanded because the live editor
uses these groups directly, while its v2 sanitizer accepts only the existing
codes.

The five terms HDS/HIAB (`loader_crane`), Sidelifter
(`container_sidelifter`), Hooklift (`hook_lift`), BDF (`bdf`) and MOFFETT
(`truck_mounted_forklift`) denote different equipment. Search aliases on
concepts are hints only. The `handlingEquipment.truck_mounted_forklift`
entry points through `canonicalFact` to the existing `operation` code. A
later editor must use that operation as the single editable MOFFETT fact,
including practice and authorisation, instead of creating a second equipment
answer. Equipment practice alone does not assert an authorisation.

No category, experience, Code 95/CPC, ADR, tachograph card or work right is
populated by a taxonomy choice. The examples under
`tests/fixtures/driver-profile-2/scenarios.json` keep these facts separate;
they are synthetic design cases, not saved v2 profiles or public data.
The 3.2 t international B case deliberately makes no legal inference from
vehicle mass or route. Applicable country and transport requirements need
separate review before the later UI uses those answers.

`uk` is the Ukrainian language tag; `GB` remains the country code for the
United Kingdom. RU, PL, EN and UK are enabled. The registered German term
catalog contains matching keys for repository validation, while German remains
disabled on every surface.

## Stage 2 boundary

Stage 2 must design the v3 data shape and migration: explicit licence dates
and endorsements; independent work interests; optional professional duration
by category (including zero); vehicle and equipment practice; separate
training and authorisation; and compatibility for existing CE profiles and
both CV settings. It must decide how the new facts project to short and
detailed CVs and public links before changing any live storage or editor code.

EU code 96 is defined as a notation for a category B vehicle and trailer
combination in [Commission Directive (EU) 2015/653](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX%3A32015L0653).
