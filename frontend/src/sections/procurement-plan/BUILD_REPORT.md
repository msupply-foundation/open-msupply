# Build report: procurement/plan

**Built from spec at:** `717888f3a0635e2674ef27aa430288d2d02e181f`

Target stack: SolidJS + Vite with the shared component library in `src/ui/` (roles resolved through `spec/ui-standards/components.md`); full-stack vertical, whose server leg is the core's ([core report › Server leg](../procurement/BUILD_REPORT.md#server-leg)). Last built in block J3 (#1957), the feature pipeline run `procurement-j3`: wp25 (#2374) carried the Plan tab through a live tender lifecycle, fx3 (#2385) dropped the helper line under a read-only value, and the e2e WP (#2386) added `procurement-plan-regression`. The run's work packages, gates, decision review and token usage are in the [core report](../procurement/BUILD_REPORT.md#this-build).

## Database reset

**No database reset needed.** This build added no migration fragments and edited none of the feature's.

## Anchor coverage

Every behaviour in `spec/procurement/plan/cases/`, built by grepping the integration branch at `3d739c6`: **Server test** is a `// covers:` line under `server/`, **Unit test** a vitest `describe`/`it` naming the ID under `frontend/src/` (paths from `src/sections/`), **e2e** a `covers` annotation in `frontend/e2e/specs/`, and **Exploratory** the outcome in the [2026-11-14 exploratory run](#exploratory-run). Marks are the case file's.

**79 behaviours:** 61 with a server test, 43 with a unit test, 16 with an e2e test, 33 confirmed by the exploratory run; 0 still marked pending; 7 with no test at any layer.

| Behaviour      | Marks          | Server test (`// covers:`)                                                                                | Unit test                                    | e2e `covers`                  | Exploratory 2026-11-14 |
| -------------- | -------------- | --------------------------------------------------------------------------------------------------------- | -------------------------------------------- | ----------------------------- | ---------------------- |
| PRCM-PLN-01.1  |                | `service/src/tender/insert/test.rs`                                                                       | —                                            | —                             | confirmed              |
| PRCM-PLN-01.2  |                | `service/src/tender/insert/test.rs`                                                                       | —                                            | —                             | not-exercised          |
| PRCM-PLN-01.3  |                | `service/src/tender/update/test.rs`                                                                       | `procurement-plan/planDetails.test.ts`       | —                             | confirmed              |
| PRCM-PLN-01.4  |                | `service/src/tender/update/test.rs`                                                                       | `procurement-plan/planDetails.test.ts`       | —                             | confirmed              |
| PRCM-PLN-01.5  |                | `service/src/tender/update/test.rs`                                                                       | `procurement-plan/planDetails.test.ts`       | —                             | confirmed              |
| PRCM-PLN-01.6  |                | `service/src/tender/update/test.rs`                                                                       | `procurement-plan/planDetails.test.ts`       | —                             | confirmed              |
| PRCM-PLN-01.7  |                | `service/src/tender/update/test.rs`                                                                       | `procurement-plan/planDetails.test.ts`       | —                             | out-of-scope           |
| PRCM-PLN-01.8  |                | `service/src/tender/update/test.rs`                                                                       | `procurement-plan/planDetails.test.ts`       | —                             | not-exercised          |
| PRCM-PLN-01.9  |                | `service/src/tender/update/test.rs`                                                                       | `procurement-plan/planDetails.test.ts`       | —                             | not-exercised          |
| PRCM-PLN-01.10 |                | `service/src/tender/update/test.rs`                                                                       | `procurement-plan/planDetails.test.ts`       | —                             | not-exercised          |
| PRCM-PLN-01.11 |                | `service/src/tender/update/test.rs`                                                                       | `procurement-plan/planDetails.test.ts`       | —                             | not-exercised          |
| PRCM-PLN-01.12 |                | `service/src/tender/update/test.rs`                                                                       | `procurement-plan/planDetails.test.ts`       | —                             | not-exercised          |
| PRCM-PLN-01.14 |                | `graphql/tender/src/tests.rs`                                                                             | `procurement-plan/planDetails.test.ts`       | `procurement-plan-regression` | diverged               |
| PRCM-PLN-01.15 | server only    | `graphql/tender/src/tests.rs`, `service/src/tender/update/test.rs`                                        | n/a (server only)                            | —                             | not-exercised          |
| PRCM-PLN-01.16 |                | `service/src/tender/update/test.rs`                                                                       | —                                            | —                             | not-exercised          |
| PRCM-PLN-01.17 |                | `service/src/tender/update/test.rs`                                                                       | `procurement-plan/planDetails.test.ts`       | —                             | confirmed              |
| PRCM-PLN-01.19 |                | `service/src/tender_quote/quote_template/test.rs`                                                         | `procurement-sourcing/quoteTemplate.test.ts` | —                             | not-exercised          |
| PRCM-PLN-01.20 |                | `service/src/tender/duplicate/test.rs`                                                                    | —                                            | —                             | not-exercised          |
| PRCM-PLN-01.21 |                | `service/src/tender/update/test.rs`                                                                       | `procurement-plan/planDetails.test.ts`       | —                             | not-exercised          |
| PRCM-PLN-01.22 |                | `service/src/tender/update/test.rs`                                                                       | `procurement-plan/planDetails.test.ts`       | —                             | not-exercised          |
| PRCM-PLN-01.23 |                | `service/src/tender/update/test.rs`                                                                       | —                                            | —                             | confirmed              |
| PRCM-PLN-01.24 |                | `service/src/tender/update/test.rs`                                                                       | —                                            | —                             | confirmed              |
| PRCM-PLN-01.25 |                | `service/src/tender/update/test.rs`                                                                       | —                                            | —                             | not-exercised          |
| PRCM-PLN-02.1  |                | `service/src/tender/update/test.rs`                                                                       | —                                            | —                             | confirmed              |
| PRCM-PLN-02.2  |                | `service/src/tender/confirm/test.rs`                                                                      | `procurement-sourcing/confirmWindow.test.ts` | —                             | not-exercised          |
| PRCM-PLN-02.3  |                | `service/src/tender/confirm/test.rs`                                                                      | `procurement-sourcing/confirmWindow.test.ts` | —                             | not-exercised          |
| PRCM-PLN-02.4  |                | `service/src/tender/confirm/test.rs`                                                                      | `procurement-sourcing/confirmWindow.test.ts` | —                             | confirmed              |
| PRCM-PLN-02.5  |                | `service/src/tender/confirm/test.rs`                                                                      | `procurement-sourcing/confirmWindow.test.ts` | —                             | not-exercised          |
| PRCM-PLN-02.6  |                | `service/src/tender/confirm/test.rs`                                                                      | `procurement-sourcing/confirmWindow.test.ts` | —                             | confirmed              |
| PRCM-PLN-02.7  |                | `service/src/tender/confirm/test.rs`                                                                      | `procurement-sourcing/confirmWindow.test.ts` | —                             | not-exercised          |
| PRCM-PLN-02.8  | front end only | n/a (front end only)                                                                                      | `procurement-plan/planDetails.test.ts`       | —                             | not-exercised          |
| PRCM-PLN-02.9  | front end only | n/a (front end only)                                                                                      | `procurement-plan/planDetails.test.ts`       | —                             | not-exercised          |
| PRCM-PLN-02.10 |                | `service/src/tender/return_to_planning/test.rs`, `service/src/tender/update/test.rs`                      | `procurement-plan/planDetails.test.ts`       | `procurement-plan-regression` | confirmed              |
| PRCM-PLN-02.11 |                | `service/src/tender/return_to_planning/test.rs`, `service/src/tender/update/test.rs`                      | `procurement-plan/planDetails.test.ts`       | `procurement-plan-regression` | confirmed              |
| PRCM-PLN-02.12 |                | `service/src/tender/return_to_planning/test.rs`, `service/src/tender/update/test.rs`                      | `procurement-plan/planDetails.test.ts`       | `procurement-plan-regression` | confirmed              |
| PRCM-PLN-02.14 |                | `service/src/tender/return_to_planning/test.rs`, `service/src/tender/update/test.rs`                      | `procurement-plan/planDetails.test.ts`       | `procurement-plan-regression` | confirmed              |
| PRCM-PLN-02.15 |                | `service/src/tender/return_to_planning/test.rs`, `service/src/tender/update/test.rs`                      | `procurement-plan/planDetails.test.ts`       | `procurement-plan-regression` | confirmed              |
| PRCM-PLN-02.16 | front end only | n/a (front end only)                                                                                      | `procurement-plan/planDetails.test.ts`       | —                             | confirmed              |
| PRCM-PLN-02.18 | front end only | n/a (front end only)                                                                                      | `procurement-sourcing/confirmWindow.test.ts` | —                             | not-exercised          |
| PRCM-PLN-02.19 | front end only | n/a (front end only)                                                                                      | `procurement-plan/planDetails.test.ts`       | —                             | not-exercised          |
| PRCM-PLN-02.20 |                | `service/src/tender/confirm/test.rs`                                                                      | `procurement-sourcing/confirmWindow.test.ts` | —                             | not-exercised          |
| PRCM-PLN-02.26 | front end only | n/a (front end only)                                                                                      | `procurement-plan/planDetails.test.ts`       | `procurement-plan-regression` | confirmed              |
| PRCM-PLN-02.27 | front end only | n/a (front end only)                                                                                      | `procurement-plan/planDetails.test.ts`       | `procurement-plan-regression` | confirmed              |
| PRCM-PLN-03.1  |                | `service/src/tender_document/test.rs`                                                                     | —                                            | —                             | confirmed              |
| PRCM-PLN-03.2  |                | `service/src/tender_document/test.rs`                                                                     | —                                            | —                             | confirmed              |
| PRCM-PLN-03.3  |                | `service/src/tender/return_to_planning/test.rs`, `service/src/tender_document/test.rs`                    | `procurement-plan/planDetails.test.ts`       | `procurement-plan-regression` | confirmed              |
| PRCM-PLN-03.4  |                | `service/src/tender/return_to_planning/test.rs`, `service/src/tender_document/test.rs`                    | `procurement-plan/planDetails.test.ts`       | `procurement-plan-regression` | confirmed              |
| PRCM-PLN-03.5  |                | `service/src/tender/return_to_planning/test.rs`, `service/src/tender_document/test.rs`                    | `procurement-plan/planDetails.test.ts`       | `procurement-plan-regression` | confirmed              |
| PRCM-PLN-03.6  |                | `service/src/tender/return_to_planning/test.rs`, `service/src/tender_document/test.rs`                    | `procurement-plan/planDetails.test.ts`       | `procurement-plan-regression` | confirmed              |
| PRCM-PLN-03.7  |                | `server/src/static_files.rs`, `service/src/tender/return_to_planning/test.rs`                             | —                                            | —                             | confirmed              |
| PRCM-PLN-03.8  |                | `service/src/tender/return_to_planning/test.rs`, `service/src/tender_document/test.rs`                    | `procurement-plan/planDetails.test.ts`       | `procurement-plan-regression` | confirmed              |
| PRCM-PLN-03.9  |                | `service/src/tender/return_to_planning/test.rs`, `service/src/tender_document/test.rs`                    | `procurement-plan/planDetails.test.ts`       | `procurement-plan-regression` | confirmed              |
| PRCM-PLN-03.10 |                | `service/src/tender_document/test.rs`                                                                     | —                                            | —                             | confirmed              |
| PRCM-PLN-03.11 | front end only | n/a (front end only)                                                                                      | `procurement-plan/planDetails.test.ts`       | `procurement-plan-regression` | confirmed              |
| PRCM-PLN-03.12 |                | `service/src/tender/test_permissions.rs`                                                                  | `procurement-plan/planDetails.test.ts`       | —                             | not-exercised          |
| PRCM-PLN-04.1  |                | `service/src/report/tender_report_tests/estimated_costs.rs`, `service/src/tender/estimated_costs/test.rs` | —                                            | —                             | not-exercised          |
| PRCM-PLN-04.2  |                | `service/src/report/tender_report_tests/estimated_costs.rs`, `service/src/tender/estimated_costs/test.rs` | —                                            | —                             | not-exercised          |
| PRCM-PLN-04.3  |                | `service/src/tender/estimated_costs/test.rs`                                                              | —                                            | —                             | not-exercised          |
| PRCM-PLN-04.4  |                | `service/src/report/tender_report_tests/estimated_costs.rs`, `service/src/tender/estimated_costs/test.rs` | —                                            | —                             | not-exercised          |
| PRCM-PLN-04.5  |                | `service/src/report/tender_report_tests/estimated_costs.rs`, `service/src/tender/estimated_costs/test.rs` | —                                            | —                             | not-exercised          |
| PRCM-PLN-04.6  |                | `service/src/report/tender_report_tests/estimated_costs.rs`, `service/src/tender/estimated_costs/test.rs` | —                                            | —                             | not-exercised          |
| PRCM-PLN-04.7  |                | `service/src/tender/estimated_costs/test.rs`                                                              | —                                            | —                             | not-exercised          |
| PRCM-PLN-04.8  |                | `service/src/tender/estimated_costs/test.rs`                                                              | —                                            | —                             | not-exercised          |
| PRCM-PLN-04.9  |                | `service/src/report/tender_report_tests/estimated_costs.rs`, `service/src/tender/estimated_costs/test.rs` | —                                            | —                             | not-exercised          |
| PRCM-PLN-04.10 |                | `service/src/report/tender_report_tests/estimated_costs.rs`, `service/src/tender/estimated_costs/test.rs` | —                                            | —                             | not-exercised          |
| PRCM-PLN-04.11 |                | `service/src/report/tender_report_tests/estimated_costs.rs`, `service/src/tender/estimated_costs/test.rs` | —                                            | —                             | not-exercised          |
| PRCM-PLN-04.12 |                | `service/src/tender/estimated_costs/test.rs`                                                              | —                                            | —                             | not-exercised          |
| PRCM-PLN-04.13 |                | `service/src/report/tender_report_tests/estimated_costs.rs`, `service/src/tender/estimated_costs/test.rs` | —                                            | —                             | not-exercised          |
| PRCM-PLN-04.14 |                | `service/src/report/tender_report_tests/estimated_costs.rs`, `service/src/tender/estimated_costs/test.rs` | —                                            | —                             | not-exercised          |
| PRCM-PLN-05.1  | front end only | n/a (front end only)                                                                                      | —                                            | —                             | confirmed              |
| PRCM-PLN-05.2  | front end only | n/a (front end only)                                                                                      | —                                            | —                             | not-exercised          |
| PRCM-PLN-05.3  | front end only | n/a (front end only)                                                                                      | —                                            | —                             | not-exercised          |
| PRCM-PLN-05.4  | front end only | n/a (front end only)                                                                                      | —                                            | —                             | not-exercised          |
| PRCM-PLN-05.5  | front end only | n/a (front end only)                                                                                      | —                                            | —                             | not-exercised          |
| PRCM-PLN-05.6  | front end only | n/a (front end only)                                                                                      | —                                            | —                             | not-exercised          |
| PRCM-PLN-05.7  | front end only | n/a (front end only)                                                                                      | —                                            | —                             | not-exercised          |
| PRCM-PLN-05.8  | front end only | n/a (front end only)                                                                                      | —                                            | —                             | not-exercised          |
| PRCM-PLN-05.9  | front end only | n/a (front end only)                                                                                      | —                                            | —                             | confirmed              |
| PRCM-PLN-05.10 | front end only | n/a (front end only)                                                                                      | `procurement-plan/planDetails.test.ts`       | `procurement-plan-regression` | confirmed              |

## Not covered, and why

- **No test at any layer (7):** PLN-05.2 to .8, the hints on the Incoterm, method, term, the two document panels, the workflow and the category, and reading a hint by keyboard. Each is front end only and is rendering (an `InfoTooltip` beside each label or in each card's header), which no logic test reaches; the exploratory run didn't walk them.
- **No automated test, exploratory only:** PLN-05.1 (the required-fields line) and PLN-05.9 (the description and notes hints). Both are front end only and rendering, with no unit or e2e test; only the exploratory run confirmed them.
- **No unit test, server test only:** PLN-01.1, .2, .16, .20, .23 to .25 (defaults, duplicating, the log entry, the term RFQ sets), PLN-02.1 (an incomplete save is kept), PLN-03.1, .2, .7, .10 (which panel a file belongs to, downloads) and PLN-04.* (the Estimated Costs report's prices, worked out on the server; the report is printed through the shared report selector).
- **e2e:** the suite covers 16 Plan behaviours on the hermetic stack. The Estimated Costs report and the hints have no e2e test.

## Spec gaps and ⚠️ VERIFY items hit

- Plan has no ⚠️ VERIFY behaviour. Its README's two VERIFY notes are about open product questions the build doesn't depend on.
- Three rulings the exploratory run asked for were decided in the review (Q3, Q4, Q11 below) and wait for the next block: the Type field, the duplicate lock note at Finalised, and the confirmed notice's tone.
- The step count (`{n} to fix`) includes the deadline-before-advertise gap; the spec says "number of missing details" and doesn't say whether the date-order gap counts.
- A tender finalised straight from Planning was never confirmed, so it shows neither the locked line nor an upload area in Documents for suppliers. The spec doesn't say which.

## Decision review

The rows of the block's review that touch Plan; the whole table is in the [core report](../procurement/BUILD_REPORT.md#decision-review).

| Item | Question                                                                                                                                                                                                                             | Decision                                                                                                                     | Action                                                                                                                                                             |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Q3   | PLN-01.14 / plan ui-surface P1: in Planning the Type field is a disabled dropdown, as P1 says, but spec/ui-standards/detail-views says a field that can't be changed shows as a read-only value, not a disabled control. Which wins? | Show Type as a read-only 'Supplies' value, keeping the 'Equipment comes in a later release' note; build it in the next block | follow-up — next block: plan ui-surface P1 Type row becomes a read-only 'Supplies' value (note kept); front end follows                                            |
| Q4   | PLN-03.11 vs ui-surface S5: at Finalised, the Documents for suppliers panel keeps its own locked note under the page's finalised notice, so the lock is said twice. Should the panel drop its note when the page notice shows?       | Drop the panel's lock note when the page's finalised notice shows; next block                                                | follow-up — next block: PLN-03.11 and ui-surface S5 say the Documents for suppliers panel drops its lock note under the page's finalised notice; front end follows |
| Q11  | The Plan tab's notice once a tender is confirmed: core ui-surface S5 says a tab's notice is info, but plan ui-surface P1 says neutral with a lock icon (the code follows P1). Which is right?                                        | Keep the neutral notice with a lock icon, as plan P1 says; change core S5 to allow it; next block                            | follow-up — next block: core ui-surface S5 allows a tab's notice to be neutral with a lock icon (as plan P1 and the build have it); spec only                      |

## Follow-ups

- **next block:** plan ui-surface P1 Type row becomes a read-only 'Supplies' value (note kept); front end follows (Q3).
- **next block:** PLN-03.11 and ui-surface S5 say the Documents for suppliers panel drops its lock note under the page's finalised notice; front end follows (Q4).
- **next block:** core ui-surface S5 allows a tab's notice to be neutral with a lock icon (as plan P1 and the build have it); spec only (Q11).
- Unit-test the hints (PLN-05.1 to .9) once the repo has a DOM test environment, or cover them in the e2e suite.

## Exploratory run

[`procurement-plan-findings.md`](../../../exploratory/reports/2026-11-14/procurement-plan-findings.md) (screenshots in [`procurement-plan-artifacts/`](../../../exploratory/reports/2026-11-14/procurement-plan-artifacts/)), walked with the core run on the same tenders. Three findings, none a blocker:

| Finding         | What                                                            | Outcome              |
| --------------- | --------------------------------------------------------------- | -------------------- |
| PLN-20261114-F1 | At Finalised, Documents for suppliers keeps its own locked note | Q4, next block       |
| PLN-20261114-F2 | Type is a disabled select during Planning                       | Q3, next block       |
| PLN-20261114-F3 | A read-only "Direct contracting: No" keeps its helper line      | fixed by fx3 (#2385) |

## Token usage

The block's token usage is in the [core report](../procurement/BUILD_REPORT.md#token-usage).

## API operations used

`tender(storeId, id)` with `confirmGaps`, `customFields`, `confirmedBy`, `confirmedDatetime`; `updateTender` (own documents `tenderPlan` and `updateTenderDetails` in `tenderPlan.graphql`); `customFields(filter: scope = tender)` for the category definition; the core's `TenderNode.documents`, `removeTenderDocumentVersion` and the upload route through `TenderDocumentsPanel`. The Estimated Costs report is one of the tender reports (`server/service/src/report/tender_report_tests/estimated_costs.rs`), printed through the shared report selector.

## Flags

- The `tender` custom-field scope is in `src/sections/custom-fields/scopes.ts` (and its test, plus the `label.custom-field-scope-tender` key) so a deployment can hide the Category field from the configuration screen. The Category lookup itself does not depend on it.
- Category renders only when the `tender_category` definition for scope `tender` is shown (VISIBLE or PROMINENT); it is a Combobox composed in the section (the shared `CustomFieldOptionSelect` takes no placeholder, hint or error).
- Hints on cards: `DetailCard` has no title-adjacent slot, so each card's info tooltip sits in its header-end `actions` slot, not beside the title.
- Term has no focus handle (`RadioGroup` takes none), so arriving with `?gaps=1` with Term as the first gap lists the note but does not move the cursor.
- Notes (`TextArea`) commit on blur only; Enter inserts a newline.
- Datetime inputs emit a UTC instant (`...Z`), the shared field's contract; the server accepts it as an ISO string with an offset.
- Contract period parts are buffered and saved together when focus leaves the group of three; a rejected period (all zero) shows at the years field.

## Decisions the spec should make

- Whether the date-order gap counts toward "n to fix".
- What a tender finalised straight from Planning shows in Documents for suppliers.
- Where a card's hint sits when the shared card has no title slot.
