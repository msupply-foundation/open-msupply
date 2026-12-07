+++
title = "RC merge chain"
weight = 30
sort_by = "weight"
template = "docs/section.html"

[extra]
source = "code"
+++

# RC merge chain

RC branches are chained by version: each merges into the next newer RC, and the newest merges into `develop` (`v3.4.3-RC → v3.5.0-RC → develop`). A fix merged into an RC works its way down the chain on its own, one link at a time. A person is only needed when Claude flags something it shouldn't decide, or CI stays red.

## How a fix moves down the chain

1. **A PR is merged into an RC branch.** That push runs `rc-chain-trigger.yaml` on the RC, which dispatches `integrate-rc-to-develop.yaml` on `develop` with `source` set to that RC.
2. **RC Integration** updates the link's merge PR (`merge-<rc>-to-<next>`), or opens it, and merges the next branch in. If that conflicts, Claude resolves it with the [`pr-merge`](https://github.com/msupply-foundation/open-msupply-internal/blob/develop/.claude/skills/pr-merge/SKILL.md) skill's "Unattended (CI)" rules, pushes, and the workflow posts Claude's summary on the PR.
3. **CI runs on the merge PR.** Each time a required check's workflow finishes, `rc-merge-gate.yaml` looks at the PR:
   - a required check is still running: it does nothing, and the next workflow to finish runs it again.
   - a check failed: Claude gets one go at fixing it, as a commit starting `Fix CI after merge (Claude)`.
   - a check failed again after Claude's fix: the PR is held.
   - every check passed: tmf-ci-bot merges it with a merge commit.
4. **That merge is a push to the next RC**, so step 1 runs again for the next link, until the fix reaches `develop`.

There's one open merge PR per link. Each run merges the RC's latest commit, so fixes merged close together travel down the chain together. The PR body lists the source PRs it carries.

The stub is the only part that has to be on each RC branch; everything it starts runs from `develop`. New RCs are cut from `develop`, so they have it already.

## Why the gate checks CI itself

tmf-ci-bot is a bypass actor on both rulesets, "Protect Main and Develop" and "RC branches". Its merges skip their required checks and approvals, so the gate holds each merge to the checks `develop` requires (`REQUIRED_CHECKS` in `.github/rc-chain/rc_chain.py`), whichever branch it targets. Skipped checks count as passing.

The gate only acts on merge PRs that tmf-ci-bot opened. A merge PR a person opens on the same branch name is left to them.

## When a person is needed

The PR is labelled `rc-merge: held` and Slack is told when:

- Claude flags something blocking while resolving or fixing: behaviour neither side wrote, a fix from one side lost, sync intent it can't work out, a migration it can't carry across versions safely, or a pick it couldn't verify.
- Claude stops without pushing.
- CI is still red after Claude's fix.

To release a hold, fix the branch if it needs it and remove the label, then run the gate for the branch:

```bash
gh workflow run rc-merge-gate.yaml --ref develop -f branch=merge-v3.4.3-RC-to-v3.5.0-RC
```

Or merge the PR yourself. Either way the merge carries the chain on to the next link.

Claude's follow-ups, things the team should know that don't need to stop the merge, go to Slack and the PR comment.

## Settings

| | what it does |
|---|---|
| `RC_MERGE_GATE_MODE` (repository variable) | `report` (the default): comment and tell Slack what the gate would merge, without merging. `merge`: merge for real. |
| `RC_MERGE_TARGETS` (repository variable) | Which base branches the gate merges into: `develop` (the default), a comma-separated list, or `all`. |
| `SLACK_RC_CHAIN_WEBHOOK_URL` (secret) | Incoming webhook for the chain's channel. Without it, messages are only printed in the run's log. |
| `rc-merge: held` (label) | Stops the gate merging the PR. |

## Running it by hand

Sweep every link, for example after a run failed or a new RC branch was cut:

```bash
gh workflow run integrate-rc-to-develop.yaml --ref develop
```

One link, or a dry run that pushes nothing and touches no PRs:

```bash
gh workflow run integrate-rc-to-develop.yaml --ref develop -f source=v3.4.3-RC -f dry_run=true
```

The script runs locally too, in a scratch clone: `DRY_RUN=1 SOURCE_RC=v3.4.3-RC bash .github/scripts/integrate-rc-to-develop.sh`.

The gate's decisions and messages are tested with `python3 -m unittest discover -s .github/rc-chain`.

Don't try the chain out with throwaway `v0.0.x-RC` branches: they'd sort to the front of the real chain and merge into real RCs.
