# DÉJÀ VU

> **You went to sleep. Your reliability team didn't.**

**[Live interactive demo](https://deja-vu-nightshift.vercel.app/)** · **[Morning Report](https://deja-vu-nightshift.vercel.app/#morning-report)** · **[GitHub execution log](runs/submission/campaign-926f7113-06f3-49c2-bc52-79e27ca4a224.evidence.jsonl)** · **[SonarQube Cloud](https://sonarcloud.io/dashboard?id=SANDHIYAPRIYADHARSHINI_DEJA-VU&branch=main)** · **[Recovery demo instructions](docs/phase-5.md#pull-the-plug-demonstration)**

[![Node.js 24](https://img.shields.io/badge/Node.js-24-216e39)](package.json)
[![TypeScript 5.9](https://img.shields.io/badge/TypeScript-5.9-3178c6)](tsconfig.json)
[![Omega 1.9.0](https://img.shields.io/badge/Omega-1.9.0-5145cd)](phase3/journal.ts)
[![MIT license](https://img.shields.io/badge/License-MIT-087f8c)](LICENSE)
[![Framework quality gate on SonarQube Cloud](https://sonarcloud.io/api/project_badges/measure?project=SANDHIYAPRIYADHARSHINI_DEJA-VU&metric=alert_status)](https://sonarcloud.io/dashboard?id=SANDHIYAPRIYADHARSHINI_DEJA-VU&branch=main)

A ticket purchase succeeds. The server crashes before it replies. The customer retries. **Did they pay twice?** And if a different customer sends the same request ID, whose ticket do they see?

DÉJÀ VU is a four-agent reliability team built with **Tirion** and run on **Omega**. It reproduces failures against a deliberately defective ticket API, checks what actually committed to SQLite, and tests proposed repairs in isolation. The first promising fix kept one payment but exposed another customer's booking. The eighth scenario caught it.

Team Sanshar · [WeMakeDevs Night Shift](https://www.wemakedevs.org/hackathons/nightshift) · [Run locally](#quick-start-windows-powershell) · [Architecture](#how-an-investigation-works) · [AI tool disclosure](#ai-tool-disclosure)

## Explore DÉJÀ VU in 60 seconds

The public demo replays a **completed overnight run**. No sign-in or local setup is needed. Navigation never starts an agent or applies a repair.

| Time | Open | What to look for |
| :--- | :--- | :--- |
| 0–5s | [Campaign overview](https://deja-vu-nightshift.vercel.app/) | Start with 200 workflows, one distinct defect and one locally verified repair. |
| 5–12s | [Agent Observatory](https://deja-vu-nightshift.vercel.app/#agent-observatory) | Follow Scout → Echo → Mender → Skeptic and inspect the Omega checkpoints. |
| 12–20s | [Incidents](https://deja-vu-nightshift.vercel.app/#incidents) | Open SC-002. Compare the expected payment count with the ledger after duplicate delivery. |
| 20–30s | [Repair Lab](https://deja-vu-nightshift.vercel.app/#repair-lab) | In **False Fix Detector**, compare the two historical SC-008 responses: HTTP 201 disclosed a booking; HTTP 409 disclosed none. |
| 30–40s | [Evidence Replay](https://deja-vu-nightshift.vercel.app/#evidence-replay) | From the start, jump to incident **#44**, then verdict **#58**. Inspect the events in between. |
| 40–50s | [Morning Report](https://deja-vu-nightshift.vercel.app/#morning-report) | Listen to the briefing, compare the simulated discrepancy and inspect the **post-run Discord rehearsal**. |
| 50–60s | [Quality Gates](https://deja-vu-nightshift.vercel.app/#quality-gates) | Compare 200 overnight reviews with the later [draft PR gate](https://sonarcloud.io/dashboard?id=SANDHIYAPRIYADHARSHINI_DEJA-VU&pullRequest=1) and three rejected fresh attempts. Human release approval is still missing. |

## The Morning After — Seven Hours of Autonomy

**One earlier repair passed 200 independent overnight reviews.** The campaign ran from 22 Dec 2026, 18:13:26.734 UTC to 23 Dec 2026, 01:13:36.719 UTC.

| Measurement | Overnight result | How to read it |
| :--- | ---: | :--- |
| Autonomous execution | **7 h 00 min 09.979 s** | 0 recorded inactivity gaps; 0 recoveries |
| Completed workflows | **200** | 2,400 successful Omega checkpoints |
| Scenario executions | **4,792** | 1,600 baseline + 3,192 candidate checks across 1,600 unique configurations |
| Regression test executions | **35,000** | 175 per workflow; 0 regressions and 0 integration failures |
| Repair reuses | **200** | 1 distinct locally verified repair; 0 newly generated overnight repairs |
| Simulated net payment discrepancy | **₹13,65,000 → ₹0** | Original application → isolated candidate |

[Download the raw JSONL from GitHub](https://raw.githubusercontent.com/SANDHIYAPRIYADHARSHINI/DEJA-VU/6fcd3382e9453476313f3de4d76a718a57433344/runs/submission/campaign-926f7113-06f3-49c2-bc52-79e27ca4a224.evidence.jsonl) · [Verify the SHA-256 and event chain](docs/phase-5.md#submission-evidence)

The sanitized log for `926f7113-06f3-49c2-bc52-79e27ca4a224` is too large for GitHub's inline preview. Its 12,800 lines contain a header, 12,798 timestamped events and a final summary. Start with the last line to check the table.

**What changed?** Tirion generated the candidate in the earlier [Phase 3 investigation](docs/phase-3.md#measured-autonomous-repair-cycle). Overnight, Mender reused it and Skeptic independently tested it in 200 isolated verifier trees. Each review covered all eight controls, including SC-008, plus the applicable variations and typecheck. The rupee totals sum absolute differences between expected and observed net payments across simulated fixtures, not real losses or savings.

**What did not change?** The original application remains deliberately defective. `ACCEPTED_LOCALLY` does not authorize a merge. The overnight SonarQube observation covered framework `a4ef09f` only. The campaign ended without a candidate gate or release approval. [Separate post-campaign verification](#measured-independent-run) later confirmed the candidate gate, not human approval.

**Continuity.** The ledger accounts for 7 h 00 min 09.222 s processing and 0.757 s waiting: **7 h 00 min 09.979 s of autonomous runtime**. Another 0.006 s was offline or unobserved. Five intervals over 90 seconds ended at Skeptic checkpoints; all had observed scheduler continuity, and none was flagged as a gap. The log measures execution, not human presence. The [earlier 12-minute smoke](runs/submission/campaign-7becbf77-abd5-499c-8e12-0b26f7601076.evidence.jsonl) and the drill below are excluded.

### Separate Omega recovery drill

Before the campaign, advisory run `860d2b4d-8125-478f-9b89-43b43231580e` recorded a real worker `SIGKILL` after the fifth checkpoint, `echo-SC-003`, at **18:07:20.634 UTC on 2026-12-22**. At **18:07:20.696 UTC**, a different process resumed the same Omega workflow. All **5 of 5** saved activities replayed without duplicate checkpoints. The workflow continued with SC-004 and finished with 12 distinct successful activity records. **Recovery succeeded; the advisory repair verdict was `BLOCKED`.** No physical power loss or overnight interruption is claimed. [Drill evidence and reproduction steps](docs/phase-5.md#pull-the-plug-demonstration).

## How an investigation works

A test that sends one request and checks for a successful response never exercises the interval between committing a payment and delivering the reply. Even a retry test can miss a privacy failure if it always retries as the same customer. DÉJÀ VU restarts real HTTP workers and compares **both** the response and the committed database state against the [booking contract](contracts/booking.yaml).

```mermaid
flowchart TD
    Driver[Campaign driver] --> Omega[Omega durable workflow]
    Omega <--> Journal[(Private SQLite checkpoints)]
    Omega --> Scout[Scout: prioritize risks]
    Gemma[Local Gemma via Ollama] --> Scout
    Scout --> Echo[Echo: reproduce violations]
    Echo <--> App[Unchanged booking API and isolated ledgers]
    Echo --> Mender[Mender: reuse or propose]
    Memory[(Reviewed repair history)] --> Mender
    Mender -->|New proposal only| Tirion[Tirion on the host]
    Tirion --> Candidate[Isolated candidate]
    Mender -->|Compatible reuse| Candidate
    Candidate --> Skeptic[Skeptic: independent verification]
    Skeptic -->|Verdict| Ledger[(Private campaign event ledger)]
    Omega --> Ledger
    Cloud[SonarQube Cloud: framework revision] -->|Read-only observation| Ledger
    Ledger --> Viewer[Local control room]
    Ledger -->|Read only| Bot[Local discord.js companion]
    Gemma -->|Question topic only| Bot
    Bot -->|Card and Morning Report| Owner[Private channel: server owner]
    Owner -->|Approve for review or reject| Bot
    Bot --> History[(Private review and delivery receipts)]
    History --> Viewer
    History -->|Matched rehearsal time and digest only| DemoExport[Demo projection]
    Ledger --> Export[Validated allowlist export]
    Export --> DemoExport
    DemoExport --> Demo[Static read-only Vercel demo]
    Export --> Log[Sanitized submission log]
```

| Agent | Responsibility and boundary |
| --- | --- |
| Scout | Uses local Gemma to prioritize risk, then rotates experiments. It cannot remove required scenarios. |
| Echo | Exercises baseline workers, compares responses and committed database state with the [booking contract](contracts/booking.yaml), and groups reproducible incidents. |
| Mender | Checks compatible history first. If necessary, asks host Tirion for a structured proposal, validates it and renders a restricted change in isolation. Three generation attempts per incident, not three per restart. |
| Skeptic | Rechecks scope, all eight controls including SC-008, applicable variations, regressions and typecheck in a fresh verifier tree. It cannot merge a repair. |

### What survives a restart, and what must be checked again?

- **Completed work:** [Omega's SQLite journal](phase3/journal.ts) saves activity results by workflow and step. After a restart, completed steps return saved results. The public log documents what happened; it cannot resume a workflow. An uncertain Tirion invocation is not automatically repeated.
- **Past proposals:** [Repair memory](phase3/campaign/memory.ts) checks the incident fingerprint, contract and original application revision. Mender reuses a compatible proposal instead of asking the model to generate it again. It never reuses a passing verdict.
- **Independent verification:** [Skeptic](phase3/skeptic.ts) runs the candidate against the contract in a fresh workspace. SC-008 showed why: both historical candidates kept one payment, but only the later one refused the conflicting customer without revealing a booking.
- **Release authority:** The [campaign](phase3/campaign/workflow.ts) reads the framework's SonarQube result and records integration failures. The candidate needs its own remote analysis and a human reviewer to assess risks outside the contract. For example, the locally passing repair still reports a request conflict as `sold_out`, which can mislead customers.

### Where Tirion contributed

We used Tirion to build the harness, investigate failures and resolve [SonarQube findings](#integration-boundaries). Separately, [Mender](phase3/mender.ts) invoked host Tirion to propose repair decisions. The framework validated those decisions and rendered a restricted change rather than letting the model edit the original application.

**Phase 3 result: `ACCEPTED_LOCALLY` under `college-fest-v2`.** Host run `adccf3cc-e643-43ef-aee8-a4ce1184177d` found four baseline violations. One Tirion generation produced an isolated candidate that passed **8/8 scenarios, 130/130 regression tests, typecheck and scope checks**. The original app remains defective for demonstrations. Phase 3 ended with the remote gate pending. See the [later draft PR analysis](#measured-independent-run) for the exact Git revision.

## Quick start (Windows PowerShell)

Use Node.js 24 with npm from the checkout root. `npm.cmd` works without changing PowerShell script policy. The tests and offline probe need no provider credentials. For a quick reproduction without a model, run `npm.cmd ci` and then `npm.cmd run scenario -- SC-003 42`. **Exit 2 is expected**: the sample charges twice after a crash and retry. [Inspect the result and try SC-008](#phase-2--ticket-booking-and-reliability-testing).

For the full local checks and offline probe:

```powershell
npm.cmd ci
npm.cmd run typecheck
npm.cmd run build
npm.cmd test
npm.cmd --prefix dashboard ci
npm.cmd --prefix dashboard run typecheck
npm.cmd --prefix dashboard test
npm.cmd --prefix dashboard run build
npm.cmd run dev
```

The last command runs a one-shot **offline** probe. Copy `runId` from the receipt, then:

```powershell
npm.cmd run recover -- <run-id>
npm.cmd run dev -- daily
npm.cmd run check:tirion
```

Replace `<run-id>` with the actual ID. `node dist/cli.js probe` runs the built CLI. `daily` asks Omega whether the local probe is due, runs once if due, and exits. The next tick checks the previous scheduled completion in SQLite and refuses to bypass an unfinished run. This is a rolling 24-hour cadence, not a background service, wall-clock cron job or CI schedule. Use one scheduler caller at a time.

## Phase 6 — Post-campaign integration verification

**Separate from the seven-hour shift.** The [overnight log](runs/submission/campaign-926f7113-06f3-49c2-bc52-79e27ca4a224.evidence.jsonl) and [SIGKILL drill](#separate-omega-recovery-drill) are historical evidence, not steps in this command. No campaign is started or resumed. Open [Quality Gates](https://deja-vu-nightshift.vercel.app/#quality-gates) for the independent receipts. [Morning Report](https://deja-vu-nightshift.vercel.app/#morning-report) summarizes them separately. **Send to Discord** requires a [paired local companion](discord/README.md#manual-sharing); the public site hosts no bot. The framework badge never counts as a repair gate.

```mermaid
sequenceDiagram
    participant O as Omega
    participant E as Scout and Echo
    participant T as Mender and host Tirion
    participant S as Skeptic
    participant C as SonarQube Cloud
    participant H as Human reviewer
    O->>E: Prioritize and reproduce against pinned SQLite baseline
    E-->>O: Checked ledgers and invariant violations
    loop Up to three rounds total
        O->>T: Measured evidence and any prior rejection or findings
        T-->>S: Validated proposal in an isolated copy
        S-->>O: Scope, eight controls, regressions and typecheck
        opt Locally accepted
            O->>H: Private Git commit for separate publication review
            H->>C: Authorized draft PR triggers automatic analysis
            O->>C: Read analyzed SHA, gate and scoped issues
            C-->>O: Exact result or explicit blocker
            opt Actionable exact failure and budget remains
                O->>T: Return findings and rejected proposal for correction
            end
        end
    end
    O-->>H: Recorded blockers or request for explicit release approval
```

### Reproduce in normal host PowerShell

Use Node 24, Git for Windows in its standard location, [host Tirion](#integration-boundaries), installed dependencies and local Ollama. Keep the checkout on the same Git base when resuming. Configure `DEJAVU_MODEL=ollama:gemma4:e4b-it-q4_K_M` privately; an optional `SONAR_TOKEN` is read only by the Cloud client. Never print credentials or place them in Git.

```powershell
ollama list
npm.cmd run check:tirion
npm.cmd run integration:verify
# Save the UUID printed at startup. Resume that same integration, not a campaign:
$id = Read-Host 'Integration UUID'
npm.cmd run integration:verify -- --resume $id
# Inspect the private commit without checking it out:
$sha = Read-Host 'Full candidate Git SHA from the receipt'
git --git-dir="runs/autonomous/$id/candidate.git" show $sha
```

`npm.cmd run integration:verify -- --reuse` is a separate option for a checkout with audited Phase 3 history. It rechecks the earlier Tirion proposal, **not** a fresh invocation. Any correction still requires host Tirion. A clean clone has no private history. Exit **2** means release blocked, **1** means execution or evidence failure, **0** means recorded eligibility only. A public recording cannot resume a run.

- **Delegation.** [Omega](phase3/integration/verify.ts) checkpoints Scout, each Echo control, delegation, Mender, Skeptic and Cloud reads. [Mender](phase3/mender.ts) calls headless `tirion --in-process --prompt -` in a disposable workspace with one model request, tools denied and an ephemeral profile. The validated structured decision renders only `sample-app/store.ts`. [Skeptic](phase3/skeptic.ts) works in a separate copy. [Git isolation](phase3/integration/candidate.ts) constructs the candidate from committed HEAD and the checked store blob; no dirty framework changes or private evidence are staged.
- **Cloud.** This project's [Automatic Analysis](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/automatic-analysis) needs a PR for non-main code. A private commit or ordinary branch push alone is not analyzed. Publish only after reviewing the one-file diff, checking deployment triggers and obtaining separate authorization. For this workflow use `branch-dv-` plus the integration UUID without hyphens, targeting `main`. Resume after Cloud analyzes the draft. The [reader](src/integrations/sonar-cloud.ts) checks the repository, PR, branch, target, Cloud-reported commit SHA, analysis time and gate, and rereads the PR snapshot around the issue query. A PR ID is **not** an analysis ID. When the API omits the latter, the receipt keeps it null and uses the PR, analyzed SHA and analysis timestamp together. An independently configured long-lived branch analysis can instead supply an exact analysis ID. No fallback to `main`.
- **Feedback.** Only an exact failed gate with actionable open TypeScript issues in the allowed file can trigger Cloud corrections. Up to eight findings from the first 100 results go back to Tirion as untrusted data. Local rejections also consume the same three-round budget (initial attempt plus at most two corrections). A new SHA needs new analysis and a new publication decision. Pending, unavailable, stale, mismatched or unactionable results block release. Exhaustion requires investigation, never relaxed rules.
- **Recovery.** The [Omega journal](phase3/journal.ts) and single-owner lock replay completed activities; an uncertain invocation is not relaunched. Completed checks are reconciled against their stored ledgers, private commit reconstruction is deterministic, and resume refreshes mutable Cloud evidence. The verifier neither submits scans nor sends notifications, so replay cannot duplicate these effects. Terminal activity failures need inspection. Keep `runs/autonomous/<id>/` private: `events.jsonl`, `progress.json`, `round-*/cloud.json`, any `feedback.json`, and `integration-result.json` record the stages and decision. `runs/integration/latest.json` is the latest standalone summary. Only allowlisted fields enter the static demo, never raw findings, prompts, patches, databases or pairing codes.
- **Release.** [Eligibility](phase3/integration/release.ts) requires audited Tirion provenance, all controls, passing regressions and typecheck, verified scope, a passing exact Cloud check read within five minutes and a separate human release decision for the same revision and analysis. Only after reviewing both, a human can run `npm.cmd run integration:verify -- --resume $id --approve-release $sha` and type the prompted confirmation in a host terminal. Discord remains review-only. No command here pushes, merges or deploys. This application check does not configure GitHub branch protection.

### Measured independent run

Run `3ee27d09-2885-4bfa-8982-b432697bc566` reproduced four violations and reused the [verified host Tirion repair](docs/phase-3.md#measured-autonomous-repair-cycle). Skeptic passed **8/8 scenarios, 184 regressions, typecheck and scope** before constructing `234e76bf7d0cca14b3e6fd56e8947e39d4d89fe1` on `16f61b6`. The initial unpublished branch lookup returned HTTP 404. After authorized publication of [draft PR #1](https://github.com/SANDHIYAPRIYADHARSHINI/DEJA-VU/pull/1), [SonarQube Cloud](https://sonarcloud.io/dashboard?id=SANDHIYAPRIYADHARSHINI_DEJA-VU&pullRequest=1) reported that **exact SHA** at 10:01:08 UTC on 23 Dec 2026, gate **OK**, zero open issues. Omega rechecked at 10:03:20 UTC. The [GitHub check](https://github.com/SANDHIYAPRIYADHARSHINI/DEJA-VU/runs/158487475924) is not a Cloud analysis ID; the public PR responses did not return one. **No release approval.** No Cloud correction was needed.

**Different run, different outcome:** `8d5105f5-7f55-4eee-b0bb-a88448130550` resumed after the host boundary. Omega invoked host Tirion three times. Skeptic saw **4/8** then **7/8** scenarios pass, with failed regressions on both proposals. The third response was invalid; the budget stopped the run for human investigation. These were real local corrections, not Sonar findings. None was published. The dashboard pairs independent fresh and reuse summaries only when the incident and framework base match. Neither run is part of the 12,798 campaign events.

## Phase 6 — Review from your phone

**Try the [Morning Report](https://deja-vu-nightshift.vercel.app/#morning-report).** Listen to the browser's spoken briefing or read the transcript, copy a team update, export JSON or print to PDF. Inspect the recorded defect, what Skeptic checked, simulated impact, interruptions and outstanding work. The Discord preview on Overview and Morning Report illustrates the flow. The owner approved **a rehearsal for further review at 06:53:39 UTC on 23 December 2026**, after the shift ended. Discord did not participate in the overnight run. The example conversation is reconstructed from verified counts, not a chat transcript.

**On the host:** [discord.js](discord/bot.mjs) reads local campaign events, never the public demo. A verified candidate with an outstanding gate gets a review card. Only the current server owner can use **Approve for review** or **Reject** in the configured private channel. The bot checks the message and fresh incident, source and patch digests before recording one timestamped decision in private SQLite. A rejection or superseding candidate invalidates a stale request. No button or chat message edits a campaign, applies a patch or releases code. **Merge remains blocked** without independent verification, a passing exact-candidate SonarQube analysis and separate human release approval.

### Run the companion locally

1. Install Node 24 and the root dependencies as above. Run `npm.cmd --prefix discord ci` and `npm.cmd --prefix discord test`. Tests use temporary stores and simulated Discord transport, not a bot token. A fresh clone has no private campaigns; use the public recording for the historical walkthrough.
2. In the [Discord Developer Portal](https://discord.com/developers/applications), create an application and bot. Leave the interactions endpoint blank. Install with the bot scope, deny View Channel to `@everyone` in a private text channel and allow the bot View Channel, Send Messages, Embed Links and Read Message History. Restrict other roles. Under **Bot → Privileged Gateway Intents**, enable **Message Content Intent** for ordinary owner questions; otherwise mention the bot. Restart the companion after changing intents.
3. In the ignored `discord/.env.local`, put `DISCORD_GUILD_ID` and `DISCORD_CHANNEL_ID` on separate `NAME=value` lines. Enter the token only at the concealed PowerShell prompt. Never put it in a command, screenshot, dashboard build or commit.
4. For conversation, start local Ollama on port 11434. Install `ollama pull gemma4:e4b-it-q4_K_M` if absent and verify with `ollama list`. No hosted model key is needed. Run one companion at a time from the checkout root:

```powershell
.\discord\connect.ps1 check   # verify channel permissions without posting
.\discord\connect.ps1 auto    # stays online; can send real notifications
```

Start **auto** before a new shift. It discovers active and future campaigns targeting at least six hours, checks again five seconds after each sweep and sends a Morning Report at closure, including stopped and review-required outcomes. The first subscription skips old closures. Subsequent starts catch up; durable receipts and retry nonces limit duplicates. The host must remain awake and connected. A dead worker with no terminal event is not a completed shift. See [modes, retries and reconciliation](discord/README.md).

Ask “What happened last night?”, “What repairs were generated?”, “Were any reused?”, “How many tests passed?” or “Why is the merge blocked?” Local Gemma classifies the question with up to two recent turns. Fixed responses use the latest closed eligible campaign, not model-generated numbers. If classification fails the companion returns the recorded report. Chat is read-only; no message executes commands. **Vercel** serves only static assets and sanitized evidence, including the matched rehearsal timestamp and candidate digest. It has no bot, local API, live controls, private history or model connection.

## Phase 5 — Autonomous Reliability Control Room

From the installed Node 24 checkout, run `npm.cmd run dashboard` and open [the local control room](http://127.0.0.1:4173). The first launch installs the isolated dashboard dependencies. Browse available local campaigns, inspect the four agents and incident ledgers, compare repair attempts, replay recorded events, print or export The Morning After, and review quality gates. This is a **read-only** viewer, not a campaign launcher. Private run data is not part of a fresh clone. See [Phase 5 usage and data boundaries](docs/phase-5.md).

**Recorded demo (Phase 5.1–5.2):** On the host with private evidence, select one closed campaign and build the static viewer. This example selects the completed seven-hour campaign. It does not start or resume one.

```powershell
npm.cmd --prefix dashboard ci
$id = '926f7113-06f3-49c2-bc52-79e27ca4a224'
npm.cmd run demo:export -- $id
npm.cmd run demo:build
npm.cmd run demo:preview
```

Open [the static preview](http://127.0.0.1:4174). It reads one sanitized recording, not the local API. `npm.cmd run submission:export -- $id` separately creates a timestamped, hash-chained receipt under `runs/submission/` for review. Never publish the private run folders. See the [demo, overnight evidence and Omega recovery guide](docs/phase-5.md#recorded-demo).

## Phase 4 — The Morning After

**Measured host smoke:** On 2026-12-22, campaign `7becbf77-abd5-499c-8e12-0b26f7601076` completed five Omega workflows in 12 min 24 s. Echo and Skeptic executed **112 scenarios across 40 configurations**. The same Phase 3 repair passed five independent local rechecks and **875 regression test executions** (175 per workflow). No new patch was generated. The campaign recorded zero regressions, integration failures or inactivity gaps.

The simulated net payment discrepancy across the baseline fixtures totaled **₹29,000**, compared with **₹0** on the isolated candidate. These are test ledgers, not actual charges or savings. This smoke run tested the candidate **locally only**. It does not demonstrate six or seven hours of continuous operation.

### Running a new campaign — host only

Use **normal host PowerShell**, never a nested Tirion session. Keep the host on AC with sleep disabled, preserve the original evidence tree, install [Tirion in the trusted location](#integration-boundaries) and start Ollama on port 11434. Verify `ollama list` contains `gemma4:e4b-it-q4_K_M`. Set `DEJAVU_MODEL=ollama:gemma4:e4b-it-q4_K_M` in the private `.env` without overwriting existing settings. Run `npm.cmd run campaign:preflight` and inspect model, storage, ownership and integration diagnostics before proceeding.

Only when ready to begin the actual seven-hour experiment, run:

```powershell
npm.cmd run campaign:start -- --hours 7
```

Keep the terminal open. Use the [host guide](docs/phase-4.md#host-procedure) for monitoring, graceful stop and interruption recovery. After closure, inspect processing, waits, downtime and gaps, then [export a separate timestamped receipt](docs/phase-5.md#submission-evidence). Never count the smoke or the [advisory recovery drill](docs/phase-5.md#pull-the-plug-demonstration) toward that duration.

Each foreground campaign prints a UUID. Use `campaign:status`, `campaign:stop`, `campaign:resume` or `campaign:report` with `-- <campaign-id>`. Omega journals individual investigations, and cross-run repair memory lives separately under `runs/campaigns/`. Scout rotates through parameterized experiments; Echo runs real SQLite fixtures. Mender looks for audited compatible proposals before asking Tirion for new ones. Skeptic retests them locally. No automatic publication, PR, merge or claim of remote candidate approval. No unattended duration is established by the implementation or the test suite.

## Phase 3 — local investigation and independent verification

### Measured host result

On 2026-12-22, Scout prioritized SC-008. Echo reproduced double charges on duplicate delivery (SC-002), crash/retry (SC-003), delayed retry (SC-007) and conflicting customer reuse (SC-008). Omega recorded 12 successful activities with no replays in about 5 minutes 22 seconds.

Mender received one Markdown-fenced JSON proposal from Tirion. It removed the outer fence, validated the decisions, rendered TypeScript and checked its AST before changing only the disposable `sample-app/store.ts`. Skeptic independently verified that identical retries kept the original booking, a new request still worked and conflicting reuse returned HTTP 409 without disclosing a booking or changing state.

**Remaining limitation:** the API reports `sold_out` for both a request-ID conflict and genuine capacity exhaustion. SC-008 requires privacy and unchanged state, but does not require a distinct error code. The message can mislead clients even with nine seats available.

Earlier runs rejected invalid TypeScript and unparseable JSON. The [False Fix Detector](docs/phase-3.md#false-fix-detector-demo-escalation-after-three-attempts) also caught a genuine candidate that passed the original seven scenarios but returned the first customer's booking to another customer. See the [measured results and evidence](docs/phase-3.md#measured-autonomous-repair-cycle) for the comparison.

### Run or inspect the framework

Use the local Gemma route described below. For a **new full repair cycle**, run this from normal host PowerShell, outside Tirion, in the checkout root:

```powershell
npm.cmd run autonomous:host
```

Each run requests a fresh proposal, not a replay of the accepted patch. Mender uses a disposable native Ollama profile with a 32,768-token context and [local JSON Schema validation](docs/phase-3.md#ollama-headless-output-and-diagnostics). Generation is limited to three attempts per incident. A future model response is not guaranteed to pass.

`autonomous` and `autonomous:drill` are advisory only. A blocked workflow exits `1`; a successful recovery drill can still record a blocked repair. The inspection commands require the corresponding private run directory; historical run data is not distributed with the framework.

```powershell
npm.cmd run autonomous
npm.cmd run autonomous:drill
# Set $id to the UUID printed by the workflow you want to inspect or resume.
npm.cmd run autonomous:status -- $id
npm.cmd run autonomous:incidents -- $id
npm.cmd run autonomous:verdicts -- $id
npm.cmd run autonomous:resume -- $id
```

See [Phase 3 commands, trial boundaries and measured evidence](docs/phase-3.md). Resume current-contract host runs from host PowerShell; recovery can continue external work. Earlier runs are read-only. `repair:trial` remains a separate isolated SC-003 test. No hosted model, remote gate, dashboard or publishing action is part of this workflow.

## Phase 2 — ticket booking and reliability testing

Run from the checkout root with Node 24. The scenarios launch their own loopback servers; you don't need to start the manual API or run a model first.

```powershell
npm.cmd run scenario -- SC-003 42
npm.cmd run scenario -- SC-008 42
npm.cmd run scenarios -- 42
npm.cmd run results -- <run-id> SC-003
```

Use the printed booking run UUID in place of `<run-id>`. Omit the scenario ID from `results` to inspect the entire run. Each scenario keeps a separate SQLite file alongside `events.jsonl` under `runs/booking/<run-id>/`. The optional seed controls request and customer IDs.

**Read the verdict, not just the test count.** Scenario commands exit `0` when all checks pass, `2` for detected application violations, and `1` for a harness or invocation error. The baseline records a request ID but doesn't reuse its booking on retry. In the seed-42 run, SC-002, SC-003 and SC-007 each produced two charges for one logical request. SC-008 also produces two charges on the unchanged baseline when a different customer reuses that request ID. A passing Vitest suite means the harness and regression tests worked, not that the sample is reliable.

For manual use, `npm.cmd run sample:init` initializes the persistent festival fixture without resetting existing data. `npm.cmd run sample:start` serves it on `127.0.0.1:3000`. See [Phase 2 usage, contract and measured results](docs/phase-2.md) and the [machine-readable contract](contracts/booking.yaml).

## Phase 1 — execution and recovery

- **Scout → Echo:** Omega Core runs two ordered `activity` steps. Scout describes the duplicate-request contract. Echo consumes the saved Scout summary and contract, attempts two inserts with one ID in a disposable in-memory SQLite table, and checks both change counts and the final row count. This verifies the fixture only. Offline workers are deterministic TypeScript functions, not language models.
- **Live mode** adds two SDK `runAgent` calls with distinct instructions and no tools. Scout's output is checkpointed before Echo receives it. The model explains the observations; it does not decide whether the database assertion passed.
- **Mender and Skeptic** are not part of this two-step probe. Phase 3 adds their separate advisory and verification activities.
- **State:** `runOmegaDurableTaskEpoch` writes activity inputs and results to `SqliteOmegaDurableTaskJournalStore` in `runs/checkpoints.sqlite`. `recover` uses `planOmegaDurableTaskRecovery` and the original task/epoch IDs. Successful activities replay their saved outputs. Unknown runs, unresolved or failed activities and changed model routes are refused. Investigate uncertain effects manually; this does not guarantee exactly-once external side effects. Keep the same contract version and model configuration when recovering.
- **Evidence:** `runs/events.jsonl` contains UTC timestamps, run and process IDs, steps and events. These are handler observations, not the commit record. The journal, not this log or `src/memory`, controls replay. The journal may contain model output; keep raw runs private. This two-step probe does not populate the separate Phase 4 repair memory.
- **Crash test:** `tests/recovery.test.ts` forks a worker, waits for its real SQLite save, kills it, then launches the CLI in a fresh process. It checks replay counts and handler starts by PID. A separate kill during an unresolved activity must not rerun it. Tests use isolated directories under `runs/`. Node 24 may print an experimental SQLite warning.

### Upstream patterns

These are design references from the published v1.0.1 cookbook, not claims that the example programs were executed. The code here uses the installed 1.9.0 APIs:

- [39 — Crash-safe workflow](https://github.com/future-agi/omega/blob/v1.0.1/examples/cookbook/39-crash-safe-workflow/index.mjs): restart from durable progress; here the checkpoint is an Omega SQLite activity record rather than a workflow graph file.
- [41 — Nightly scheduled agent](https://github.com/future-agi/omega/blob/v1.0.1/examples/cookbook/41-nightly-scheduled-agent/index.mjs): only advance the schedule after success. This probe uses the Core planner, not a queue daemon.
- [52 — Supervise CLI subagents](https://github.com/future-agi/omega/blob/v1.0.1/examples/cookbook/52-supervise-cli-subagents/index.mjs): isolate a worker's environment, bound execution and check the outcome. The Phase 1 probe is a direct Tirion invocation. In Phase 3, Omega journals Mender's bounded host invocation and the separate Skeptic review.

## Optional live Omega run

The locked distributions are `@future-agi/omega-core`, `@future-agi/omega-sdk` and `@future-agi/omega-memory` 1.9.0. The [official repository](https://github.com/future-agi/omega) and the installed TypeScript declarations are the reference. No scripted model or fallback is used.

Copy `.env.example` to `.env` only if you do not already have one. Set `DEJAVU_MODEL=vendor:model` and the corresponding key locally. Never commit secrets. The explicit routes accepted by this probe are:

| Prefix | Required authentication |
| --- | --- |
| `ollama:` | None for a local Ollama server with the named model already installed |
| `openai:` | `OPENAI_API_KEY` |
| `anthropic:` | `ANTHROPIC_API_KEY` |
| `google:` | `GEMINI_API_KEY` |
| `groq:` | `GROQ_API_KEY` |
| `openrouter:` | `OPENROUTER_API_KEY` |
| `xai:` | `XAI_API_KEY` |
| `deepseek:` | `DEEPSEEK_API_KEY` |
| `mistral:` | `MISTRAL_API_KEY` |

For the verified local route, start Ollama on its default port (11434), confirm `ollama list` includes `gemma4:e4b-it-q4_K_M`, then set `DEJAVU_MODEL=ollama:gemma4:e4b-it-q4_K_M` in `.env`. This model completed both SDK calls with Omega 1.9.0. No hosted provider is needed. Tirion login or a ChatGPT subscription is **not** an Omega API credential. Omega also has routes outside this allowlist, including LM Studio (local), Azure OpenAI, Vertex and Bedrock; this CLI does not load account OAuth or cloud profiles.

```powershell
npm.cmd run dev -- live
```

Only opt in to a hosted provider if authorized: it receives the fixture contract, the handover and observations, and can incur charges. No provider secrets are needed for the default probe or tests. A successful offline receipt does not establish that a live provider works.

## Integration boundaries

See [Phase 1 validation notes](docs/phase-1-validation.md) for the live checkpoint comparison, Windows storage and handle tests, and supported next steps.

**Tirion:** `check:tirion` runs `tirion --prompt "/help headless"` with an ephemeral session, disposable home and working folder under `runs/`, tool denial, fail-on-ask permissions, a 30-second CLI timeout and 45-second parent timeout. It requests `--in-process --format result-json` and requires exit code 0, `outcome.status` of `completed`, and the expected local help in `final_text`.

- **Executable selection:** install Tirion in the OS account's standard location: `AppData\Local\Programs\tirion\tirion.exe` under the Windows profile, or `~/.local/bin/tirion` on Linux/macOS. The probe requires a regular, nonempty executable at that exact canonical path. It rejects redirected installations and never searches `PATH`. A custom install or shim on `PATH` is not sufficient.
- **Host PowerShell — verified:** the hardened `npm.cmd run check:tirion` exited 0 with a completed outcome and the expected help answer. No Tirion `PATH` setup is needed.
- **Nested PowerShell — failed:** in the coding agent's environment, Tirion 0.5.0.983+a793bae22837 reported `tool-output root claim failed: The handle is invalid. (os error 6)` before returning an answer. The host result does not identify the cause or imply that changing `PATH` fixes this error.
- **Isolated host repair — accepted locally:** after the earlier rejected guard, host trial `2a79518a-6e2b-497e-b0e9-afb6b06f8283` produced a one-file proposal in one model step. All seven scenarios, 75 regression tests, scope checks and typecheck passed. This was not a complete Omega repair run. The bounded host workflow uses the same launcher and verifier; nested generation is disabled.

**SonarQube Cloud:** the repository was connected externally. No scanner properties or analysis workflow were present in this checkout. Check the project's [analysis method](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/automatic-analysis) and latest revision in Cloud before changing anything. Keep automatic analysis if already enabled; do not add a second scanner to CI. No scanner, GitHub Actions workflow or quality gate settings were added. `src/integrations/sonar.ts` requires project- and revision-matched evidence and passing requirements and regressions. It maps the [documented analysis payload](https://docs.sonarsource.com/sonarqube-cloud/discovering-sonarcloud/integrations/webhooks) only after trusted delivery: task `SUCCESS` alone is insufficient without quality gate `OK`. Phase 4 adds separate [read-only Cloud retrieval](docs/phase-4.md#quality-and-human-review) in `src/integrations/sonar-cloud.ts`. The framework project is fixed; `SONAR_TOKEN` is optional for public access. Never treat a missing analysis or a passing local test run as a Cloud gate pass.

**Resolved findings:** `b0f1184` confined booking databases to validated run and scenario identifiers instead of accepting worker-supplied filesystem paths. The Phase 3 SonarQube remediation in `adae244` added safe CLI projections for untrusted receipts and tightened proposal validation. See the [storage](tests/booking-storage.test.ts), [report](tests/phase3-report.test.ts) and [proposal](tests/proposal.test.ts) regression tests. The dashboard's historical passing framework receipt is for `fb02ce6`, not blanket approval for later releases.

**Phase 5 follow-up:** Cloud rejected `31dcb96` on reliability rule `typescript:S2871`. The Morning Report now sorts observed scenario IDs explicitly by numeric order. The same review identified `typescript:S7737` in Skeptic: a shared factory now creates a fresh seed-42 control for each default check and each suite entry. Explicit variations, rejection rules and the independent verification boundary are unchanged.

**Two separate quality gates:** the [framework's `main` analysis](https://sonarcloud.io/dashboard?id=SANDHIYAPRIYADHARSHINI_DEJA-VU&branch=main) applies only to the framework revision analyzed. Even a passing `main` result cannot approve the generated candidate. The [separate PR #1 analysis](https://sonarcloud.io/dashboard?id=SANDHIYAPRIYADHARSHINI_DEJA-VU&pullRequest=1) passed for `234e76bf`, but release remains blocked without explicit human approval. Publishing the framework does not apply the repair or include the private run evidence.

## AI tool disclosure

Team Sanshar used **Tirion as the primary coding tool** for implementation, debugging, tests and release preparation. ChatGPT/Codex assisted with planning, guidance and review, including coding assistance through Tirion. These development tools are distinct from the demonstration runtime: Omega orchestrates the work, local Gemma runs through Ollama, and a separate host Tirion process generated the historical structured repair. The smoke reverified that candidate five times and the overnight campaign reverified it 200 times. Neither generated a new repair. For Phase 6, Tirion integrated and tested the existing Discord and spoken handover work. Local Gemma routes private questions to evidence-based answers; it does not decide approvals. The recorded demo does not call a model.
