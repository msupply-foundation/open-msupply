+++
title = "GitHub Actions"
weight = 80
sort_by = "weight"
template = "docs/section.html"

[extra]
source = "docs"
+++

# GitHub Actions

Documentation for our GitHub Actions workflows. See also:

- [Nightly Automated Builds](@/github-actions/nightly-builds/_index.md)
- [Client Code Checks](@/github-actions/client-code-checks/_index.md)
- [RC merge chain](@/github-actions/rc-integration/_index.md) — how a fix merged into an RC reaches `develop` on its own
- [Self-hosted Linux runner setup](@/github-actions/self-hosted-runners/_index.md) — the Linux build/deploy lanes and the deploy box
- [Docker](@/docker/_index.md) — the image build, releases and deployments

## Self Hosted Runner

We have a self hosted runner for github actions.

For TMF Staff the login details should be in Bitwarden.

To debug, start with this doc from github.
https://docs.github.com/en/actions/hosting-your-own-runners/managing-self-hosted-runners/monitoring-and-troubleshooting-self-hosted-runners?platform=mac

The runner is installed in `~/actions-runner/` which is consistent with the docs.

To find the latest log file you can run `ls -r ~/actions-runner/_diag | tail -1`

To see the end of that log file use `tail ~/actions-runner/_diag/FILENAME_FROM_COMMAND_ABOVE`

### Lanes

The mac mini runs several runner instances ("lanes"), each taking one job at a time. Its jobs are mostly short PR checks - the front end check (`frontend-check-test.yaml`, whose check-and-build job and accessibility scan run side by side) and the React client checks - plus the long builds: the Android APK, the mac demo, the server build and the plugin bundles (`publish-bundles.yaml`).

As on the [Linux box](self-hosted-runners/#lanes), each lane carries exactly one role, and every mac job asks for one:

| label | lanes | what runs there |
|---|---|---|
| `check` | most of them | the PR checks: the front end check and its accessibility scan, the React client tests and code checks, and the weekly cache clean |
| `build` | one | the long builds: the Android APK, the mac demo, the server build and the plugin bundles |
| `light` | one | jobs of a few seconds, shared with the Linux box's light lanes (they ask for `[self-hosted, light]`, no OS) - see the [runbook](self-hosted-runners/#lanes) |

So however many long builds land at once, they hold the one build lane and never a lane a PR check waits on (a check once queued for 165 minutes behind builds), and a few-second job never waits behind either. A light job takes whichever machine's light lane is free, so every PR's required checks keep running while either machine is down. A new mac job asks for the role it belongs to; one asking for plain `[self-hosted, macOS]` would take any lane and undo all this.

To give an existing lane a role without re-registering it, find its id with `gh api repos/msupply-foundation/open-msupply-internal/actions/runners -q '.runners[]|[.id,.name]|@tsv'`, then `gh api -X POST repos/msupply-foundation/open-msupply-internal/actions/runners/<id>/labels -f 'labels[]=check'` (or `build`). Add it before a workflow that asks for it merges: a label no lane carries makes its jobs queue for ever.

Each lane keeps Node 24 in its own tool cache (`actions/setup-node`), `.github/scripts/frontend-check-setup.sh` installs pnpm there once per version, and pnpm's store and Playwright's browsers stay on the mac between jobs. The front end check's "behaviour anchors" step needs `python3`, which the Xcode Command Line Tools provide.

To add a lane, register another runner instance in its own directory with its role (`check`, `build` or `light`), then install it as a service:

```bash
lane=2; role=check
mkdir -p ~/actions-runner-$lane && cd ~/actions-runner-$lane
# Download and unpack the runner as GitHub's "New self-hosted runner" page shows, then:
TOKEN=$(gh api -X POST repos/msupply-foundation/open-msupply-internal/actions/runners/registration-token -q .token)
./config.sh --unattended --url https://github.com/msupply-foundation/open-msupply-internal \
  --token "$TOKEN" --name "tmfmacmini-$lane" --labels self-hosted,macOS,$role
./svc.sh install && ./svc.sh start
```

The front end check leaves its caches on the mac between jobs: pnpm's store, Playwright's browsers and the bundle-size check's base measurements (`~/.cache/oms-ci/bundle-size/`). `frontend-cache-clean.yaml` trims them every Sunday: it prunes the store, keeps only the newest Playwright browser of each kind, and deletes base measurements older than 30 days. If a front end job is running at the time it skips that week. Run it by hand with `gh workflow run frontend-cache-clean.yaml`.

## Testing a workflow before it is merged

A `workflow_dispatch` workflow can be run from a branch, with the branch's own version of the workflow file, before it is merged anywhere:

```bash
gh workflow run <file>.yaml --ref <branch> -f name=value
```

Two different refs are in play, which is the part that catches people out: `--ref` selects **which workflow code runs** (including any `uses: ./.github/workflows/...` it calls, which resolve at that same ref), while a workflow's own inputs may separately name **what it should act on**. GitHub reads the inputs, their defaults and their `choice` lists from the file at `--ref`, so the form you get is the branch's form, not the default branch's.

The catch is that this only works once the workflow holds an id in the repository's Actions registry, and an id is assigned the first time a run is created from *any* ref. So:

| the workflow has | dispatchable from a branch? |
|---|---|
| `push`, `pull_request` or tag triggers | yes — those fire from the branch itself and assign the id as a side effect |
| already merged to `develop` | yes |
| only `workflow_dispatch` | **no** — 404s until it has run once |
| only `workflow_dispatch` and `schedule` | **no** — `schedule` fires solely on the default branch, so it can never self-register |

To register one in the last two cases without merging it, add a branch-scoped `push` trigger and guard the entry job so that run does nothing:

```yaml
on:
  push:
    branches: [my-branch]   # TEMP
  workflow_dispatch:

jobs:
  plan:
    if: github.event_name != 'push'   # TEMP
```

Pushing that creates one run, which skips every job — no runner time, no side effects — and the workflow is dispatchable from then on. Dispatched runs are unaffected, because `github.event_name` is `workflow_dispatch` and the guard passes. Remove both lines before merging.

Note that the "Run workflow" button in the Actions tab is a separate matter: that genuinely requires the file to be on the default branch, so expect to use the CLI until then.
