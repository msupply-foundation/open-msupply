# Build report: procurement (core)

**Built from spec at:** `fb90a81658ecb4469549470ae2ea4b2c2159768f`

Target stack: SolidJS + Vite with the shared component library in `src/ui/` (roles resolved through `spec/ui-standards/components.md`), and the Rust server in `server/` (repository, service and GraphQL layers, migration folder `v3_05_00`). This report also carries the server leg for the core, overview and plan together, in [Server leg](#server-leg), since they share one data model and one set of services.

## Anchor coverage

| Behaviour                                                               | UI test (logic level)                                                      | Server test                                                   |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------- |
| OMS-REG-PRCM-02.1 (new tender: Planning, current step Plan)             | `frame/tenderSteps.test.ts`                                                | `tender::insert::test::insert_tender_success`                 |
| OMS-REG-PRCM-02.3 (confirming user kept on the history)                 | `frame/tenderStatus.test.ts`                                               | pending (needs Confirm)                                       |
| OMS-REG-PRCM-02.10 (date and time per status, shown as the history)     | `frame/tenderStatus.test.ts`                                               | `finalise_tender_from_each_status` (Finalised only)           |
| OMS-REG-PRCM-02.14 (finalise at every status before Finalised)          | `summary/finalise.test.ts` (action shown at every status before Finalised) | `finalise_tender_from_each_status`                            |
| OMS-REG-PRCM-05.4 / 08.2 (Finalise needs create-and-edit)               | `summary/finalise.test.ts`                                                 | `tender_resources_need_their_permission_in_the_store`         |
| OMS-REG-PRCM-05.8, 05.15 (Log tab gated on view-the-log)                | `frame/tenderSteps.test.ts`                                                | `tender_resources_need_their_permission_in_the_store`         |
| OMS-REG-PRCM-06.6 (event filter)                                        | `domain/activityLog/logFilters.test.ts`                                    | `test_graphql_activity_logs_tender_filters`                   |
| OMS-REG-PRCM-06.7 (high-risk filter)                                    | `domain/activityLog/logFilters.test.ts`                                    | `test_graphql_activity_logs_tender_filters`                   |
| OMS-REG-PRCM-07.1–.4, .6–.8, .10 (version numbering, listing, removal)  | `documents/tenderDocuments.test.ts`                                        | `tender_document_versions`, `tender_document_remove_versions` |
| OMS-REG-PRCM-07.5 (download URL of any version)                         | `documents/tenderDocuments.test.ts`                                        | `downloading_a_tender_document_needs_the_tender_permissions`  |
| OMS-REG-PRCM-07.15 (upload/remove gated on create-and-edit)             | `documents/tenderDocuments.test.ts` (route and remove gate)                | `upload_route_records_each_file_as_a_document_version`        |
| OMS-REG-PRCM-08.1, .12 (reason required; Other needs an explanation)    | `summary/finalise.test.ts`                                                 | `finalise_tender_needs_a_reason_and_explanation`              |
| OMS-REG-PRCM-08.4 (reasons offered per status)                          | `summary/finalise.test.ts` (offers exactly the node's reasons)             | not applicable (front end only)                               |
| OMS-REG-PRCM-08.14 (no-purchase-order warning)                          | `summary/finalise.test.ts` (always shown, see flags)                       | not applicable (front end only)                               |
| S1 current step by status (all seven), step marks, opening tab, `?tab=` | `frame/tenderSteps.test.ts`                                                | not applicable                                                |
| S1 step flags (Planning only; note on the tab; context set/clear)       | `frame/stepFlags.test.ts`                                                  | not applicable                                                |
| S1 header details (popover details, stage detail, days to the deadline) | `frame/tenderDetails.test.ts`                                              | not applicable                                                |

## Not UI-tested, and why

- No component rendering tests: the repo has no DOM test environment (`.tsx` suites run in the `solid` project without a DOM). The screens are covered by tsc and by the logic above. Smoke-tested in a browser against this branch's server (the hermetic e2e stack, Admin in GRY): list and empty state, New tender, the Plan tab saving as each change is made with the header following, the Plan step's "to fix" flag after Next: Items, finalising with Other, the Log tab and its filters, duplicating and deleting. No console errors. That is a smoke check, not the C2 real-backend leg.
- PRCM-02.2, .4–.9, .11–.13, .15–.19, 06.8–.11, .13, 05.5–.7, .9, .11–.14, .16, 08.7, .10, 07.19, 09.*: need Confirm, Mark as sent, quotes, evaluation, award, Return to Planning or HSH, none built in this slice; or are server-only.
- PRCM-02.20 (Mark as sent reminder at Confirmed): pending, Mark as sent is sourcing's. Not built.
- PRCM-06.12 (a quote change is high risk) and the high-risk mark in a log row: the mark renders the server's `isHighRisk`; no logic of ours to test, and there is no render test.
- PRCM-06.1–.4, .14, 07.14, .20 (what the log records): server behaviour; the Log tab shows what the server returns.
- PRCM-08.3, .8, .9, .13 (finalised tender shows its reason, explanation, stays viewable, documents downloadable): the Summary read-only values and notice are plain rendering of node fields; not covered by a logic test.
- PRCM-09.1, .3, .4 (report list, Export/Print at every status): the button is the shared `ExportPrintButton` for context `TENDER`, always shown; the list holds no reports until a tender report template exists.
- C2 real-backend leg: no CI tooling; recorded gap.

## API operations used (added by the server leg)

`tender(storeId, id, timezoneOffset)`, `finaliseTender`, `removeTenderDocumentVersion`, `TenderNode.documents(purpose)`, `ActivityLogNode.isHighRisk`, `POST /tender_documents/{store}/{tender}/{purpose}`, download `/sync_files/tender_document/{document}/{version}`. `ActivityLogFilterInput.isHighRisk` exists on the wire but the Log tab filters client-side over the whole log page (see below), so it is unused.

## Flags

- ⚠️ VERIFY (S1): the current step at Negotiation & Award is Award, as the table says; Purchase is not marked. Marked in `frame/tenderSteps.ts`.
- ⚠️ VERIFY (S2): what else the Summary tab holds beyond Finalise is open; the tab holds the Finalise section only.
- Help opens the user guide's introduction (`userGuideUrl` from the help vertical), not a tender page: the guide has no tender page and its convention is the single introduction link. The tender page link needs a destination.
- Stage tabs for Plan, Items, Source, Evaluate, Award and Purchase render a temporary "This step isn't available yet." empty state (`messages.tender-step-unavailable`). That line is not spec'd copy.
- The Finalise window's no-purchase-order warning is always shown: the data model has no purchase order link yet (award). `showsNoPurchaseOrderWarning` carries a TO-DO.
- The Finalised notice is built; the Mark-as-sent reminder at Confirmed (S5) is not (needs sourcing's Mark as sent).
- Status colours: Planning uses `--status-new`, Finalised `--status-finalised`, the others `--status-allocated`: no tender palette is specified.
- Log filtering is client-side over the single page of the whole log the shared panel already holds (1000 entries), because the Event options come from the events in that log. The server filter `isHighRisk` is not used.
- Timezone offset is passed in whole hours, east positive, from the browser (`-getTimezoneOffset()/60` rounded); the frame does not display `attention`.

## Decisions the spec should make

- Which tender page the Help action opens, and the guide URL.
- Copy for a step that has no screen.
- Whether Summary's Finalise section holds anything else at Finalised (the finalised-by user is not on the node).
- A tender status palette.

## Follow-ups

- Mark as sent reminder when sourcing lands.

## Server leg

Built for core, overview and plan in one pass, following the purchase-order Server pattern (`server/service/src/purchase_order/`, `server/graphql/purchase_order/`).

**Data** (`server/repository/src/migrations/v3_05_00/`, registered as 3.5.0): every table in `spec/procurement/data.md` (`tender`, `tender_line`, `tender_supplier`, `tender_quote`, `tender_exchange_rate`, `tender_contract`, `tender_document`) column for column, with the uniqueness rules as constraints (`tender_supplier` per tender and supplier, `tender_exchange_rate` per tender and currency, `tender_contract` per invited supplier, `tender_line` per tender and line number) and a check that a document has at most one part owner. The new `TENDER_*` activity log types (including plan's `TENDER_DETAILS_CHANGED`), report context `TENDER`, number type `TENDER`, the `tender` custom-field scope with the `tender_category` default field mapped from 4D transaction categories of type `te`, the store preference `can_confirm_own_tender` (per store, on by default) and the five provisional permissions. `pnpm check`'s full-stack data check matches all seven tables.

**Not built from data.md, by instruction:** the `item` (existing) section. Where an item's product specifications and full description live is an open ⚠️ VERIFY for a backend developer, so no column was added and `tender_line.product_specifications` has nothing to copy from yet. `advertising_route` and `tender_contract` are built as written; `advertising_route` is NOT NULL, so a new tender gets `OTHER` until sourcing settles its VERIFY.

**Permissions stand-in:** `permissions_to_domain` (`server/service/src/apis/permissions.rs`) always adds `TenderQuery`, `TenderMutate`, `TenderConfirm`, `TenderQuoteMutate` and `TenderContractQuery`, never `LogQuery`, with a `TO-DO` that it must be replaced by the agreed 4D mapping before tenders are in a release. The user-store permission sync translator calls the same function, so synced permission rows carry the five too. The e2e datafile gives the same five to every user in every store where they have store access (`server/data/e2e/`), since e2e users don't log in through 4D.

**API added:** queries `tenders`, `tender`, `tenderEstimatedCosts`; mutations `insertTender`, `updateTender`, `deleteTenders`, `duplicateTenders`, `finaliseTender`, `removeTenderDocumentVersion`, each with its own error interface and a typed error per rejection; `ActivityLogNode.isHighRisk` and `ActivityLogFilterInput.isHighRisk`; REST `POST /tender_documents/{store}/{tender}/{purpose}` for uploads, with the generic `/sync_files` POST and DELETE refusing tender documents and its GET checking the tender permissions. Tender lines have services (insert and delete during Planning) and server tests but no GraphQL, since no screen adds lines yet.

**Server tests:** every behaviour of the three verticals that isn't front end only and is reachable without an unbuilt stage has a server test with a `// covers:` line. Status-dependent rules (locking, finalising from each status, deleting, attention) are tested by seeding the tender's status through the repository, since no operation moves a tender past Planning. Each vertical's coverage table names its server tests.

**Pending on stages not built (server):** confirming and its rejections (`tender_confirm_gaps` holds the rule and is unit-tested, but nothing confirms), mark as sent, return to Planning, freezing item details at confirmation, inviting suppliers, loading and changing quotes, evaluation, exchange rates, contracts, purchase orders raised from a tender, and HSH-sourced document versions. Adding and removing tender lines writes no log entry, because `data.md` has no `TENDER_LINE_*` log type; items should add one.

**Not run:** Postgres. No instance was reachable; the `ALTER TYPE … ADD VALUE` fragments were checked against the `v3_02_00` precedents only. CI's Postgres job is the first real run.

**Decisions the server made that the spec should settle:** central only means this is the central server and the store's site is this site; a category must be a non-removed option of its field; a contract period or end date given while the term doesn't use it is rejected, not dropped; a no-op update is never rejected; after Planning a real change to anything but notes is rejected naming the first changed field; duplicating copies the whole `custom_fields` blob; a line number is the highest remaining plus one; estimated costs treat an invoice with a linked invoice or a store-linked name as a transfer, fall back to the verified date for "received", count the average's months back from now (not in the store's time zone) and skip lines with pack size 0; a file name whose versions were all removed starts a new document on its next upload.

**What about the Server pattern should become guidance** (this is the first full-stack build, so there is no recommended server reference yet):

- The purchase-order layout (a folder per operation with `validate.rs`, `generate.rs` and `test.rs`, an error enum per operation, `insert`/`update`/`delete` naming) carried over cleanly. Status moves as their own operations, as `rnr_form/finalise.rs` does, also worked.
- New enums on new tables are text (`diesel_string_enum!`), not Postgres enums, as the newest tables do. Extending an existing Postgres enum (activity log type, report context) needs its own `ALTER TYPE` fragment.
- Item and name references go through `define_linked_tables!`, as purchase-order lines do, so merges keep working.
- A log entry's diff keys must be the kebab-case names of `label.*` translation keys (as purchase-order line entries use), or the shared Log panel shows raw column names. Found in the smoke test and fixed for tender details and finalising.
- Don't copy purchase orders' document routes: the generic `/sync_files` upload and delete check no permission. Tender documents use their own validated endpoint (`validate_store_resource` in `server/server/src/authentication.rs`), and the generic routes refuse them.
- The shared custom-field check validates only a value's JSON type, so an option field needs its own check that the value is one of its options.
- Batch operations return one result per id (`InputWithResult`), so one tender that can't be deleted doesn't stop the rest.
- A server leg also has to regenerate the React client's types (`yarn gql-codegen` in `client/`, which CI checks), and a new store preference has to be added to the Solid store editor's preference list.
- A recommended reference needs a pattern for file uploads with permission checks and for seeding records at later statuses in tests; this build is a candidate for both once reviewed.
