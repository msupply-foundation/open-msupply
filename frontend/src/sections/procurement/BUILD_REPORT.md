# Build report: procurement (core)

Target stack: SolidJS + Vite with the shared component library in `src/ui/` (roles resolved through `spec/ui-standards/components.md`); full-stack vertical, server leg built separately (`.scratch/procurement-build/server-coverage.md`).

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
| S1 details row (method, term as the list formats it)                    | `frame/tenderDetails.test.ts`                                              | not applicable                                                |

## Not UI-tested, and why

- No component rendering tests: the repo has no DOM test environment (`.tsx` suites run in the `solid` project without a DOM). The screens are covered by tsc and by the logic above; the tender page is not mounted in `App.tsx` yet, so it has not been rendered in a browser.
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
- `spec/PROGRESS.md` check (`check-progress.mjs`, part of `pnpm check`) fails: "procurement: build reads —, the tree says ✅" (and `procurement/overview`). Ticking the Build cell is a `spec/` edit, left to the main agent.
- Timezone offset is passed in whole hours, east positive, from the browser (`-getTimezoneOffset()/60` rounded); the frame does not display `attention`.

## Decisions the spec should make

- Which tender page the Help action opens, and the guide URL.
- Copy for a step that has no screen.
- Whether Summary's Finalise section holds anything else at Finalised (the finalised-by user is not on the node).
- A tender status palette.

## Follow-ups

- Plan builder: replace `plan` in `frame/stageTabs.tsx`; call `useTenderPage().setStepFlag('plan', …)`; place two `TenderDocumentsPanel`s.
- Mount `procurementRoutes` and the overview routes in `App.tsx`.
- Mark as sent reminder when sourcing lands.
