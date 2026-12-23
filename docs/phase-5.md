# Phase 5 — The Autonomous Reliability Control Room

The control room reads Phase 4 campaigns either through a local API or as a [single static recording](#recorded-demo). It does not start or resume experiments, invoke agents or models, generate code, publish candidates, grant approval or merge changes.

## Launch from Windows PowerShell

Use Node 24. In a fresh checkout, install the framework once with `npm.cmd ci`. From the repository root:

```powershell
npm.cmd run dashboard
```

Wait for the read-only server message and open **[http://127.0.0.1:4173](http://127.0.0.1:4173)**. Use that exact host, not a LAN address. Stop with Ctrl+C. First launch uses `npm ci` inside `dashboard/` if Vite or Zod isn't installed there, so allow registry access for installation. Dependencies, fonts, icons and the Vite production build are local afterwards. If the dashboard lockfile changes, run `npm.cmd --prefix dashboard ci` before relaunching. If the port is occupied, set `$env:DEJAVU_DASHBOARD_PORT = '4175'` in the current PowerShell session before launch and use the printed loopback address. This changes only the port, not the host. Remove the override with `Remove-Item Env:DEJAVU_DASHBOARD_PORT` afterwards.

A fresh clone contains **no private campaigns**. The empty screen is intentional. Use this on the host that has the original `runs/` tree, including `runs/autonomous/` for optional historical evidence. No `.env`, Cloud token, Ollama service or Tirion session is needed to browse. Do not publish, tunnel or share the server: local users can see the sanitized views and validated code insertions.

## Exploring the evidence

- **Overview:** choose a campaign by its abbreviated UUID. Copy the full identifier from the heading. The chart counts cumulative database observations; candidate checks are a subset, not an additional total. Switch between UTC time and sequence number; select a plotted point to replay it. The impact comparison sums absolute differences between observed and expected net payments per fixture. Missing ledgers are not zero. Values are simulated INR, not real charges or savings.
- **Agent Observatory:** select Scout, Echo, Mender or Skeptic. Activity comes from the Omega workflow's recorded events. Paired step times cover recorded starts to checkpoints and can include waits. Recovery and detected gaps break the pairing. No model dialogue or live process state is inferred.
- **Incidents:** search fingerprints, workflow IDs, scenarios, seeds or invariant names and filter by scenario. Each occurrence shows its baseline, expected values, last matching candidate observation, scenario inputs and a copyable reproduction command. Copying never executes a command. Distinct defects use incident fingerprints, not the number of failed checks.
- **Repair Lab:** select a recorded review and scenario. Comparisons match the workflow, recorded inputs and candidate revision. Only independently reproduced structured additions for `sample-app/store.ts` are shown; missing, legacy or mismatched proposals have no diff. An omitted reason means the original diagnostic wasn't safe to show. The separate **False Fix Detector** reads Phase 3 host run `8b814f47-a0a9-4152-975b-d2615218c69a`, attempt 2. It requires recorded passes for SC-001–007, SC-008 rejection, unchanged ledger and evidence of cross-customer booking disclosure. Compare HTTP 201 with the later HTTP 409 error-only response, eight passing checks and 130 historical regression tests from `adccf3cc-e643-43ef-aee8-a4ce1184177d`. These are separate Phase 3 receipts, not new attempts from the selected campaign. Missing receipts are labeled unavailable.
- **Evidence Replay:** use play, pause, the event slider, previous/next, event rows and 1×–120× playback. Timing follows recorded UTC differences; the slider indexes individual events. At higher speeds several events can pass in one frame. Pause and step to inspect each. Highlighting indicates the recorded event's agent, not current execution.
- **Morning Report:** print through the browser or export a JSON summary with sanitized verdicts and timings. Exports do not include patch lines or full events. Use **Print / Save PDF** and select the browser's PDF destination. The old ledger did not record the command name. The two documented smoke UUIDs are labeled explicitly; other targets of at most an hour are “Short run”. “Overnight · UTC” requires completion, at least six hours of measured runtime, completed work, no flagged gaps or recoveries and a UTC date crossing from 18:00 or later to before noon. Other sessions remain “Campaign”. These labels do not certify human absence.
- **Quality Gates:** the Phase 4 release panel is a historical receipt for `fb02ce6edf1987f4ca64977d691bc705f43ef83a`, project `SANDHIYAPRIYADHARSHINI_DEJA-VU`, main analysis `1d6bcbbb-ac82-4461-aa2a-5ed5807b2f61` (passed). It is not a live API call or a gate for Phase 5. The selected campaign's own framework observation is separate. Local candidate acceptance, tests and typecheck do not grant remote candidate approval or human consent. Merge remains blocked.

## Data and isolation

`dashboard/server/` serves built assets and two same-origin GET routes: `/api/campaigns` and `/api/campaigns/<uuid>`. It binds only to IPv4 loopback, checks the host and browser origin, and has no write endpoints, static repository serving, database access, shell execution or remote provider calls. The adapter constructs an allowlisted projection rather than passing through files, raw errors, model input, HTTP bodies, customer identities or logs. Reproduction commands are rebuilt from validated contract inputs, not returned from arbitrary strings.

The reader enumerates UUID directories and checks the canonical paths and file types. It reads `state.json` and verifies the event sequence and SHA-256 chain up to that saved head, ignoring a later unfinished append. This detects inconsistencies, not malicious replacement of both the ledger and state. A missing, malformed, oversized or incompatible snapshot is withheld; the UI retains a prior readable snapshot with a warning when available. Ledger input is bounded to 100 MiB per campaign and 1 MiB per event. The dashboard never calls the campaign report writer or acquires a driver lock.

The newest readable campaign opens initially. Discovery polls at 30 seconds for closed sessions and 8 seconds for a selected running or pending snapshot; the current selection is kept. Refresh manually with the header button. A recorded running state is not a heartbeat. After 90 seconds without a checkpoint the UI warns, since synchronous verification can also cause long quiet intervals. Discovery does not launch campaigns.

React, Recharts, Lucide, Vite, CSS, tests and the dashboard lockfile live under `dashboard/`. Root dashboard scripts launch the viewer or explicit offline exporters; none runs in the autonomous workflow. The existing root TypeScript and Vitest include lists, sample app, Omega execution and Skeptic verification snapshot are unchanged.

## Recorded demo

Use the original host, Node 24 and PowerShell from the repository root. A fresh checkout needs `npm.cmd ci` and `npm.cmd --prefix dashboard ci` before exporting. A submission JSONL file cannot reconstruct private campaign evidence.

```powershell
$id = '926f7113-06f3-49c2-bc52-79e27ca4a224'
npm.cmd run demo:export -- $id
npm.cmd run demo:build
npm.cmd run demo:preview
```

Stop at the first error. Confirm the UUID and event count in **both** successful outputs; a failed command may leave the previous selection or build on disk. Open [the preview](http://127.0.0.1:4174) and check **Recorded evidence**. Stop with Ctrl+C. The API server does not need to be running. For a new closed campaign, change only `$id`, repeat export and build, then restart preview. Do not reuse a stale bundle or edit its JSON.

The exporter verifies the original ledger against its state, projects known fields and validates a strict nested schema. It accepts closed `completed`, `stopped` or `review` snapshots, not ongoing runs. It keeps normalized metrics, timestamps, workflow references, incident fingerprints, numeric scenario inputs, validated reproduction commands, digests, verdicts and bounded historical comparisons. It strips **all code**, prompts, arbitrary diagnostics, customer data, paths, raw logs and model output. A `patch` field is a SHA-256 identifier, never patch text. The optional SC-008 comparison is read separately from the two verified historical workflows above.

`dashboard/recording/selection.json` is an ignored staging file. The build revalidates its schema and checksum before emitting `dashboard/demo-dist/`: only `index.html`, `evidence.json`, bundled JS, CSS and fonts. The browser fetches the same-origin recording once without credentials or API fallback. No discovery, refresh polling, remote fonts, Ollama, Omega, Tirion or other backend is needed. Hash navigation keeps the seven views on a single static page.

**Presentation path:** Overview → Agent Observatory → Incidents → Repair Lab → Evidence Replay → Morning Report → Quality Gates. On the overnight recording, follow the Scout → Echo → Mender → Skeptic handoffs, compare the two historical SC-008 responses, then jump from event #1 to the first incident (#44) and verdict (#58). Jumps appear only for recorded markers and wrap to the first match. Handoffs follow recorded agent starts within a workflow and reset on a gap or recovery. Expand the single candidate digest to see all 200 independent reviews. No replay action starts work.

## Submission evidence

The [overnight receipt](../runs/submission/campaign-926f7113-06f3-49c2-bc52-79e27ca4a224.evidence.jsonl) contains **12,800 lines**: a header, all 12,798 timestamped events in order and a closing summary. The 600 handoffs reflect transitions between consecutive recorded agent starts within a workflow. The entire LF-terminated file has SHA-256 `1e45085bbcffebd2ce5a983a00518eabc6465522b114586ab028d7d35b96f484`. A fresh checkout can verify this without private evidence:

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath 'runs\submission\campaign-926f7113-06f3-49c2-bc52-79e27ca4a224.evidence.jsonl'
```

On the original host, the audit recomputed the private chain and compared its final state with the saved head, checked all 2,400 checkpoints against 200 Omega journals and matched all 4,792 observations to their booking databases. Each of the 200 review receipts matched its regression results and the same candidate digest. The five quiet intervals ended at events #57, #121, #4921, #11705 and #12153; the longest lasted 108.041 seconds. All five had `observed` continuity in the private ledger. The public log preserves durations and gap flags, not the private databases or model data.

To export a **different completed campaign** on its host, use its actual campaign UUID, not an Omega workflow ID. Review the [host timing and continuity definitions](phase-4.md#evidence-and-resources) and compare the original summary, status, UTC range and event count. A stopped run or review state is not a successful completion.

```powershell
$id = Read-Host 'Closed campaign UUID'
npm.cmd run campaign:status -- $id
npm.cmd run submission:export -- $id
$file = "runs\submission\campaign-$id.evidence.jsonl"
Get-FileHash -Algorithm SHA256 -LiteralPath $file
git status --short --untracked-files=all -- runs/
```

This command is independent of the demo selection. It creates one LF-terminated file, accepts an identical existing receipt and refuses to replace different bytes. Investigate conflicts or partial writes privately; never edit the receipt into a pass. Only the exact lowercase `campaign-<UUIDv4>.evidence.jsonl` filename pattern in `runs/submission/` is eligible for Git. Filename filtering is **not** content review. Do not force-add anything or stage `runs/` wholesale.

- The header records the source head, count, target and start UTC. Each following event preserves its original sequence, workflow, timestamp, interval, mode, gap marker, applicable checkpoint/recovery, handoff, scenario, decision or regression counts and outcome. The summary includes finish UTC, measured processing and waiting, offline/unobserved time, gaps, work totals, simulated paise, human decisions and the merge block.
- Verify `sourceEvents + 2` lines. Starting with `previous` equal to the empty string, check each line's `previous` against the prior `hash`. Remove only `hash` and compute `sha256:` plus the lowercase SHA-256 of UTF-8 `JSON.stringify` in original property order, without a newline. Compare the whole-file digest with the export output. The public chain is **separate** from the private source head. These checks detect changes against a trusted reference, not a rewrite of both evidence and hashes.
- The initial receipt is **smoke evidence only**: 319 events, 321 lines, 744.027 seconds of processing plus waiting, 0.011 seconds offline/unobserved and no recovery. Never sum different sessions or count downtime as work. Inspect all quiet periods, gaps, interruptions and human interventions before describing continuity. Neither a seven-hour target nor six cumulative hours establishes six consecutive unattended hours.

## Pull-the-plug demonstration

**Recorded result, separate from the overnight run.** Advisory workflow `860d2b4d-8125-478f-9b89-43b43231580e` ran on 2026-12-22 from 18:06:31.507 to 18:08:08.854 UTC. The drill receipt recorded `SIGKILL`, distinct worker and successor process IDs, `preserved: true` and `before = replayed = 5`. The original worker checkpointed Scout, SC-008, SC-001, SC-002 and SC-003. The successor logged the replay, continued with SC-004 and completed Echo. The event log and SQLite journal agree on 12 unique successful activities. The recorded `BLOCKED` outcome describes the advisory repair, not failed recovery. The private receipts and journal are not part of the public demo.

**To reproduce in a new advisory workflow**, record separately, outside any campaign, on the configured Node 24 host with the same local Gemma route and Ollama ready. Use the [advisory drill](phase-3.md#advisory-mode-and-checks), not `autonomous:host`, `campaign:stop`, the booking server crash alone or a physical power cut. It starts real advisory work but does not enable repair generation.

1. Start a continuous screen recording of a clean terminal, with notifications and private paths hidden. Show UTC and the revision. Do not display environment variables, model output, database contents or raw logs.
2. Run the following **only when approved for the demonstration**. The drill prints a new workflow UUID and the `echo-SC-003` boundary. The parent kills its own worker after the committed checkpoint, then resumes the same workflow using the original Omega SQLite journal.

```powershell
[DateTime]::UtcNow.ToString('o')
git rev-parse HEAD
npm.cmd run autonomous:drill
$drillExit = $LASTEXITCODE
[DateTime]::UtcNow.ToString('o')
$drillExit
```

3. Capture the final receipt and exit status. Require exit 0, the same run ID, different killed/resumed PIDs, `preserved: true` and `before == replayed` with the committed step present. Privately check `runs/autonomous/<run-id>/drill.json` and the timestamped `events.jsonl`: each earlier successful checkpoint occurs once under the original PID, and the resumed PID completes Echo. Preserve the original journal and receipts privately. Missing proof or an error is not a successful recovery. A `BLOCKED` repair can coexist with successful recovery.
4. End the recording. Review every frame and publish only a sanitized clip and measured details after approval. Do not splice the drill into a campaign receipt, claim an actual power failure or infer exactly-once external effects.

## Publication checklist

1. Run the checks below and `git diff --check`. Verify the baseline revision and unchanged private evidence. Review the explicit Git file list, including new files, for secrets and generated output. Keep raw runs, selections, builds and private drill records ignored.
2. Review the actual overnight receipt and separate recovery clip. Check the selected recording against the overnight UUID and 12,798-event count; do not substitute the smoke recording. Inspect all seven pages, recorded markers, keyboard focus, small screens, print preview, simulated currency labels and blocked candidate approval.
3. For a **future approved Vercel preview**, build locally. Prepare an empty, separate upload directory containing only `dashboard/vercel.json`, `dashboard/.vercelignore` and the reviewed `dashboard/demo-dist/` folder, retaining the `demo-dist` name. Do not connect the repository root or upload the working checkout. The ignored recording is not available to a Git-based remote build.
4. Use that directory as the Vercel project root, framework **Other**, install/build commands disabled and output `demo-dist` as configured. No environment variables, functions or backend. From that directory an authorized operator can run `vercel` for a preview. Check the file list, headers, fresh load and all seven views with the local services off. Network activity should be same-origin assets and `evidence.json` only. Do not promote until independently reviewed.
5. Obtain publication approval and a fresh SonarQube result for the actual framework revision. No framework result authorizes the generated repair: it still needs its own exact-commit remote analysis and human decision.

## Verification

```powershell
npm.cmd --prefix dashboard run typecheck
npm.cmd --prefix dashboard test
npm.cmd --prefix dashboard run build
npm.cmd run typecheck
npm.cmd run build
npm.cmd test
```

The dashboard tests cover read-only HTTP, malformed and incomplete inputs, sanitization, empty views, timing and recovery. The public-mode tests check nested allowlists, rejection of unsafe data and active runs, recorded-only loading, handoffs, recovery and submission hash links. The private integration checks run only when campaign `7becbf77-abd5-499c-8e12-0b26f7601076` exists. Its 319 events yield 5 workflows, 112 scenarios (72 candidate checks), 40 configurations, 875 test executions, 5 reuses of 1 locally verified patch, no recorded regressions, integration failures or gaps, and simulated discrepancies of ₹29,000 versus ₹0. This was a short host smoke, not an overnight campaign. See [the measured breakdown](phase-4.md#measured-host-smoke).
