# Phase 4 — unattended reliability campaign

Team Sanshar · DÉJÀ VU · **The Morning After**

This is a foreground Node 24 command, not a service. Use ordinary Windows PowerShell 5.1 in the checkout, on AC power with automatic sleep disabled. Keep one checkout, the baseline and the model configuration unchanged. Install with `npm.cmd ci`. Start Ollama locally (port 11434), check `ollama list`, set `DEJAVU_MODEL=ollama:gemma4:e4b-it-q4_K_M` in `.env` and install Tirion in the [trusted host location](../README.md#integration-boundaries). Do not enable nested generation. Keep raw `runs/` data private. The only publication exception is an individually reviewed [sanitized submission receipt](phase-5.md#submission-evidence). The campaign itself requires no dashboard or paid route. The optional [Phase 5 viewer](phase-5.md) reads existing evidence separately.

## Measured host smoke

Campaign `7becbf77-abd5-499c-8e12-0b26f7601076` ran from **2026-12-22 12:50:57.336 UTC** to **13:03:21.374 UTC**. The 10-minute target was checked at workflow boundaries: the fifth investigation finished at **12 min 24.038 s** wall time. The ledger accounts for 743.355 s processing, 0.672 s waiting and 0.011 s offline or unobserved. There were no recoveries or flagged inactivity gaps. This is a short smoke result only.

| Measurement | Verified result |
|---|---|
| Omega | 5 completed workflows, 60 successful activity checkpoints |
| Direct scenario executions | 112 distinct booking fixtures: 40 baseline and 72 candidate |
| Unique inputs | 40 scenario/seed/parameter combinations: 8 controls and 32 variations |
| Regression suite | 875 passing test executions (5 × 175), all five typechecks passed |
| Repair memory | 1 distinct defect, 5 reuses of the same patch, 1 distinct locally verified repair |
| New generation attempts / rejections | 0 / 0 |
| Regressions / integration failures / inactivity gaps | 0 / 0 / 0 |
| Simulated absolute net payment discrepancies | Baseline 2,900,000 paise (₹29,000); candidate 0 paise (₹0) |

Scout used local Gemma. Echo ran the eight controls and four batches of eight variations. Skeptic reran all eight controls on **each** workflow, including SC-008, plus the 32 varied inputs. Repeated controls explain why 112 executions represent only 40 configurations. The monetary totals sum absolute differences between observed and expected net payments per fixture. They are not real charges, savings or 40 independent defects.

The audit checked the 319-event chain against the saved state, recomputed the summary, matched the booking observations to SQLite and revalidated each historical proposal reference and regression receipt. All five verdicts concern the **same** candidate from Phase 3 run `adccf3cc-e643-43ef-aee8-a4ce1184177d`, not five different repairs. The framework gate observed during the smoke belonged to `adae24490d59440b5965895d4ca2b64e14727a8f`, not the later Phase 4 publication or the candidate. The candidate remains `ACCEPTED_LOCALLY`, without a remote analysis or human approval. All underlying run data and the patch stay private.

## Host procedure

```powershell
npm.cmd run campaign:preflight
```

Checks Node, Omega packages, host boundary, pinned sample and model, local Ollama tags, trusted Tirion executable, directory permissions, SQLite writes and exclusive ownership, unfinished IDs and free disk. An optional SonarQube failure is reported separately and does not fail readiness. A failed host, configuration or disk check needs attention before starting. The probe does not prove there is enough GPU/RAM to load Gemma or that Tirion will produce a valid proposal.

Short **real** smoke, ten minutes by default (positive `--minutes` up to 60):

```powershell
npm.cmd run campaign:smoke -- --minutes 10
```

This is not an offline dry run. Allow the in-progress investigation to finish. Check for a Scout model result, actual Echo ledgers, an incident, Mender's reuse or generation receipt, Skeptic's independent checks, and the final report. A missing historical candidate can cause a genuine Tirion generation; a verified existing one should trigger reuse, **not** another model-generated patch. Do not mistake a closed campaign for a successful repair. Inspect integration failures and human decisions.

For a separate overnight run (default 7, positive `--hours` up to 24):

```powershell
npm.cmd run campaign:start -- --hours 7
```

In a second PowerShell window use the printed UUID, not a booking or Omega UUID:

```powershell
$id = Read-Host 'Campaign UUID'
npm.cmd run campaign:status -- $id
Get-Content -LiteralPath "runs\campaigns\$id\events.jsonl" -Tail 5 -Wait
```

Ctrl+C stops the **tail** in that window. Status includes the last event time, age, sequence, lock state, run UUID, iterations and measured durations. `running` with an unlocked owner indicates interruption, not ongoing work. `busy or unavailable` can also indicate a database error. Use the following commands individually as needed:

```powershell
npm.cmd run campaign:report -- $id
npm.cmd run campaign:stop -- $id
npm.cmd run campaign:resume -- $id
```

Report regenerates a point-in-time projection; a running report has no finish time. Stop requests graceful shutdown after the current bounded investigation; allow several minutes for full regression checks and repairs. A graceful stop closes the campaign. Resume is for **actual interruption**, not a completed/stopped campaign. After killing a driver, check for still-exiting children before resuming. The global SQLite transaction excludes concurrent starts/resumes. An unfinished campaign blocks a new start even after OS lock release. The original run UUID and Omega journal are reused. Successful activities replay; interrupted fixture work can repeat in fresh isolation. A reserved but unconfirmed Tirion invocation is never launched again. A failed journal, tampered evidence or exhausted resources require review, not blind retries.

## Experiments and memory

- Each investigation uses Phase 3's Omega durable task driver, a private `runs/autonomous/<run-id>/omega.sqlite` and Scout → Echo → Mender → Skeptic handovers. Only one model call or repair runs at a time. Scout asks local Gemma on the first pass. Subsequent passes rotate prior incident risks while maintaining eight-scenario coverage. Failure to obtain model advice is explicit; deterministic local probes can still run.
- Pass zero is the seed-42 control. Each subsequent pass derives per-scenario seeds from the stored campaign seed and iteration. Capacity, retry counts, restart count, delayed-response hold, simultaneous requests across two servers, new-purchase sequences, repeated cancellations and different conflicting customers are bounded and checked before execution. Seeds reproduce inputs, **not** OS race winners. Every proposed or reused candidate must pass all eight canonical controls plus the actual noncanonical inputs, typecheck, scope checks and the regression suite in a fresh verifier tree.
- `runs/booking/<booking-run>/` contains original baseline databases and HTTP evidence. `runs/autonomous/<run-id>/` holds Omega checkpoints, model receipts, proposals if generated, independent `check/runs/booking/` databases under the attempt or reuse folder, and verification receipts. Reuse never modifies the original candidate. Only disposable copied harness trees of successful reuse checks and temporary model sessions are cleaned. Preserve the original candidate folders, including `work/`.
- `runs/campaigns/memory/<fingerprint>.json` is long-lived knowledge, **not** a recovery journal. Grouping uses the contract, pinned application revision and causal signature, not customer or seed. Compatible Phase 3 host evidence is audited before import. A fresh failing canonical check on a formerly passing candidate is a regression; a previously untested failing variant is a rejection, not proof of regression. Rejected patch digests are excluded from future generation. Three generation slots per incident across Phase 4; unavailable or uncertain work is never silently accepted. Repairs remain narrowly scoped to the existing structured insertion boundary.

### Diagnosing a rejected candidate

In the isolated attempt or reuse folder, inspect `check/runs/regressions.json` and the matching `review-*.json` in the workflow folder. New receipts include `failedTests` and up to 20 `failures` with trusted test filenames, static titles (templates for parameterized cases), a reason category and a test line when available. Raw assertion values, absolute paths, stack traces and interpolated case values are not stored. Older aggregate-only receipts are not rewritten.

An exhausted incident can receive **one verification-only retry** of an independently confirmed historical host candidate if its saved reuse rejection was solely an automated-test failure under the old receipt format. The candidate and patch digests must match. A failed scenario, failed typecheck, unsafe or uncertain attempt, or a prior diagnostic retry is not eligible. All three generation slots remain spent. Only a new complete Skeptic pass can restore local acceptance.

## Evidence and resources

Under `runs/campaigns/<campaign-id>/` inspect append-only `events.jsonl`, atomic `state.json`, `summary.json`, `incidents.json`, `repairs.json`, `timeline.json`, `morning-report.md` and `replay/<fingerprint>.json`. Each replay entry includes the exact `npm.cmd run scenario -- ...` command with a base64url JSON argument for variations, and paired before/after observations when available. A reproduced violation exits 2. Legacy commands without that argument and historical Phase 3 records retain canonical semantics. JSONL has UTC timestamps, sequence numbers, per-interval duration, run and campaign IDs, process ID, chained digests and a state projection. It detects accidental edits/truncation against the saved head, not a malicious rewrite of both files. Do not edit a partial final record; preserve it for review.

Processing measures elapsed time in controlled operations, not CPU utilization. Explicit integration waits, process downtime and unobserved intervals are separate. The duration target uses processing plus explicit waits and finishes at a workflow boundary, so wall time can be longer. No sleep loop or synthetic activity. `quiet` marks intervals over 90 seconds; a long quiet interval may be a blocking child process. A separate timer thread checks scheduler continuity during synchronous calls without emitting any work events. Missed samples over 10 seconds, large clock discrepancies, unmonitored long intervals and intervals above eight minutes are conservatively excluded. This detects possible suspension, not the exact cause of a stall. Check gaps, interruptions, integration failures and work receipts; a scheduled duration is **not** proof of six consecutive unattended hours. Repeated financial discrepancies are absolute differences in simulated net payments per fixture, in INR paise, not unique losses, real transactions or savings. Configuration counts include the seed. Scenario counts cover direct observed fixtures, not cases internal to Vitest. Reuses count checks, new and verified repairs count distinct patch digests.

The driver checks a 2 GiB free-space reserve and 96 MiB per-campaign JSONL threshold between activities. Crossing either stops further scheduling for review; no evidence rotation or historical deletion. Allow additional space for the current operation and report projections. For planning, allow roughly **1–3 MiB per verified batch** for SQLite files, journals and receipts, plus reports and transient copies; 200–500 batches would be about 0.2–1.5 GiB before overhead. This is an estimate, not a measured overnight total or a quota. Leave at least 5 GiB free beyond model storage and measure actual growth after smoke. Optional process environment overrides: `CAMPAIGN_MODEL_TIMEOUT_MS` (500–180000, default 180000) and `CAMPAIGN_HTTP_TIMEOUT_MS` (500–10000, default 10000). Existing stricter launcher controls remain; Tirion has 240 s internal / 255 s parent limits. A failed fixture gets one fresh retry. Never run other resource-heavy campaigns alongside this one.

## Offline validation

`npm.cmd test`, `npm.cmd run typecheck` and `npm.cmd run build` require no nested Tirion generation. The recovery test terminates a real process after an Omega SQLite commit. The offline workflow test blocks model access and exercises real local booking workers. Cloud tests use controlled responses. These are not substitutes for the host smoke.

An independent local verifier run (`1d21d770-5d10-4724-8b2c-dac03383b886`) rechecked the existing proposal from `adccf3cc-e643-43ef-aee8-a4ce1184177d` in a new tree. It passed the eight controls and eight variations (`schedule(1701, 1, [])`), typecheck and the 172 regression cases present at that point. This was a standalone check, not a new generation, timed campaign, remote gate or human approval. Private run folders are not distributed with the repository.

## Quality and human review

The optional Cloud lookup uses [main analysis search](https://api-docs.sonarsource.com/content/cloud/v1/openapi/apiproject_analyses/api_project_analyses_search) for `SANDHIYAPRIYADHARSHINI_DEJA-VU` and [quality-gate status by analysis ID](https://api-docs.sonarsource.com/content/cloud/v1/openapi/apiqualitygates/api_qualitygates_project_status), not a second moving branch lookup. [Bearer authentication](https://docs.sonarsource.com/sonarqube-cloud/appendices/web-api) uses `SONAR_TOKEN` if provided locally. The v1 status endpoint is deprecated; an unavailable result stays unknown. Results describe **only** the reported analyzed Git commit, never an uncommitted checkout. No scanner, configuration change, publish, PR or merge. Local source digests are not Git commits. Candidate remote analysis remains unavailable without an exact published revision; human approval is independent and never granted by this CLI. `mergeEligible` is always false.
