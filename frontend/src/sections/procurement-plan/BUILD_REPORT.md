# Build report: procurement/plan (front end leg)

Target stack: SolidJS + Vite with the shared component library in `src/ui/` (roles resolved through `spec/ui-standards/components.md`); full-stack vertical, server leg built separately (`.scratch/procurement-build/server-coverage.md`).

## Anchor coverage

All UI tests are in `planDetails.test.ts` (pure logic, node vitest). Server tests are listed in `.scratch/procurement-build/server-coverage.md`.

| Behaviour                                                                                                | UI test                                      | Server test            |
| -------------------------------------------------------------------------------------------------------- | -------------------------------------------- | ---------------------- |
| PLN-01.3, .6, .7, .17 (values kept: the input each change builds)                                        | `building the updateTender input`            | see server-coverage.md |
| PLN-01.4 (Incoterm options)                                                                              | `Incoterm options`                           | see server-coverage.md |
| PLN-01.5 (method options)                                                                                | `method control`                             | see server-coverage.md |
| PLN-01.8, .12 (period parts as entered, empty is 0, rejection at its field)                              | `contract period input`                      | see server-coverage.md |
| PLN-01.9–.11 (term choice, period and end date visibility, only the term is sent)                        | `term`                                       | see server-coverage.md |
| PLN-01.14 (type shows Supplies, never editable)                                                          | `type`, `field states`                       | see server-coverage.md |
| PLN-01.16, .21, .22 (sourcing type change sends only the sourcing type; method shows Direct contracting) | `method control`                             | see server-coverage.md |
| PLN-02.8, .9, .19 (gap note, count, cleared when fixed)                                                  | `gaps, note and count`                       | not applicable         |
| PLN-02.10–.12, .14, .15, .17 (field states over all seven statuses, ability, confirmed notice)           | `field states by status`, `confirmed notice` | see server-coverage.md |
| PLN-02.16 (required marks)                                                                               | `required marks`                             | not applicable         |
| PLN-03.3–.9, .11, .12 (panel gating by status and ability, locked line, HSH wording)                     | `document panels`                            | see server-coverage.md |
| PLN-05.1, .10 (required-mark line, hidden after Planning)                                                | `required marks`                             | not applicable         |
| Next: Items two presses                                                                                  | `Next: Items two-press behaviour`            | not applicable         |
| Rejected change shown at its field                                                                       | `a rejected change shows at its field`       | not applicable         |
| Text commits on blur and keeps its draft                                                                 | `typing keeps what was typed`                | not applicable         |

## Not UI-tested, and why

- No component rendering tests: the repo has no DOM test environment. The tab has not been rendered in a browser here (the main agent mounts the routes).
- PLN-01.1, .2, .15, .19, .20, .23, .24, .25: server behaviour (defaults, list validation, quote template, duplicate, log entry, term defaults).
- PLN-02.1–.7, .20: server rejections at Confirm; Confirm is sourcing's and is not built.
- PLN-02.18: the Confirm window does not exist. The entry point is built: `?tab=plan&gaps=1` opens the Plan tab with its note showing and the cursor in the first missing field. Not tested (needs a mounted component).
- PLN-03.1, .2, .10: which panel a file belongs to is the server's (purpose on upload); the core's panel test covers the route.
- PLN-04.* and P2: pending, see Flags.
- PLN-05.2–.9: that each field and panel has a hint is rendering (an `InfoTooltip` on each label or card header); not covered by a logic test. Wording is the spec's, in `tender.plan.*` keys.
- Real-backend leg (C2): no CI tooling; recorded gap.

## API operations used

`tender(storeId, id)` with `confirmGaps`, `customFields`, `confirmedBy`, `confirmedDatetime`; `updateTender` (own documents `tenderPlan` and `updateTenderDetails` in `tenderPlan.graphql`); `customFields(filter: scope = tender)` for the category definition; the core's `TenderNode.documents`, `removeTenderDocumentVersion` and the upload route through `TenderDocumentsPanel`.

## Flags

- P2 Estimated Costs report is pending: it needs the line quantities (Items stage) and a registered TENDER report template, neither of which exists. The server's `tenderEstimatedCosts` query exists and is server-tested. No report template was built.
- The `tender` custom-field scope is added to `src/sections/custom-fields/scopes.ts` (and its test, plus the `label.custom-field-scope-tender` key) so a deployment can hide the Category field from the configuration screen. The Category lookup itself does not depend on it.
- Category renders only when the `tender_category` definition for scope `tender` is shown (VISIBLE or PROMINENT); it is a Combobox composed in the section (the shared `CustomFieldOptionSelect` takes no placeholder, hint or error).
- Hints on cards: `DetailCard` has no title-adjacent slot, so each card's info tooltip sits in its header-end `actions` slot, not beside the title.
- Term has no focus handle (`RadioGroup` takes none), so arriving with `?gaps=1` with Term as the first gap lists the note but does not move the cursor.
- The step count: the Plan step's flag note is `{n} to fix` (the stepper already prints the "Plan" label); the count includes the deadline-before-advertise gap. The spec says "number of missing details": whether the date-order gap counts is not stated.
- The locked line shows when the tender has been confirmed (`confirmedDatetime` set and status past Planning); a tender finalised from Planning never was, so it shows neither the line nor an upload area. The spec does not say which for that case.
- Notes (`TextArea`) commit on blur only; Enter inserts a newline.
- Datetime inputs emit a UTC instant (`...Z`), the shared field's contract; the server accepts it as an ISO string with an offset.
- Contract period parts are buffered and saved together when focus leaves the group of three; a rejected period (all zero) shows at the years field.
- `spec/PROGRESS.md` check still fails ("procurement/plan: build reads —"), a `spec/` edit left to the main agent.

## Decisions the spec should make

- Whether the date-order gap counts toward "n to fix".
- What a tender finalised straight from Planning shows in Documents for suppliers.
- Where a card's hint sits when the shared card has no title slot.
