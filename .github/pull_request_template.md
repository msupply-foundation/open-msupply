# 👩🏻‍💻 What does this PR do?

Fixes #

## High level Description

<!-- Explain the changes you made and importantly why -->
<!-- AI AGENTS should NEVER fill in this section. High level description should always be written by a human -->

_Author to complete._

## 📸 Screenshots

<!-- Mandatory for all PRs introducing new UI, including new components, and new functionality -->
<!-- Include all expected breakpoints if relevant e.g. How does it look on tablet, vs desktop? -->

<!-- Please include links to videos/demos of new functionality if possible -->
<!-- AI AGENTS: replace the line below with before and after screenshots of any visible change (the github-images skill says how to attach them) -->

_Author to attach._

## 🗺️ Diagrams and reviewer aids

<!-- Anything that helps a reviewer follow the change faster than reading the diff, beyond screenshots. Leave the line below if none of it applies. -->
<!-- AI AGENTS: add a mermaid diagram when the change adds or reworks a flow, sync path or state machine; otherwise leave the line below -->
<!-- e.g. a mermaid flowchart or sequence diagram (GitHub renders ```mermaid fences) for a new flow, sync path, workflow or state machine -->
<!-- e.g. a before/after data model or table relationship, a "what triggers what" overview, or a suggested file reading order -->
<!-- Reference example: https://github.com/msupply-foundation/open-msupply-internal/pull/3186 (chain, per-link flow and trigger diagrams) -->

_None needed._

## 💌 Any notes for the reviewer?

<!--
Do you have any specific questions for the reviewer?
Is there a high risk/complicated change they should focus on?
Any general areas of the codebase touched? any side effects caused?
Anything half cooked but going to be finished off in a different PR?
-->

## Detailed Description

<!-- More detailed description if required, this is where AI AGENTS should add a more detailed description of changes -->

# 🧪 Testing

## 🛠️ Testing Setup Steps/Dependencies

<!-- Document any setup steps or configuration that are required to correctly test this -->

- _(e.g.)_ This bug only triggered when Skip Status on Inbound Shipments excluded Picked
- _(e.g.)_ Requires a remote site running a non-sync v7 version such as 2.21.0 as well as a SEPARATE remote site running this PR.

## 🤖 Automated Testing

<!-- What did you do to verify this works? -->

- _(e.g.)_ Added unit tests covering the issued-quantity calculation in the requisition service
- _(e.g.)_ AI Driven exploratory testing was run over the Requisitions and Inbound Shipments, including checking for ledger discrepancies
- _(e.g.)_ Used playwright to verify that the new field is visible at all appropriate screen sizes

## 🧑‍🔬 Human Testing Completed

<!-- What did you do to verify this works? -->
<!-- AI AGENTS should NEVER fill in this section. A human should always document their own testing steps. -->

_Author to complete._

- _(e.g.)_ Set up a Central Sync server with 1 Legacy Desktop remote site and 1 OMS remote site running this PR (sample datafile: _google drive link_)
- _(e.g.)_ Opened a requisition, added some lines, and made a couple of invoices supplying some of those lines
- _(e.g.)_ Confirmed the "Issued" column showed the sum of the amounts already issued in invoices for the requisition

## ❓ Testing Requests / known testing gaps

<!-- If applicable -->

- _(e.g.)_ I didn't test sync to older versions of open-mSupply, would be good if we QA could run a backwards compatibility check
- _(e.g.)_ I didn't test on android, as I don't expect it to be impacted by this change

# 📃 Documentation

<!--
Tick one. A change users can see or do differently needs the user docs updated in msupply_docs:
open a draft docs PR against `staging` (`/update-user-docs` can draft it) and label this PR `docs: external`.
Product reviews, finishes and merges the docs PR. See docs/content/process/documentation.
-->

- [ ] **Docs PR:** <!-- link to the msupply_docs PR -->
- [ ] **Part of an epic**, docs covered there: <!-- link the epic, or the docs PR that will cover it -->
- [ ] **No user docs needed**: nothing a user sees or does changes
