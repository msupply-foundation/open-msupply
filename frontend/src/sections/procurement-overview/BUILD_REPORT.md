# Procurement overview — build report

**Built from spec at:** `fb90a81658ecb4469549470ae2ea4b2c2159768f`

**Target stack:** SolidJS + Vite, shared component library in [`src/ui/`](../../ui/), roles resolved through [`spec/ui-standards/components.md`](../../../../spec/ui-standards/components.md). Built from [`spec/procurement/overview`](../../../../spec/procurement/overview/README.md) (`rules.md`, `ui-surface.md`, `cases/`) and the core's README and rules, pattern-matched to `src/sections/purchase-orders/` (list, create modal, bulk delete, export). Front-end leg only; the server leg is already built.

**Shape.**

| File                                                                                    | What it is                                                                                                                                                           |
| --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `index.tsx`                                                                             | `procurementOverviewRoutes`, the list at `/` (lazy)                                                                                                                  |
| `tenderOverview.ts`                                                                     | pure logic: status order, labels and colours, Method/Sourcing/Term text, the query's variables (list and export), export columns, delete availability, batch folding |
| `list/TendersList.tsx`, `list/listFilters.tsx`                                          | S1: filters, columns, sort, pagination, selection, empty state                                                                                                       |
| `list/ExportTendersAction.tsx`                                                          | S1 Export, over the shared `ListExportAction`                                                                                                                        |
| `list/TenderBulkActions.tsx`                                                            | S1 bulk Duplicate and Delete, delete confirmation, partial-failure report                                                                                            |
| `list/tenders.graphql`                                                                  | the list query and `deleteTenders` / `duplicateTenders`                                                                                                              |
| `create/CreateTenderModal.tsx`, `create/createTender.ts`, `create/createTender.graphql` | S2: the New tender window and its pure rules                                                                                                                         |

**Shared files changed outside this folder:** `src/intl/locales/en/common.json` (keys below) and `src/ui/elements/table/DataTable.tsx` (an optional `emptyTitle` prop so the empty state can carry "No tenders yet"; the table had no way to override the shared title).

**Locale keys added** (all in `en/common.json`): `filename.tenders` and a `tender.overview.*` group holding only list and window copy (attention values, filter labels, the Sourcing column header, create window copy, bulk action and report copy, empty state). Status, method, sourcing, term, column headers and the breadcrumb reuse the core's `label.*` keys (`label.planning`, `label.method`, `label.term`, `label.tenders`, and so on), plus `label.number`, `label.status`, `label.description`, `label.created`, `button.create`, `button.delete`.

## Anchor coverage

Server tests are from `.scratch/procurement-build/server-coverage.md`.

| Behaviour                                                                              | UI test                                                     | Server test                                                              |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------ |
| OVW-01.4, .5, .6, .7, .10, .19 (filters reach the query, any-of statuses, date ranges) | `tenderOverview.test.ts`                                    | `tender::query::list_holds_the_store_tenders_and_filters_and_sorts_them` |
| OVW-01.8, .9 (attention filter values and mapping)                                     | `tenderOverview.test.ts`                                    | `tender::query::attention_filters`                                       |
| OVW-01.11 (default order)                                                              | `tenderOverview.test.ts`                                    | same list test                                                           |
| OVW-01.12–.15 (sort keys, lifecycle status order)                                      | `tenderOverview.test.ts`                                    | same list test                                                           |
| OVW-01.16 (export fetches without a page)                                              | `tenderOverview.test.ts`                                    | front end only                                                           |
| OVW-01.17 (export columns, default order)                                              | `tenderOverview.test.ts`                                    | front end only                                                           |
| Method, Sourcing, Term text (S1 columns)                                               | `tenderOverview.test.ts`                                    | front end only                                                           |
| OVW-02.1–.4, .6 (what is sent)                                                         | `create/createTender.test.ts`                               | `tender::insert::insert_tender_success`                                  |
| OVW-02.8, .9 (Create disabled rules)                                                   | `create/createTender.test.ts`                               | front end only                                                           |
| OVW-02.11 (opens on the Plan step)                                                     | `create/createTender.test.ts` (the path)                    | front end only                                                           |
| OVW-03.18 (duplicate several, selection clears)                                        | `list/TenderBulkActions.test.tsx`                           | `tender::duplicate::duplicate_tenders_copies_what_is_bought_and_how`     |
| OVW-04.13 (Delete disabled rule and reason)                                            | `tenderOverview.test.ts`, `list/TenderBulkActions.test.tsx` | front end only                                                           |
| OVW-04.14 (confirm before delete, cancel deletes nothing)                              | `list/TenderBulkActions.test.tsx`                           | front end only                                                           |
| OVW-04.12 (per-tender outcomes)                                                        | `tenderOverview.test.ts` (batch folding)                    | `tender::delete::delete_tenders_checks_each_on_its_own`                  |

## Not UI-tested, with the reason

- OVW-01.1, .2, .3, 02.5, .10, .12, .13, 03.1–.17, .19–.25, 04.1–.3, .5–.11, 05.*: server rules, covered by the server tests above; the UI only passes the request through.
- OVW-01.18 (CSV and Excel): both formats are the shared `ListExportAction`, already exercised wherever it is used; this vertical supplies only the CSV text (tested).
- OVW-01.16 (every page): the test pins that the export request carries no `page`. That the server then returns every row (its default page limit) is a real-backend leg (C2 gap).
- OVW-02.7 (one-off term on a new direct tender): server rule; the window shows no term.
- OVW-02.11 beyond the path, row click navigation, narrow-viewport hidden columns, the empty state, the New tender shortcut, filters rendering and URL syncing: component and browser behaviour with no rendering harness in this repo's node/solid projects (components are tested only through stand-ins); left to the e2e suite. The filter chips are the generated filter shape, so URL state needs no mapping.
- OVW-03.22 / 03.20 (copy shows current item details, log entry names the original): need confirmed tenders and the tender page, outside this slice.
- OVW-04.1, .8 in the UI (the tender leaves the list; the next number is higher): needs the real backend.
- OVW-05 UI legs: none beyond the Attention filter itself.
- The pending slice: nothing past Planning is reachable in the running app, so the delete-disabled rule's "past Planning" and "returned to Planning" branches are tested over every status in logic only.
- C2 real-backend legs have no CI tooling here: all of the above are covered at the logic level only.

## Pending in this slice

Nothing moves a tender past Planning except Finalise (Confirm is `procurement/sourcing`'s), so in the running app:

- OVW-01.8, .9 and every OVW-05 behaviour: no tender can be confirmed, so none is approaching expiry or due for finalising. The rules are server-tested by seeding confirmed tenders.
- OVW-04.2, .3: deleting a confirmed tender, or one returned to Planning, can't be reached; the disabled Delete rule is tested over every status in logic.
- OVW-03.22: a copy of a confirmed tender showing current item details needs Confirm and the Items tab.
- OVW-01.19: filtering by advertised date needs Mark as sent; server-tested by seeding.
- The dashboard's Procurement widget and `OMS-REG-DB-03` (overview README › Changes to other specs) are not built: `dashboard` wasn't in this build's scope.
- Navigation: the entry is Replenishment › Procurements at `/replenishment/procurement`, gated on the central server and `TENDER_QUERY`, as `spec/navigation/behaviours.md` lists it. The core README says the menu entry is named Tender; the two specs disagree, and the build follows the navigation registry.

## Operations used from the API

`tenders` (with `timezoneOffset`), `insertTender`, `deleteTenders`, `duplicateTenders`; `TenderNode.everConfirmed` is read for the delete rule.

## Flags

- **Time zone offset.** The brief says to pass the browser's offset "as the dashboard does", but the dashboard omits it on purpose. This list sends the browser's offset in whole hours (the API takes an `Int`), so a half-hour or 45-minute zone is off by up to half an hour for "today" in the attention filter.
- **User guide link.** The empty state links to `userGuideUrl(locale())` (the guide's introduction); the spec names "the user guide's tender page" but no URL or helper exists. The core's Help action should share one constant once the page exists.
- **Disabled Delete's reason** is shown as visible text beside the button, described by `aria-describedby`, because a disabled `Button` can't carry a tooltip (the same gap as LIB-5 in the inbound shipments report).
- **Status chip colours** are the core's `tenderStatusColour`, which uses one tone for every working status (Confirmed to Negotiation & Award); the list therefore doesn't tell those apart by colour, only by label.
- **Export of a competitive tender with no method** shows a blank Method; the spec doesn't say what to show.
- **No TESTIDS.md rows** were added (not this build's file). Ids used: `new-tender-button`, `nothing-here-create-button`, `tenders-user-guide-link`, `duplicate-tenders-button`, `delete-tenders-button`, `delete-tenders-disabled-reason`, `tender-bulk-report`, `tender-bulk-refused`, `create-tender-modal`, `tender-description-input`, `tender-sourcing-competitive`, `tender-sourcing-direct`, `tender-method-select`, `tender-method-direct`, `create-tender-error`, plus the shared `dialog-button-*` and `confirmation-modal`.

## Decisions the spec should make

- The empty state when filters match nothing: this build shows the shared "no results" state for a filtered list and "No tenders yet" only when the store has none and no filter is on.
- Whether the report after a partly refused Duplicate or Delete should name tenders by number (done here) and give the server's reason (not done: its descriptions aren't user-facing sentences).
- Whether Method for a competitive tender without one should read a placeholder rather than blank.

## Follow-ups

- e2e suite for the list and window, once the e2e datafile runs as a central server (server-coverage notes the e2e site is a remote site).
