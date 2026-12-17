# e2e reference datafile

Seed data for the deterministic Playwright suites (defined under
`frontend/e2e/`; run with `pnpm e2e:local <suite>` in `frontend/`).
Restore it into a fresh database with:

```bash
cd server
MSUPPLY_NO_TEST_DB_TEMPLATE=1 cargo run --bin remote_server_cli -- initialise-from-export -n e2e -r
```

`-r` refreshes all dates relative to now and leaves sync disabled. Login:
`Admin` / `pass` (case-insensitive), store `GRY` (Gryffindor District Store,
exported as site 900). Three purpose-built auth-profile users (all `pass`,
for the login/startup suites): `single` (FEAT only — auto-entry), `nostore`
(authenticates but has no store on this site — the no-site-access error),
`limited` (GRY, query-only permissions — permission-denied flows).

## What's in it (and what isn't)

Central-owned **nouns** the remote API cannot create: items, units, reason
options, master lists (+ GRY's joins, so ~23 items are visible), currencies,
users, stores, periods, programs. Plus injected login wiring
(`user_store_join` / `user_permission` — a v7 pull doesn't deliver those) for
Admin on GRY + FEAT and the three auth-profile users above.

Next to **no stock and few documents** on the stores the suites use —
store-local state is created through the GraphQL API by
`frontend/e2e/specs/data.setup.ts` at suite start ("seed nouns, create verbs").
Don't add stock here for a suite; extend the arrange step. What the file does
hold:

- **Stock at two stores.** SLY holds one bandage batch, `e2e-sly-bandage-stock` (500 units), which `internal-orders-regression` orders from. A verified inventory addition (`e2e_sly_inv_bandage_stock`) brings the 500 in, so the batch's ledger matches its stock: every test fails if it leaves a ledger that doesn't, and data.setup fails if this file starts with one. Stock added here needs a document like it. Bandage (`201116`) is that suite's general item: data.setup gives it ample stock and consumption at GRY, so its suggestion is 0. `DEMO` holds the demo stock, and no suite opens DEMO — see [A store to demo from](#a-store-to-demo-from).
- **Documents from the capture.** GRY has 4 shipped inbound shipments and 3
  requisitions; GEN, GRYDSP, RAV and HUF have more.
- **The fixtures below that the API cannot make**, such as the stocktake at
  ESTB and the two purchase orders at EPOA.

### A store to demo from

A PR preview (the `deploy` label) restores this file and nothing else:
`data.setup.ts` runs only in an e2e run, never on a preview. (A plain
`pnpm e2e:local` run does run it, once per server before any suite: every
suite's Playwright project depends on `data-setup`. A plugin-profile run uses
the plugin's own setup instead.) So on a preview GRY has no stock and no
patients: a store lists only the patients joined to it (#2473), so DEMO's four
show at GRY only under other stores in the patient search. `DEMO` is set up
so the Simple dispensing screen (#2188) can be shown straight away. Log in as
**`demo` / `pass`**: DEMO is that user's only store, so the app opens in it,
and Dispensary › Dispensing opens the Simple screen with the cards and
Unnamed patient chosen.

| What | Why |
| --- | --- |
| `DEMO` "Demo Health Centre" (site 900), a dispensary, vaccine and program modules off, joined to the `Health Centre` and `District Store` master lists | a store of its own, so no suite's stock, records or patients change. No suite user can open it, Admin included. It does show where every store is listed (Manage › Stores), and the two lists are also programs (program id = master list id), so DEMO belongs to the `Health Centre` and `District Store` programs; no suite counts either |
| `demo` / `pass`, Admin's GRY permissions (none context-scoped) at DEMO only, DEMO its default store | logs straight into DEMO. Admin is not given DEMO: its store list, and the Simple suite's "another store the user can open", stay as they were. Those permissions include `ServerAdmin` and `EditCentralData`, so whoever has the demo login on a shared preview can change server-wide settings (the global dispensing screen, for one), as `Admin` can |
| Common medicines on DEMO (`common_medicine` rows `common_medicine_e2e_demo_store_1`–`_7`, in card order; a save through `replaceCommonMedicines` keeps each medicine's row): `Paracetamol 500mg tabs` (10, 20, 30), `Amoxicillin 250mg tabs` (15, 21, 30), `Amoxicillin Dry Powder for Suspension 125mg/5ml Bot/100ml` (1, 2 bottles), `Oral Rehydration Solution Reso Mal 42g sachet for 1 litre/ CAR-100` (2, 4, 6), `Ibuprofen 200mg tablets` (10, 20), `Salbutamol scored 2mg tabs` (10, 30), `Captopril scored 25mg tabs` (no amounts, so its card asks) | the cards. ReSoMal is the malnutrition formula, not standard ORS; the file has no standard ORS item. They can only be set through the API until their editor is built |
| `dispensing_screen` on DEMO: `"SIMPLE"` (row id `dispensing_screen_e2e_demo_store`) | Dispensing opens the Simple screen at DEMO. The global value stays Standard, so no suite store changes; the global preferences page lists DEMO as the one store that overrides it, which `global-preferences-regression` expects |
| `use_unnamed_patient` and `start_with_unnamed_patient` on DEMO: `true` (row ids `use_unnamed_patient_e2e_demo_store`, `start_with_unnamed_patient_e2e_demo_store`) | each visit starts with Unnamed patient chosen, as a health centre that dispenses to walk-ins will have it. DEMO's unnamed patient is created the first time a visit is dispensed to it. The global values stay off; the global preferences page lists DEMO as the one store that overrides each, which `global-preferences-regression` expects |
| One verified inventory addition (`Demo opening stock`, #1) at DEMO: a batch of each card's medicine, two for Paracetamol and Amoxicillin tabs (first expiry first), and `Vitamin A Retinol Palmitate 100,000 I.U. caps`, which has no card, for the screen's search. Expiries 13 to 30 months after the refreshed dates. Vitamin A's volume is the item's 0.25 per 500, so 0.05 a pack of 100 | stock with a ledger that agrees with it. Every timestamp is no later than the newest one already here (2026-10-01), so the restore's date refresh shifts everything by what it did before. That shift is measured from the newest timestamp, so a later fixture dated after 2026-10-01 brings every expiry closer to the restore date; the expiries start a year out to leave room for that |
| Four patients, `DEMO-PAT-01`–`04` (Khamla Phommachanh, Bounmy Sisouphanh, Noy Vongsavath — a child, Somphone Keomany), joined to DEMO | someone to dispense to. A store lists only its own patients, so no suite store lists them, though a suite store's patient search can offer them under other stores; no suite filter or search term (`E2E…`, `First…`, `Last…`, `E2E-PAT-…`) matches them |

**DEMO's search lists the suites' test items too.** The `District Store`
master list carries them (`Zz E2E Alloc…`, `Zz E2E Items…`, `E2E Vaccine A`),
and DEMO is joined to it for its everyday medicines. They have no stock at
DEMO.

**Prices come from the batches**, not the default price list. The default price
list is global: a price on any of these items would change what every suite
that sells or dispenses it at GRY charges. The Simple screen prices an item on
no default price list from its batches' sell prices, so each card still shows
one.

### Fixtures a suite cannot arrange for itself

Some behaviours are only observable against a _gate_ — a permission the user
lacks, or a preference in its other state. Neither can be arranged through the
remote API mid-run: `MutatePreferences` is not granted here, and the suites run
`fullyParallel`, so flipping a global preference would change the UI under
every other suite. They therefore live here.

| Fixture | What it is for |
| --- | --- |
| `StockViewer` / `pass` on GRY | the reduced-permission user — see below |
| 3 active VVM statuses (`Stage1`–`Stage3`) | so the VVM status picker has something to offer |
| `allow_tracking_of_stock_by_donor`, on | the donor field's on-state (global) |
| `backdating`, shipments + adjustments on, `maxDays` 30 | backdated shipments and adjustments, and the window's bound (global) |
| `E2E Facility Customer`, joined to GRY | a NON-STORE customer — the outbound received-count / difference columns only appear for one |
| `E2E On-Hold Customer`, joined to GRY | an on-hold customer, listed but not selectable in the customer picker |
| `manage_vvm_status_for_stock` on GRY | the outbound line table's VVM-status column |
| `manage_vaccines_in_doses` on GRY | the outbound line table's doses-per-unit column |
| `vaccine_module` on GRY | the Cold chain destinations (Monitoring, Sensors, Equipment) and the app-wide cold-chain notification band; the cold-chain monitoring suite seeds sensors, readings and breaches into GRY through the `/coldchain/v1` REST API, which writes to the login user's DEFAULT store, so the store Admin defaults to has to be the vaccine store |
| `E2E needs written observations` asset log reason | the reference migration seeds nine asset log reasons and **none** of them demands observations, so the equipment status dialog's observations-required rejection has no subject without it |
| `AssetQuery` for `limited` on GRY | the equipment register's three change-permission gates (create, import, delete, update-status) are only observable to a user who can **read** it but not change it; `limited` holds no asset permission at all, so the destination is hidden from it |
| `assetclerk` / `pass` on GRY — `StoreAccess`, `AssetQuery`, `AssetMutate`, `AssetCatalogueItemMutate`, and **not** `EditCentralData` | the asset catalogue's writes need a change permission AND central data; the client mirrors both, so the server's own refusal of a write the client would allow (`OMS-REG-CAT-09.14`, `OMS-REG-CAT-03.32`) is reachable only as a user holding one without the other. `limited` cannot serve: granting it a change permission breaks the equipment suite's read-only gates (below) |
| 21 immunisation programs (`e2e_prog_imm_*`) + their `context` rows | **nothing creates a program** — not either front end, not the API (programs are master lists flagged for immunisation, synced from legacy mSupply) — so Programs › Immunizations has rows only if the dump carries them. Three named for the case-insensitive sort (`e2e alpha lower` sorts FIRST only when the order ignores case), eighteen fillers so the list pages at every page size both front ends offer, `master_list_id` null so no requisition or R&R picker (`existsForStoreId`) ever sees them |
| `E2E Retired Programme`, an immunisation program with `deleted_datetime` set | the list's exclusion of an inactive program (`OMS-REG-IMM-01.1`) needs one to be absent |
| `E2EImmunisationEnrolment` / `E2EImmunisationEncounter` document registries on `E2E EPI Routine`'s context, with the permissive `e2e_schema_imm_open` form schema | the in-use guards need a **vaccination** recorded against a dose, and a vaccination needs an encounter on a patient enrolled in the course's program — the suite creates all three through the API at run time, which needs these registries (the reference data has none for an immunisation program) |
| `E2E Vaccine A` (visible to GRY) and `E2E Vaccine Hidden` (on a master list GRY is not joined to) | the vaccine-item pick is scoped to the logged-in store's visible vaccines (`.32`): a second visible vaccine beside `DPT Vaccine` for the remove-one round trip, and one the store must NOT be offered |
| `E2E Vaccine A` also on the `Health Centre` program list (GRY sees it on District Store and Health Centre) | a duplicated stocktake batch of a vaccine can change both its VVM status and its program on the copy (`OMS-REG-INV-03.104`); every other vaccine GRY sees is on one program only |
| `DocumentMutate` + `DocumentQuery` for Admin on GRY **in the `E2E EPI Routine` context** | the document permissions are context-scoped (`HasDynamicPermission`): Admin's existing rows carry no context, so without these the enrolment, encounter and vaccination writes the in-use fixture needs answer `NotAllowedToMutateDocument` |
| `EINB` "E2E Inbound Prefs Store" (site 900, Admin and `goodsclerk`) — a FEAT clone | the inbound preference gates no other store carries, kept off the stores other suites use: **external-inbound line authorisation** (PO-linked lines start pending, Received is refused while any is, the line set freezes at Received), **invoice status options** `[NEW, DELIVERED, VERIFIED]` (status surfaces offer only those, though a record resting on an excluded status keeps that stage on its track), **pack-to-one**, and the **batch-and-expiry prompt** (a line-editor save with a blank batch or expiry asks first, `OMS-REG-REPL-09.30`–`.33`). GRY does **not** join EINB's name, so a shipment EINB sends GRY has a supplier GRY cannot see — the "inactive supplier" a duplicate refuses (`OMS-REG-REPL-01.25`) |
| GRY default sell price 8.50 for `039710` (`item_store_join`), and its volume per pack 0.25 (`item`) | the inbound line editor prefills cost and sell from the item's default (`OMS-REG-REPL-09.10/.11/.40/.41`) and volume per pack from the item's (`.43`); no other GRY item has a default sell price, and no other suite uses `039710` |
| Store margins for `ZZ_ITM_STATS` (`item_store_join`): 25 at GRY, 10 at FEAT; the item's own margin stays 0 | the item detail's Store tab shows the store's margin, not the item's (`OMS-REG-CAT-04.48`); no transfer moves `ZZ_ITM_STATS`, so no price uses them |
| FEAT joined to `Zz Storeless Supplier` | an EXTERNAL supplier (no linked store) at the foreign-currency store, for the change-currency on-state (`OMS-REG-REPL-02.23`); sorts last, so "first supplier" picks are unchanged |
| FEAT joined to EINB's name (customer only) | a store-to-store transfer INTO EINB: FEAT ships to EINB so the transfer processor raises an inbound there, resting at Picked — a status EINB's invoice status options hide (`OMS-REG-REPL-03.28`). Customer-only, and its lowercase id sorts after FEAT's other names, so FEAT's supplier pickers and id-ordered "first customer" picks are unchanged. GRY still does not join EINB's name (`OMS-REG-REPL-01.25`) |
| `Zz E2E FX Customer` (`ZZ-FX-CUST`), a non-store `FACILITY` customer joined to FEAT (customer only) | an outbound customer at the foreign-currency store that is not itself a store, which the change-currency action needs (`OMS-REG-DIST-02.41`/`.42`); every other FEAT customer is a store. It sorts last by name among FEAT's customers, and after the store customers' upper-case ids by id, so "first customer" picks are unchanged; the arranges that prefer a customer with no store of their own (the items suite's FEAT consumption in `data.setup.ts`, stock-allocation's `newShipment('FEAT')`) now take it instead of the first customer by id (Gryffindor Dispensary, a store), so they raise no transfer |
| `Zz E2E Outbound with arguments` — an `OUTBOUND_SHIPMENT` report (`e2e-outbound-with-arguments`) whose `argument_schema_id` is the one-field `e2e_schema_outbound_args` form schema (an optional Note) | none of the reference outbound forms declares arguments, so the record-screen report selector's prompt-first path (`OMS-REG-DIST-04.18`) had no subject; named to sort last so "first form" picks are unchanged |
| `ESTI` "E2E Stocktake Initial Store" (site 900, Admin only) — a FEAT clone with **no stocktakes** | the initial (opening-balance) stocktake: its create is offered only on a store with no stocktake at all and is refused once one exists (`OMS-REG-INV-03.43`–`.45`, `.57`). The stocktake suite creates the initial stocktake and deletes it afterwards, so a kept stack returns to empty. Nothing else may create a stocktake here |
| `ESTB` "E2E Stocktake Blind Store" (site 900, Admin only) — a FEAT clone with **blind stocktake**, manage vaccines in doses and manage VVM status | the stocktake preference gates (`OMS-REG-INV-03.7`, `.25`, `.64`, `.69`–`.71`), kept off GRY, where blind stocktake would hide every suite's snapshot and reason columns. Its stock is arranged by the stocktake suite (idempotent) |
| `E2E Vaccine Zero Doses` (`E2E_VAC_Z`, `vaccine_doses` 0) on the `E2E Stocktake Vaccines` master list, joined to ESTB only | a vaccine with no doses-per-unit configured — its doses counted reads one per unit, never a permanent 0 (`OMS-REG-INV-03.69`); the list is also the "visible to another store only" master list GRY's picker must not offer (`.2`) |
| `e2e_stocktake_no_activity` — a NEW stocktake at ESTB, seeded straight into the datafile | a stocktake with no activity log: the insert service writes a "Created" entry on every API or UI create, so only an integrated record has none (`OMS-REG-INV-03.61`) |
| `Zz E2E Alloc Mixed` / `Packs` / `Vaccine` (3 doses/unit) / `Held` / `Campaign` (`ZZ_ALLOC_*`), on the master list GRY/FEAT/EINB join | the stock-allocation suite's own items (`OMS-REG-SMV-11`): the policy is arithmetic over batch shapes, so its grids must hold ONLY its own batches. Named `Zz…` to sort last by name (positional name-sorted picks elsewhere are unchanged); the stock-movements sole-candidate pick (last unstocked item by code) excludes the `ZZ_ALLOC_` prefix |
| `E2E Unusable` VVM status (unusable, priority 4) | the reference catalogue's three stages are all usable, so the unusable-VVM bar (`OMS-REG-SMV-11.6`, `.31`) had no subject; the status catalogue syncs from central — the API cannot add one |
| `sort_by_vvm_status_then_expiry` on FEAT | the VVM-then-expiry ordering's on-state (`OMS-REG-SMV-11.2`) on a store no issue suite orders VVM stock in; GRY keeps it off for the pure-FEFO half |
| `Zz E2E closed-vial wastage` — an active `ClosedVialWastage` reason option | a reduction also accepts a vaccine-wastage reason (`OMS-REG-SMV-02.23`); the reference reasons are only positive/negative adjustments, and reasons are central — the API cannot add one. Named `Zz…` so it sorts after the existing reasons: negative-reason pickers app-wide now list it, and "first negative reason" picks are unchanged |
| `sort_by_vvm_status_then_expiry` on ESTI (and no manage-VVM there) | the VVM status field renders with EITHER VVM preference on (`OMS-REG-INV-06.11`); every other store with VVM data has manage-VVM on, so the sort-only half had no store. ESTI issues no stock, so its allocation order is unaffected |
| The items suite's `ZZ_ITM_*` items, on the District Store master list (joined to GRY, FEAT, EINB, ESTI, ESTB): `STATS`, `MOS`, `ZERO`, `GONE`, `OOS`, `RISK`, `VAC` (a vaccine, 2 doses/unit), `LEDGER`, `VAR_P`/`VAR_Q`, `ANC_1`–`ANC_7`; `STRANDED` on no list; `INACTIVE` deactivated, alone on `Zz E2E Items Inactive List` — a bare program list (no requisition settings, not immunisation) joined to GRY only | the item list's population, lens, months-of-stock and at-risk rules (`OMS-REG-CAT-04.25`–`.29`) are arithmetic over a store's items, so the suite owns a set whose stock and consumption no other suite moves (arranged in data.setup.ts). A deactivated item can't be stocked, so it reaches GRY's visible half only through a joined list; a program list keeps it out of the internal-order / requisition pickers (non-program only) and of every customer's outbound lists. It is also the not-found deep link (`.32`). The `VAR`/`ANC` items take the central variant, bundle and ancillary writes (`OMS-REG-CAT-05/06/08`). Named `Zz…` / `ZZ_` to sort last; the stock-movements sole-candidate pick excludes `ZZ_ITM_`. The prescription-requests suite also tries a request line on `INACTIVE`, which is refused (`OMS-REG-DIS-08.62`) |
| Five item-scope custom fields (`e2e_item_form` text, `e2e_item_strength` real, `e2e_item_controlled` boolean, `e2e_item_class` option — `E2E Medicines` › `E2E Antibiotics` / `E2E Analgesics` — all visible, and `e2e_item_secret` HIDDEN), with values on `ZZ_ITM_STATS` / `ZZ_ITM_MOS` (STATS also holds a value under an undefined key), and on `ZZ_ITM_ZERO` an `e2e_item_class` id no option matches (`e2e_cfo_never_synced`) | the list's custom-field columns and filters, the never-delivered hidden/undefined keys (`OMS-REG-CAT-04.36`–`.39`), and an option id that resolves to no option reading Unknown (`.52`); item-scope definitions arrive only by a legacy sync, which the e2e stack never runs. Only the items screens read the `item` scope |
| `centralclerk` / `pass` on GRY — `StoreAccess`, `ServerAdmin`, `EditCentralData`, and **not** `NamePropertiesMutate` | a Server Admin missing one of the two permissions the store properties writes need: Settings › Configuration's Initialise and Configure supply levels are disabled with the store properties reason (`OMS-REG-SET-05.25`, `.26`); in the store editor, Save stays enabled (the preferences need only Edit central data) and only Update live location is disabled with its reason (`OMS-REG-SET-05.29`). Rows numbered from 3700, apart from the other #1814 branches' additions |
| `hqadmin` / `pass` on GRY (default) and FEAT — GRY: `StoreAccess`, `ServerAdmin`, `AssetQuery`; FEAT: `StoreAccess`, `EditCentralData`, `NamePropertiesMutate`, `AssetMutate`, `AssetCatalogueItemMutate` | a central admin whose write permissions are all in another store: logged into GRY, the writes the server checks across all the user's stores are enabled (Configuration, activities, demographics, deleting a vaccine course or catalogue item, log reasons), and the ones it checks in the logged-in store are disabled with their reason (New vaccine course, Import, Save as default) — `OMS-REG-SET-05.25`, `OMS-REG-IMM-01.82`. Rows numbered from 3705, after `centralclerk` |
| `Report` for Admin on SLY (where Admin holds `StoreAccess` and **not** `ServerAdmin`) | the report register needs server administration in the ACTIVE store (`OMS-REG-MNG-06.6`/`.28`): with it, Admin in SLY is a reader with store access and report permission who is refused, and the same user in GRY is shown it. Makes Reports visible to Admin in SLY; nothing else changes there |
| `Aspen Medical Devices` (a manufacturer) joined to GRY, neither customer nor supplier | the variant form's manufacturer lookup offers only names visible to the store (`OMS-REG-CAT-05.8`), and no manufacturer was joined to GRY |
| `Silverfern Innovation` (a manufacturer) joined to GRY, neither customer nor supplier                                                                                                                                                                                                                                                                                                                                | a second manufacturer GRY can pick, so the stocktake line editor test can change a saved manufacturer to another (`OMS-REG-INV-03.32`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `EVAX` "E2E Vaccination Clinic" (site 900) — a **dispensary** with the **program module** and vaccine module on; joined to the `District Store` master list (DPT Vaccine, E2E Vaccine A) and to `Zz E2E Dispensing VVM List` (below); its own _sort by VVM status then expiry_ on and common medicines set (below); Admin holds every permission it holds at GRY | the vaccination card (`OMS-REG-DIS-06`) lives under the program module — the patient's Vaccinations tab and the immunisation encounter — in a dispensary store. GRY keeps the module off (the patients suite asserts its tabs absent there) and FEAT/ESTI/ESTB/EINB are not dispensaries, so the card needs a store of its own. The suite arranges its courses, clinician, batches and patients itself |
| `E2E Vaccination Card` (`e2e_vax_card`), an immunisation program **whose id is its context id**, with `E2EVaxCardEnrolment` / `E2EVaxCardEncounter` registries on the `e2e_schema_imm_open` schema | an encounter finds its enrolment by taking the program id as a context id (vaccination-card contract § where the card opens) — `E2E EPI Routine`'s differ, so its encounters show no card. Programs synced from legacy mSupply share one id; this one does too. It is a 22nd immunisation program in Programs › Immunizations |
| `DocumentMutate` + `DocumentQuery` for Admin on EVAX **in the `e2e_vax_card` context** | the enrolment, encounter and vaccination writes, and the patient tab's enrolment read, are context-scoped (as for `E2E EPI Routine` above) |
| `vaxreader` / `pass` on EVAX only — `StoreAccess`, `PatientQuery`, `DocumentQuery` (also in the `e2e_vax_card` context), **no** `DocumentMutate` | a user who reads the card but cannot save a dose (`OMS-REG-DIS-06.64`); `limited` cannot serve — it holds no document permission and is not at EVAX |
| `Zz E2E Dispensing VVM Vaccine` (`ZZ_DIS_VVM`, unit Vial, 1 dose/unit), alone on `Zz E2E Dispensing VVM List`, joined to EVAX only; no default price | the prescriptions suite's VVM-order test (`OMS-REG-DIS-12.196`–`.198`) seeds batches of different VVM statuses at EVAX and checks the Simple screen counts, prices and dispenses them in the line editor's order, so it needs a vaccine of its own (with a unit) that no other suite stocks. Its own list keeps it out of every other store's item pickers. Named `Zz…` / `ZZ_` to sort last |
| `Zz E2E Dispensing Doses Vaccine` (`ZZ_DIS_DOSES`, unit Vial, 10 doses/unit), alone on `Zz E2E Dispensing Doses List` — a bare program list (no requisition settings, not immunisation) joined to GRY only; no default price | the prescriptions suite's doses test (`OMS-REG-DIS-12.398`–`.409`) seeds its batches at GRY, which counts vaccines in doses, and checks the Simple screen reads and takes the vaccine in doses and saves the doses' worth of vials. It needs a vaccine of its own with more than one dose per unit that no other suite stocks. No seed stocks it; the test takes its stock to zero first in case a cut-off run left some, and the Simple screen's other tests pick no vaccine. A program list, like `Zz E2E Items Inactive List`, keeps it out of the requisition and internal-order pickers (non-program only). Named `Zz…` / `ZZ_` to sort last |
| `Zz E2E Stock Movements Sole Item` (`ZZ_SMV_SOLE`, pack size 1, not a vaccine), alone on `Zz E2E Stock Movements Sole List` — a bare program list (no requisition settings, not immunisation) joined to GRY only; no default price | the stock-movements suite's sole-candidate test (`OMS-REG-SMV-10.34`) needs an item with exactly one batch, `e2e-smv-sole`, which data.setup adds. It needs an item of its own: the batch used to go on whichever item had no stock, and when that was another suite's item the other suite could add a second batch or take this one away (the prescriptions doses test zeroing `ZZ_DIS_DOSES`, #2833). No other suite may stock it. A program list, like `Zz E2E Items Inactive List`, keeps it out of the requisition and internal-order pickers (non-program only). Named `Zz…` / `ZZ_` to sort last |
| `Zz E2E Dispensing No Batch Item` (`ZZ_DIS_NO_BATCH`), `Zz E2E Dispensing Held Only Item` (`ZZ_DIS_HELD_ONLY`) and `Zz E2E Dispensing Hold Line Item` (`ZZ_DIS_HOLD_LINE`), all unit Tablet, not vaccines, together on `Zz E2E Dispensing No Batch List` — a bare program list (no requisition settings, not immunisation) joined to GRY only; no default price | the prescriptions suite's no-batch tests (`OMS-REG-DIS-12.254`, `.432`): with none in stock and no batch that can take a count, the Simple screen says to receive the stock instead of offering Correct the stock. `ZZ_DIS_NO_BATCH` must never have a batch, `ZZ_DIS_HELD_ONLY` only on-hold batches its tests seed, and `ZZ_DIS_HOLD_LINE` only the batch its line test seeds and then puts on hold, so each needs to be an item no other test stocks: an item picked as "never had a batch" could be given one by a test that picks the same item at the same time. The suite's pickers that stock the items they pick skip `ZZ_` items. No seed stocks any of them. The line test puts every batch of `ZZ_DIS_HOLD_LINE` on hold, not only the one it seeds, in case a cut-off run left a batch zeroed but not on hold: an empty batch takes a count (`.253`), so the item would offer Correct the stock from then on. A leftover on the other two is on hold already |
| `Zz E2E Customer Returns Item` (`ZZ_CRT_RETURNS`, default pack size 10, not a vaccine), alone on `Zz E2E Customer Returns List` — a bare program list (no requisition settings, not immunisation) joined to GRY only; no default price | the customer-returns suite's own item. data.setup adds its batch, `e2e-crt-returns`, and ships 50 packs of it to GEN on `e2e_crt_shipped`, the suite's Shipped outbound shipment, which its from-shipment tests read (`OMS-REG-DIST-07.2`, `.3`, `.14`, `.20`–`.23`, `.31`, `OMS-REG-SMV-05.12`, `.15`). Every return the suite makes is on this item. A return made from a shipment starts Verified, and a Received or Verified return can't be deleted, so the stock the suite returns stays for the rest of the run. On a shared item that changes other suites' stock-on-hand: before this item, the suite took "the oldest Shipped shipment", which landed on internal orders' consumption fixtures and pushed `850804` over its order threshold (#3132). No other suite may stock it. A program list, like `Zz E2E Items Inactive List`, keeps it out of the requisition and internal-order pickers (non-program only). Named `Zz…` / `ZZ_` to sort last |
| `Zz E2E Supplier Returns Item` (`ZZ_SRT_STOCK`, default pack size 1, not a vaccine), alone on `Zz E2E Supplier Returns List` — a bare program list (no requisition settings, not immunisation) joined to GRY only; no default price | the supplier-returns suite's own item. Each test receives a batch of it on an inbound shipment of its own and returns from that batch, so the stock it adds and takes away is only ever this item's. It used to be "the first item in the catalogue", which three other suites also stocked. No other suite may stock it. A program list keeps it out of the requisition and internal-order pickers. Named `Zz…` / `ZZ_` to sort last |
| `Zz E2E Internal Orders District` (`ZZ_IO_DISTRICT`, pack size 1) on the District Store program list | internal orders' district consumption item. data.setup stocks exactly what it ships to GEN (`E2E-IO-CONSUMPTION`), so it has consumption and no stock, and its suggested quantity is positive (`OMS-REG-REPL-04.12`, `.13`, `.52`). Even a little stock puts its months of stock over 1 and the suggestion drops to 0, so it is the suite's own: it was "the first stock item on the District Store list", which was `048548`, and the stocktake suite adds batches of `048548` every run. No other suite may stock it |
| `Zz E2E Requisitions Customer MOS` (`ZZ_REQ_CUSTOMER_MOS`, pack size 1) on the District Store list (joined to GRY and SLY) | the requisitions suite's customer months of stock test (`OMS-REG-DIST-05.39`): GRY orders it from SLY, and the line window at SLY must show GRY's own months of stock. data.setup gives it stock and consumption at GRY (batch `e2e-req-customer-mos`), so that figure is above 0. It was "any GRY item with stock and AMC", which other suites stock and issue, so one could empty it mid-test. No other suite may stock it |
| EVAX's own _sort by VVM status then expiry_ **on** (`sort_by_vvm_status_then_expiry_e2e_vax_store`) and common medicines (`common_medicine_e2e_vax_store_1`: `ZZ_DIS_VVM` with one usual amount, 5) | the same test reads both as given. In the datafile rather than set at run time, so a test that times out has nothing of these to put back. EVAX is the store for them because no other suite orders VVM stock there: the vaccination card's batches carry no VVM status, so their order is the same either way. The preference's id is the shape the server writes (`{key}_{store_id}`), so an API save replaces it rather than adding a second, and a common medicines save keeps the medicine's row. EVAX's dispensing screen stays out of the datafile: global-preferences `.38` asserts exactly which stores override it (DEMO alone, see [A store to demo from](#a-store-to-demo-from)), so an EVAX row would break it; the test sets it at run time and puts it back |
| `ENRL` "E2E Enrolment Clinic" (site 900, Admin only) — a dispensary with the **program module** on | program enrolment (`OMS-REG-PAT-04`): the picker, the enrolment dialog and the Programs tab need a dispensary with the program module, and GRY has it off (the patients suite asserts the off half there). Admin holds its store-level permissions here, and document permissions only in the contexts below |
| Four enrolment programs (not immunisation; contexts `e2e_enrol_ids` / `_fixed` / `_open` / `_status`), each with one `ProgramEnrolment` document registry: `E2EEnrolIdsEnrolment` "E2E Enrolment Typed IDs", `E2EEnrolFixedEnrolment` "E2E Enrolment Locked IDs" and `E2EEnrolOpenEnrolment` "E2E Enrolment Default Form" on `e2e_schema_imm_open`, and `E2EEnrolStatusEnrolment` "E2E Enrolment Asks Status" on `e2e_schema_enrol_status` (requires a top-level `status`). Admin holds `DocumentQuery` + `DocumentMutate` in each, at ENRL only | the program-enrolment suite's programs. The suite serves its own generated plugin form for the first two (the app's enrolment ID field, typing allowed / not); the third has no form of its own (the default form); the fourth asks for an answer the default form doesn't (the not-installed notice, `.52`). Named so that their name order differs from their id order, which the picker's name sort (`.1`) needs to be seen |
| `E2EEnrolViewEnrolment` "E2E Enrolment View Only": a `ProgramEnrolment` registry in `E2E Immunisation 03`'s context (`e2e_ctx_imm_03`, whose program id `e2e_prog_imm_03` differs from it), where Admin holds `DocumentQuery` but **not** `DocumentMutate` at ENRL | a program the user may view but not edit (`OMS-REG-PAT-04.21`), and the one immunisation program the Vaccinations tab's picker offers at ENRL (`.53`, matched by context, not by program id). Nothing else is registered in that context |
| `ENC` "E2E Encounter Clinic" (site 900, Admin only) — a dispensary with the **program module** on, cloned from ENRL's store-level permissions | the global encounter list (`OMS-REG-DIS-11`), which lists every encounter the user may read **at the current store**, across stores. A clinic of its own keeps the list to the suite's programs: Admin's document permissions here are only those below |
| Three programs, each its own context (program id = context id, as legacy-synced ones are): `e2e_enc_hiv`, `e2e_enc_fp`, `e2e_enc_hidden`, each with an enrolment and an encounter registry on `e2e_schema_imm_open`. Enrolment names "E2E Enc A HIV Care" / "E2E Enc B Family Planning" / "E2E Enc Hidden Program". Admin holds `DocumentQuery` + `DocumentMutate` in HIV and FP at ENC, and in FP and Hidden at GRY | the Program column and its sort (`.30`: the names sort opposite to the context ids), an encounter recorded at another store still listed (`.8`, FP at GRY), and one in a program not readable here never listed (`.7`, Hidden) |
| `E2EEncHivEncounter`'s `config`: program-event rules modelled on a deployment's HIV care encounter — `statusVLResult` ("Pending VL Results" / "VL Results", on the encounter), a `regimen` decoy, a two-step `statusFollowUp` schedule (due, then overdue 14 days on), `statusLTFU` scheduled 0 / 28 / 90 days from `endOfSupply` onto the enrolment, and `statusCounselling` onto the enrolment. `config` is a **string** of JSON in the row, as the database stores it | the Additional info chips (`OMS-REG-DIS-11.10`–`.18`, `OMS-REG-PAT-03`, `OMS-REG-DIS-02.61`/`.62`): no mutation writes a program event, so events arise only from a registry's rules when an encounter is saved, as in the field |
| `E2EEnrolImmEnrolment` "E2E Enrolment Immunisation", a `ProgramEnrolment` registry in `E2E Immunisation 04`'s context (`e2e_ctx_imm_04`), and `E2EEnrolOpenEncounter` "E2E Enrolment Visit", an `Encounter` registry in E2E Enrolment Default Form's context. Admin holds `DocumentQuery` + `DocumentMutate` in `e2e_ctx_imm_04` at ENRL | an immunisation enrolment Admin can make at ENRL, for the patients suite's Vaccinations tab (`OMS-REG-DIS-02.52`); the picker's Vaccinations list (`OMS-REG-PAT-04.53`) offers it beside View Only. The encounter registry gives the patients suite encounters for its Encounters tab (`OMS-REG-DIS-02.50`, `.51`) |
| `EPO` "E2E Purchase Orders Store" (site 900, Admin only) — a FEAT clone joined to `Zz E2E PO List` alone, with no master-list or stock otherwise | the purchase-orders suite's own store, so its order list, outstanding lines, stock on order and number sequence are the suite's alone (`OMS-FUN-PO-01.5`, `OMS-FUN-PO-02.19`, `OMS-FUN-PO-14.*`). Does **not** require purchase-order authorisation (the built-in default), so its ladder has no Ready for approval |
| `EPOA` "E2E PO Authorisation Store" (site 900, Admin only) — the same, with the `authorise_purchase_order` store override **on** | the ladder with Ready for approval and the authorise-permission gate (`OMS-FUN-PO-04.18`, `OMS-FUN-PO-08.2`, `.3`). A preference row, so it reaches this store alone |
| `e2e_po_barred_guard` (#9001) and `e2e_po_barred_release` (#9002) — New orders at EPOA, each already carrying a line for `ZZ_PO_BARRED` | a barred item on a line blocks every state move (`OMS-FUN-PO-05.4`, `.5`). No API call can reach that state — the barred item is refused on insert — so the dump holds it. `…_release` is one-shot: `.5` removes its barred line |
| `Zz E2E PO Supplier` (home currency) and `Zz E2E PO Supplier Aud` (AUD, rate 0.7783) — FACILITY suppliers joined to EPO and EPOA | the create picker's external suppliers, and a new order taking its supplier's currency and rate (`OMS-FUN-PO-01.2`) |
| `Zz E2E PO List` — `ZZ_PO_A`–`D` (stock; B at default pack size 10), `ZZ_PO_BARRED` ("Never order this item" at EPO and EPOA), `ZZ_PO_INACTIVE`, `ZZ_PO_NONSTOCK`, `ZZ_PO_FREIGHT` (a service item) | the chooser's exclusions and the master-list route's eligibility rule — stock, active, not barred (`OMS-FUN-PO-03.*`, `OMS-FUN-PO-05.*`), and a service line (`OMS-FUN-PO-02.28`, `07.17`, `14.18`) |
| Four `purchase_order` custom fields: mSupply's `purchase_order_category` (option) and `purchase_order_user_field_1` / `_2` (visible, LEGACY), and `e2e_po_secret` (HIDDEN) | the Custom fields heading (`OMS-FUN-PO-04.42`, `.43`). The legacy three are what a central server seeds; a remote restored from this file has no other way to get them |
| `poclerk` / `pass` on EPOA — `StoreAccess`, `PurchaseOrderQuery`, `PurchaseOrderMutate`, `LogQuery`, and **not** `PurchaseOrderAuthorise` | only a user with the authorise permission may move an order to Approved where authorisation is required (`OMS-FUN-PO-08.3`) |
| `goodsclerk` / `pass` on EINB only — every permission Admin holds at EINB **except** `InboundShipmentExternalAuthorise` | a receiver who can edit a purchase-order-linked shipment but not sign off its batches (`OMS-FUN-ISE-001.14`–`.16`): adds a batch beside a passed one, finds the passed batch closed to them, sends it back to pending. Differs from Admin at EINB by that one permission, so nothing but the sign-off gate changes for it |
| `poviewer` / `pass` on EPO — `StoreAccess`, `PurchaseOrderQuery`, `InboundShipmentExternalQuery`, `LogQuery`, and **not** `PurchaseOrderMutate` or any other invoice view permission | the change-permission gates: Cancel purchase order withheld (`OMS-REG-PO-01.32`) and Import lines refused (`OMS-FUN-PO-09.12`); the Inbound shipment tab needs only View external inbound shipments (#2603) |
| `shipclerk` / `pass` on GRY — `StoreAccess`, `InboundShipmentQuery`, `InboundShipmentMutate`, `OutboundShipmentQuery`, `OutboundShipmentMutate`, and nothing else | a user who handles shipments but holds no stocktake, return or prescription permission: opening a shipment and seeing its lines needs only that shipment's own view permission (#2603). Grant it any other view permission and a check that asks for more than the shipment's own goes unnoticed |
| `returnclerk` / `pass` on GRY — `StoreAccess`, `CustomerReturnQuery`, `CustomerReturnMutate`, `SupplierReturnQuery`, `SupplierReturnMutate`, `Report`, and nothing else | a user who handles returns and nothing else: no shipment, stocktake or prescription permission. A return's screens, lines and printed forms need only the return's own permissions (#2603), so a check that asks for more fails for this user |
| Six inbound shipments at GRY whose supplier is GRY itself (`e2e_self_in_*`, numbers 9101–9106), each with one transferred line (`<id>_line`, 5 packs of 10 `098350`): two at Picked, one at Shipped, three at Delivered | deleting an inbound shipment from the store to itself (`OMS-REG-REPL-03.30`–`.33`). The transfer processor no longer creates these and the API can neither set Picked nor link a line, so they can only be seeded. Each shipment is used by only one test |
| `TenderQuery`, `TenderMutate`, `TenderConfirm`, `TenderQuoteQuery`, `TenderQuoteMutate`, `TenderContractQuery` for every user in every store where they hold `StoreAccess` | every user can reach every tender screen and action. A real site's users get these from their legacy mSupply permissions ([`spec/procurement/data.md`](../../../spec/procurement/data.md#permissions)), which the hermetic stack doesn't sync. `LogQuery` is not among them. TO-DO: give some users fewer, so the held UI tests of the tender abilities (`OMS-REG-PRCM-05`, #1843) have a user without one |
| The `tender_category` custom field (option, LEGACY, VISIBLE on the `tender` scope) with two options, `E2E Medicines` and `E2E Consumables` | the tender's Category detail (`OMS-REG-PRCM-PLN-02.10`, locked at confirmation). A central server seeds the field on its first sync, and 4D supplies its options; the hermetic stack does neither, so without it every category change answers `TenderUnknownCustomFieldKey` |
| One shipped outbound shipment at GRY to `GEN` (`E2E-IO-P2-CONSUMPTION`, no. 1, so the outbound numbering it sets stays low), picked 2025-01-10: 3,000 units (30 packs of 100) of the suite's own `Zz E2E Internal Orders P2 Consumption` (`ZZ_IO_P2`), on the District Store program list, with no stock line behind it | a program internal order suggests from the consumption in the 3-month look-back that ends on its period's end date, and the API can only date consumption today, which no program period reaches. This lands in period `p2`'s window alone (not `p3`'s, which starts about 2025-01-23; `p1` already has GRY's order), so only a `p2` order gets a positive suggestion and pre-fills a line departing from it with no reason: the send refusal that flags the Reason cell (`OMS-REG-REPL-04.81`). Every other period's program orders still suggest 0. It has no stock line, so it adds no stock and changes no stock-on-hand figure, and the stock-movements sole-candidate pick (which goes by stock lines) is unaffected. The suggestion only holds while GRY has almost none of the item, so the item is the suite's own: it was `850804`, and the customer-returns suite's returns, made from this shipment, put enough back in stock that every program order suggested 0 (#3132). No other suite may stock `ZZ_IO_P2` |
| A New program requisition at FEAT for `GHOG` (`E2E-REQ-UNREASONED`, Health Centre, Non-emergency, period `p1`): line `…_line_varied` requests 5 of `037020` against a suggestion of 0 with **no reason**; line `…_line_matching` requests 0 of `088882`, matching its suggestion | the requisitions suite's refused header save that flags the Reason cell (`OMS-REG-DIST-06.19`). The API refuses to save a line that differs from its suggestion without a reason, so no test can make one. A refused save changes nothing, so one fixture serves every run. Taking `p1` for GHOG's non-emergency type leaves the later periods the other GHOG tests take with `.at(-1)` |
| `Zz E2E Inactive Outbound` (`ZZ_INACT_OUT`): an inactive stock item, pack size 1, on no master list | an inactive item with stock takes no placeholder: the outbound line editor issues only what's in stock (`OMS-REG-DIST-03.53`). Only the central data import deactivates an item, and the e2e server isn't a standalone central, so it's in the datafile. The outbound suite adds its batches through `insertStockLine`, which accepts an inactive item. On no list, so no item list or master-list count changes, and its `e2e_` id keeps it out of `stockItemsByApi` |
| `poreceiver` / `pass` on GRY (default) — `StoreAccess`, `InboundShipmentQuery`, `InboundShipmentExternalQuery`, `InboundShipmentExternalMutate`, `PurchaseOrderQuery`, and **not** `InboundShipmentMutate`; on EINB the same, plus `StocktakeQuery`. **Not** `InboundShipmentExternalAuthorise` or either verify permission in either store | the inbound list's split create: New shipment live with "from a purchase order" as its default, the manual option disabled with its reason, and Alt+N doing what the button does (`OMS-REG-REPL-01.37`). At EINB, which requires inbound line authorisation, a user who can edit a shipment from a purchase order but not sign off its lines or verify it: Approve and Reject give the authorise reason while Pending stays available (`OMS-REG-REPL-09.62`), and Verified in the status menu gives the verify reason (`OMS-REG-REPL-09.63`). `StocktakeQuery` because the shipment's lines need it to load (#2603) |
| `returnviewer` / `pass` on FEAT only — `StoreAccess`, `CustomerReturnQuery`, `SupplierReturnQuery`, and **not** either return's mutate | the returns lists with manual returns turned off (FEAT's `disable_manual_returns`): New return gives the permission reason and opens no notice (`OMS-REG-DIST-07.62`, `OMS-REG-REPL-06.53`). On FEAT because that's the store with the preference on; turning it on at GRY would break the returns suites running beside it |
| `inboundclerk` / `pass` on FEAT (default) and EINB — `StoreAccess`, `InboundShipmentQuery`, `InboundShipmentMutate`, `InboundShipmentExternalQuery`, `StocktakeQuery`, and **not** `InboundShipmentExternalMutate` | a shipment from a purchase order, which this user can view but not edit: its actions give the external shipments reason, not the plain one, because the user can edit manual shipments (`OMS-REG-REPL-09.60`); at EINB, which requires inbound line authorisation, Approve, Reject and Pending give the same reason (`OMS-REG-REPL-09.61`); the list's Delete on a selection holding one shipment of each kind gives the external reason (`OMS-REG-REPL-01.38`); and, holding no verify permission, a manual shipment at Received has its status button disabled with the verify reason (`OMS-REG-REPL-09.63`). `StocktakeQuery` because the shipment's lines need it to load (#2603) |
| `reqshipper` / `pass` on GRY only — `StoreAccess`, `RequisitionQuery`, `RequisitionCreateOutboundShipment`, `OutboundShipmentQuery`, and **not** `RequisitionMutate` | a customer requisition as a user who can create its shipment but can't edit it: Create shipment works, and Confirm Finalised is greyed in the ▾ menu with the edit reason (`OMS-FUN-DIS-01.38`) — the opposite of `nosend` |

**`ENC`, `ENRL`, `EVAX`, `EPO` and `EPOA` give Admin eleven stores**, so the
store picker renders its search (7+ stores); the login suite takes either branch. The program-enrolment
suite, and the patients suite's program-module tests, switch to `ENRL` per test
and create their own patients there.

**`limited` gained `AssetQuery`.** It is the query-only profile, so a read
permission is in character — and it is the only user here that can reach the
cold-chain equipment register without being able to write to it. Grant it
`AssetMutate` and the equipment suite's permission-gate tests stop being
observable.

**`limited` gained `CustomerReturnQuery` and `SupplierReturnQuery`** for the
same reason: both returns lists disable New return and Delete without the
matching mutate permission, which only a user who can open the list but not
change it can see. Grant it either mutate and those tests stop being
observable.

**`StockViewer`** holds `StoreAccess`, `StockLineQuery`, `StockLineMutate` and
`LogQuery`. What it _lacks_ is the point: no `InventoryAdjustmentMutate`, no
`CreateRepack`, no `ViewAndEditVvmStatus`. Grant it more and the gated
behaviours it exists for stop being observable.

**`backdating` now has `shipmentsEnabled` true as well as
`inventoryAdjustmentsEnabled`.** It started adjustments-only, deliberately, so
that no shipment-dated suite changed behaviour; the outbound suite's
picked-date (backdating) anchor then needed the shipment half, and because the
preference is `PreferenceType::Global` there is exactly one value to have — a
second store cannot carry a different one, so the two needs share one row.

Both preferences are `PreferenceType::Global` and so apply to every store. One
consequence, now for shipments as well as adjustments: with backdating enabled,
"rejected because backdating is disabled" is no longer observable here.

**The two extra customers are non-store `FACILITY` names** joined to GRY, which
is what makes them usable as outbound customers. `E2E Facility Customer` exists
because the received-count and Difference columns are only editable on a
non-store customer's shipment; `E2E On-Hold Customer` carries `on_hold: true`,
so the picker must offer it disabled rather than omit it.

## Format

A v7 `initialise-from-export` file: `sync_buffer_rows` in v7 wire shape
(`data` = translated OMS row JSON), `site_id: 900`, `central_site_id: 6`.
The `central_site_id` field routes integration through the v7 path — see
`InitialisationData` in `server/cli/src/cli.rs`.

**`data` must be a JSON object, never a JSON string of one.** Import
deserializes the field straight into the target row struct, so a quoted string
fails with `invalid type: string "..." expected struct <Row>` — and it fails
QUIETLY: the row is skipped, and a skipped preference simply reads as its
default, so the fixture looks present in this file while having no effect. Eight
hand-added rows were wrong this way and inert for weeks. After editing by hand,
check that nothing was dropped:

```bash
sqlite3 <db>.sqlite \
  "select table_name, record_id, integration_error
     from sync_buffer where integration_result = 'ERROR';"
```

An empty result is the pass condition.

## Regenerating

Only needed when reference data must change (new reason types, more items) or
after a sync-schema change. Small edits can be made directly to `export.json`
— it's deliberately reviewable. Full recapture:

1. Run the demo central (postgres `omsupply_central_2_july`, port 8890) with
   `APP__SERVER__OVERRIDE_IS_CENTRAL_SERVER=true` (v7 `get_token` requires
   central mode).
2. The central needs the capture site + store assignment (one-off, already
   done): a `site` row `id=900, name='e2e', sync_version='V7'` whose
   `hashed_password` is bcrypt of sha256("e2e_password"), and store GRY
   (`80004C94…`) with `site_id = 900`.
3. Bootstrap a scratch remote as that site — the trick is pre-setting the
   sync version so the fresh remote speaks v7 (no legacy server involved):

   ```bash
   APP__DATABASE__DATABASE_NAME=oms_e2e_capture APP__DATABASE__PORT=5433 \
     cargo run --bin remote_server_cli --features=postgres -- initialise-database
   APP__DATABASE__DATABASE_NAME=oms_e2e_capture APP__DATABASE__PORT=5433 \
     cargo run --bin remote_server_cli --features=postgres -- migrate
   psql -p 5433 -U postgres -d oms_e2e_capture \
     -c "INSERT INTO key_value_store (id, value_string) VALUES ('SETTINGS_SYNC_VERSION','V7');"
   APP__DATABASE__DATABASE_NAME=oms_e2e_capture APP__DATABASE__PORT=5433 \
     APP__SERVER__PORT=8011 APP__SERVER__BASE_DIR=app_data/e2e_capture \
     APP__SYNC__URL=http://localhost:8890 APP__SYNC__USERNAME=e2e \
     APP__SYNC__PASSWORD_SHA256=8f3e9e24be9af303a8d496d5f5528d3e8c3daa1877dd96297966a9c29928910d \
     APP__SYNC__INTERVAL_SECONDS=60 \
     cargo run --features=postgres   # wait for initialisationStatus INITIALISED, then stop it
   ```

4. Re-emit this folder from the captured buffer:

   ```bash
   python3 client/playwright/scripts/build-e2e-export.py
   ```

5. Round-trip (`initialise-from-export -n e2e -r`) and run the stocktake
   suite (`cd frontend && pnpm e2e:local stocktake-regression`) before committing the new export.
