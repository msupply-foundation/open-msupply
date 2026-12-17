+++
title = "RC merge chain"
weight = 30
sort_by = "weight"
template = "docs/section.html"

[extra]
source = "code"
+++

# RC merge chain

The release branches are chained by version: RC branches for older releases, then `main` (the latest release line), then any newer RC, then `develop`. For example, with `main` on 3.5.0:

`v2.21.17-RC → v3.0.0-RC → main → v3.6.0-RC → develop`

A fix goes into the oldest branch that needs it, and works its way down the chain on its own, one link at a time. A patch for the latest release merges straight into `main`. A person is only needed when Claude flags something it shouldn't decide, or CI stays red.

## The chain's order

- **RC branches** go by the version in their name, oldest first.
- **`main`** goes at the version in its `package.json`.
- **An RC on main's version line** (`v3.5.1-RC` beside `main` at 3.5.0) goes just before `main`. Patches for the latest release go straight into `main` now, so these RCs shouldn't be in use. If one still gets changes, the chain carries them into `main`, and Slack says so, so the branch can be cleaned up.
- **`develop`** is always last.

## main's version

`main` always carries the version its next release will have. Once a release is tagged (`v3.5.0`), the first change into `main` after it bumps the patch number in `package.json` (3.5.0 → 3.5.1). Later changes see 3.5.1, which isn't tagged yet, and leave it.

- **The chain's merge PRs into `main`** get the bump from the chain, after a merge without conflicts. After Claude resolves a conflict, the link runs again to add it. The gate won't merge a PR into `main` at a released version: it runs the link again instead.
- **A patch PR straight into `main`** has to bump the version itself. `main-version-check.yaml` fails the PR while its version is already tagged, and says which version to use.
- **Tagging `main` with the bare version** (`v3.5.1`) is the release.

## How a fix moves down the chain

1. **A PR is merged into an RC branch or `main`.** That push runs `rc-chain-trigger.yaml` on that branch, which runs the RC chain (`rc-chain.yaml`) from `develop` for the link from that branch.
2. **The RC chain** (`rc_chain.py integrate`) updates the link's merge PR (`merge-<branch>-to-<next>`), or opens it, and merges the next branch in. If that conflicts, or brings in a migration fragment that a site on a released version would skip (see [Migration fragments across versions](../../server/repository/migrations/across-versions/)), Claude does the merge instead (`rc-chain-claude.yaml`) with the [`pr-merge`](https://github.com/msupply-foundation/open-msupply-internal/blob/develop/.claude/skills/pr-merge/SKILL.md) skill's "Unattended (CI)" rules. A separate job then commits Claude's merge, posts its summary on the PR (labelling the PR held first if Claude flagged something), and pushes. When the conflict was with new commits from the branch rather than the next one, or the link goes into `main`, the link then runs again, to merge the next branch in on top or bump main's version.
3. **CI runs on the merge PR.** Each time a required check's workflow finishes, `rc-merge-gate.yaml` looks at the PR:
   - a required check is still running: it does nothing, and the next workflow to finish runs it again.
   - a check failed: Claude gets one go at fixing it, as a commit starting `Fix CI after merge (Claude)`.
   - a check failed again after Claude's fix, a check never ran, or a run didn't finish: the PR is held.
   - the PR conflicts with its base (the base moved on while CI ran): it runs the link again, which merges the base in. GitHub runs no CI at all on a PR that conflicts, so this only catches a base that moves during CI; a conflict left after Claude's merge is handled in step 2.
   - every check passed, and the PR changes anything in `server/repository/src/migrations/` and goes into `main` or an older RC: the PR is held for a person to merge by hand. Those versions are released, so a person checks the migrations, and any copies Claude added, before they reach sites.
   - every check passed otherwise: tmf-ci-bot merges it with a merge commit.
4. **That merge is a push to the next branch**, so step 1 runs again for the next link, until the fix reaches `develop`.

There's one open merge PR per link, and one run per link at a time. Each run merges the branch's latest commit, so fixes merged close together travel down the chain together. The PR body lists the source PRs it carries, and any commits pushed straight to the RC without a PR, such as a version bump. Nobody reviewed those, and the gate doesn't hold the link for them: they're listed so they're on record, and Slack is told when a link carrying them merges.

The stub is the only part that has to be on each RC branch and `main`; everything it starts runs from `develop`. New RCs are cut from `develop`, so they have it already, and the chain carries it into older ones' targets as it merges.

## Why the gate checks CI itself

tmf-ci-bot is a bypass actor on both branch rulesets: "Develop", which requires 5 checks, and "Main & RC branches", which requires an approval but no checks. It merges with `gh pr merge --admin`, which uses that bypass. Without `--admin`, `gh` refuses a PR the rulesets block before it asks GitHub. So its merges skip the rulesets' required checks and approvals, and the gate holds each merge to the checks `develop` requires (`REQUIRED_CHECKS` in `.github/rc-chain/rc_chain.py`), whichever branch it targets. Skipped checks count as passing.

So the gate only merges work that came from the chain itself:

- **Only merge PRs tmf-ci-bot opened.** A merge PR a person opens on the same branch name is left to them.
- **Only branches nobody else pushed to.** If anyone but tmf-ci-bot has pushed to the branch since it was created, the gate comments once to say it won't merge the PR, and leaves it for a person to merge. That person's commits haven't been reviewed, and the bot's merge would skip the approval the rulesets ask for. It does the same if it can't find the branch's creation in GitHub's push history, since it then can't tell who pushed.
- **Only into the branch the PR's name says**, which must be `develop`, `main` or an RC.
- **Claude can't push, or reach anything that can.** Claude's job has a read-only token and no stored git credentials, and the write token is never in it. Claude's work leaves that job only as data: the commit, as a git bundle, and its report. A separate job on a fresh runner checks out `develop`'s scripts and checks the commit is the one the chain expects: a merge of the right branch onto the PR's head, or one fix-up commit with the fixed prefix. It labels the PR first if Claude flagged anything, so CI on that commit can't let the gate merge it, then pushes.

## When a person is needed

The PR is labelled `rc-merge: held` and Slack is told when:

- Claude flags something blocking while resolving or fixing: behaviour neither side wrote, a fix from one side lost, sync intent it can't work out, a migration it can't carry across versions safely, or a pick it couldn't verify.
- Claude stops without a resolution.
- CI is still red after Claude's fix, or Claude found the failure isn't the merge's and changed nothing. Its reasons are in the comment.
- The PR changes migrations and goes into `main` or an older RC. A person merges it by hand: removing the label doesn't release it, because the gate holds it again.
- A required check never ran on the PR. A merge PR gets the workflows of the branch it merges into, and older RCs don't have every workflow `develop` requires: `v3.4.3-RC` has no `server-ci.yaml`, so a `v3.3.4-RC → v3.4.3-RC` link never gets `Server CI result`. Merge those links by hand.
- A required check's run didn't finish (cancelled or timed out). Re-run it.
- GitHub refused the gate's merge, and nothing had changed on the PR.

To release a hold:

- **If the PR is right as it is**, remove the label (unless it changes migrations: merge that one yourself). That releases everything on the branch, including any later Claude resolution that landed while it was held, so read the latest comments first. That re-runs the public mirror dry run, and the gate looks again when it finishes. To look again straight away: `gh workflow run rc-merge-gate.yaml --ref develop -f branch=merge-v3.4.3-RC-to-v3.5.0-RC`.
- **If it needs changes**, push them and merge it yourself. The gate never merges a branch a person pushed to.

Either way the merge carries the chain on to the next link.

Claude's follow-ups, things the team should know that don't need to stop the merge, go to Slack and the PR comment.

The PR comment always comes first. If Slack refuses a message (the bot isn't in the channel, say), the run logs a warning and carries on, so a Slack problem never stops Claude's work from being pushed.

## Settings

| | what it does |
|---|---|
| `RC_MERGE_TARGETS` (repository variable) | Which base branches the gate merges into: `all`, or a comma-separated list such as `develop,main`. Empty or unset, it only reports: it comments and tells Slack what it would merge. Setting it empty is the way to stop merges while something is fixed. |
| `SLACK_CI_BOT_TOKEN` (organisation secret) | Bot token of the TMF CI Bot Slack app, which the chain posts as. It only needs the `chat:write` scope, and can only post in channels it's been invited to. |
| `SLACK_RC_CHAIN_CHANNEL` (repository variable) | The id of the channel the chain posts to (in the channel's details, starting with `C`). Invite the bot there with `/invite @TMF CI Bot`. Without this or the token, messages are only printed in the run's log. |
| `rc-merge: held` (label) | Stops the gate merging the PR. |

## Running it by hand

Nothing retries a failed run: its link waits until the next PR merges into that branch. Slack is told when an RC chain or gate run fails, and the message gives the commands below.

Sweep every link, for example after a run failed or a new RC branch was cut. It starts one run per link:

```bash
gh workflow run rc-chain.yaml --ref develop
```

One link, or a dry run that pushes nothing and touches no PRs:

```bash
gh workflow run rc-chain.yaml --ref develop -f source=v3.4.3-RC -f dry_run=true
```

It runs locally too, in a scratch clone with `gh` logged in: `python3 .github/rc-chain/rc_chain.py integrate --repo msupply-foundation/open-msupply-internal --source v3.4.3-RC --dry-run`.

Everything the chain does is in `.github/rc-chain/` (`rc_chain.py` and two small git scripts) and tested with `python3 -m unittest discover -s .github/rc-chain`.

Don't try the chain out with throwaway `v0.0.x-RC` branches: they'd sort to the front of the real chain and merge into real RCs.
