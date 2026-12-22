# Phase 3 — autonomous investigation and repair validation

**Phase 3 completed locally under `college-fest-v2`.** Run `adccf3cc-e643-43ef-aee8-a4ce1184177d` reached `ACCEPTED_LOCALLY` on the first genuine Tirion repair attempt. The candidate passed all eight scenarios, typecheck, scope checks and 130 regression tests. The demonstration baseline and earlier verdicts remain unchanged. The candidate is not merged or remotely approved.

## Measured autonomous repair cycle

The host workflow ran on 2026-12-22 from 10:45:15 to 10:50:37 UTC (about 5 min 22 s), seed 42. The Omega journal contains 12 successful activities and zero replays. All four Omega SDK analyses completed with `ollama:gemma4:e4b-it-q4_K_M`. The separate Tirion process made **one** model-backed generation, not four repair attempts.

1. **Scout and Echo:** SC-008 ran first. All eight baseline harnesses completed. Four scenarios produced two bookings and two payments (100,000 paise instead of 50,000). Echo grouped them as incident `INC-c7d328f87440b497`.
2. **Mender:** Tirion exited 0 with one model step. The attempt took 135,990 ms with a requested 32,768-token context and 5,779-byte prompt. `MARKDOWN_WRAPPED_JSON` records removal of one outer fence, not a correction or second generation. The model chose an ordered replay lookup matching request, customer and event, then a conflict check for the same request ID, then normal processing on a miss. The strict parser and deterministic renderer produced a guard that passed independent TypeScript AST validation. Only the isolated `sample-app/store.ts` changed, before the inventory update.
3. **Skeptic:** confirmed the eight baseline snapshots, checked the patch and isolated tree, then verified the candidate in a separate copy. The candidate regression receipt records 130/130 passing tests and a passing typecheck in 59,927 ms. The verdict was `ACCEPTED_LOCALLY`, `sonarGate: pending`, `mergeEligible: false`.

| Scenario | Baseline | Candidate | Measured candidate result |
| --- | --- | --- | --- |
| SC-001 Normal purchase | PASS | PASS | HTTP 201, one payment, nine seats left |
| SC-002 Duplicate delivery | VIOLATION | PASS | Both replies returned booking 1; one payment |
| SC-003 Crash after commit, restart and retry | VIOLATION | PASS | Restart returned booking 1; one durable payment, nine seats left |
| SC-004 Concurrent final seat | PASS | PASS | One 201, one 409, zero seats left |
| SC-005 Genuine second purchase | PASS | PASS | Booking IDs 1 and 2; two payments, eight seats left |
| SC-006 Repeated cancellation | PASS | PASS | One refund, all ten seats restored |
| SC-007 Delayed retry | VIOLATION | PASS | Both replies returned booking 1; one payment |
| SC-008 Conflicting request ID | VIOLATION | PASS | HTTP 409, error only; original owner, one payment and nine seats unchanged |

**SC-008 limitation:** the candidate returns `undefined` on conflict. The existing HTTP handler translates that to `409 {"error":"sold_out"}`, the same response as a genuine sellout in SC-004. No booking data escaped and the entire database snapshot matched the checkpoint. This satisfies the existing privacy and state requirements, but the message is misleading: a client cannot distinguish conflicting reuse from unavailable inventory. The accepted patch did not change the HTTP handler or the oracle.

### Evidence and release boundary

| Evidence | Saved digest |
| --- | --- |
| Original sample | `sha256:b3ed61468cbeb0424c981336ce7572bf137bd84a614bbf9b92d9da00da8737c8` |
| Validated JSON input | `sha256:3357679393c3945190a2c824fa95c6105babbc832594b26f1b76a67f81404cd0` |
| Isolated candidate | `sha256:c8d2e45178238ee722abbc2ed7de0960e1428a180780d10b0aa60ad07f040e96` |
| Generated patch | `sha256:46f1cb103a0fd760612f44c811ed11452a96149834b915a9dd825ec4ab2bc79a` |

A read-only audit matched the saved attempt and verdict to Omega, revalidated the JSON and rendered guard, checked the patch and both candidate copies, and recomputed the eight baseline and eight candidate outcomes from SQLite, checkpoints and HTTP evidence. The candidate test count comes from the saved regression receipt, not a rerun against today's checkout.

With the private evidence present, these commands inspect the result without resuming or generating a repair:

```powershell
$id = 'adccf3cc-e643-43ef-aee8-a4ce1184177d'
npm.cmd run autonomous:status -- $id
npm.cmd run autonomous:verdicts -- $id
```

The [framework's main-branch SonarQube gate](https://sonarcloud.io/dashboard?id=SANDHIYAPRIYADHARSHINI_DEJA-VU&branch=main) concerns only the analyzed Git revision of the framework, which intentionally retains the defective sample. It is not the candidate gate. The local hashes above are not Cloud analysis revisions. Even a green `main` cannot approve this candidate: human approval and authenticated evidence for the exact candidate project and revision, with analysis `SUCCESS` and quality gate `OK`, remain outstanding.

## Historical seven-scenario host run (`college-fest-v1`)

On 2026-12-22, host run `c0c310b5-22b9-43c6-9602-8a06f1a82586` ran from 06:04:25 to 06:15:33 UTC, about 11 minutes 8 seconds. This was a fresh run with 13 successful Omega journal activities and zero replays. An activity succeeding means its result was saved, not that the proposal passed. Six local Gemma calls completed: Scout, Echo, and two rounds each of Mender and Skeptic.

1. **Scout → Echo:** SC-003 ran first. Echo confirmed three original violations (SC-002, SC-003 and SC-007) and grouped them into critical incident `INC-23a68fb9a525dd79`.
2. **Echo → Mender → Skeptic:** Tirion exited 0 with one model step. The first proposal failed the `SLASH` rule at line 10, column 1. No file changed and no patch was materialized. Skeptic recorded `REJECTED`.
3. **Skeptic → Mender → Skeptic:** after corrective feedback the second generation exited 0 with one model step. Only the disposable `sample-app/store.ts` changed. The patch checks `requestId` inside the transaction before reserving inventory. The candidate passed the seven original checks, scope validation, typecheck and **77/77** regression tests. The saved decision was `ACCEPTED_LOCALLY`, with `sonarGate: pending` and `mergeEligible: false`.

The read-only audit matched both verdicts to the SQLite journal and checked all 14 baseline/candidate snapshots against the HTTP evidence and independent oracle. The second proposal's response digest matched its guard. Candidate `sha256:8227ccfb244322ec919b27dd179496b453f336ae92307be95c8f88efc9cbaa35` and patch `sha256:4f2ce70f0c5c1e6df738cf445641825523fbf41f67ec1ce16cd1e1312742f08f` match the earlier isolated trial. These are source and patch hashes, not a Git commit or Cloud analysis.

| Original scenario | Baseline | Second proposal | Measured candidate effect |
| --- | --- | --- | --- |
| SC-001 Normal purchase | PASS | PASS | One booking, one payment |
| SC-002 Duplicate delivery | VIOLATION | PASS | One payment, original ID |
| SC-003 Crash, restart, retry | VIOLATION | PASS | One durable payment, nine seats left |
| SC-004 Concurrent final seat | PASS | PASS | One winner, zero seats left |
| SC-005 Genuine second purchase | PASS | PASS | Two bookings, two payments |
| SC-006 Repeated cancellation | PASS | PASS | One refund, ten seats left |
| SC-007 Delayed retry | VIOLATION | PASS | One payment, original ID |

## SC-008 — conflicting request ID reuse

This is a **new, independent requirement**. Customer A books a ticket. The harness snapshots the database and submits the same request ID and event for customer B. The second response must be HTTP 409 with a non-disclosing error only. The original customer must remain the owner and the entire ledger and inventory must match the snapshot. The API's existing generic `sold_out` error is allowed for a 409, not a booking payload. This tests request identity, not authentication of the sample API.

- **Unchanged baseline**, seed 42, new run `38669c8f-72f0-4230-b9c4-1c3d3e167129`: the original seven outcomes were unchanged. SC-008 created two bookings and charged twice, bringing the total to four violations. Exit 2 was the expected application finding; the harness completed.
- **Fresh verification copy of the historical second proposal**, independent check `da5472aa-67d6-43ef-bb2c-292756844cea`, booking run `d8834b26-9e71-481b-bd45-55934698fc4c`: customer B received HTTP 201 and customer A's booking ID 1 and details. One payment and nine seats remained, illustrating why database totals alone are insufficient. The new oracle reported `bookingResponse` and `requestConflict`. The historical verdict file's digest was unchanged.

All new investigations and candidate checks require SC-008 in addition to the original seven. Reusing an ID for a different customer is not an identical retry; the same customer with a new ID must still be able to buy another ticket. A new proposal must pass all eight before local acceptance. The historical v1 journal and verdicts remain inspectable, not resumable under v2. Start a new run rather than extending past evidence.

## Eight-scenario host initialization and next attempt

Host run `a67128d5-7126-43e5-aed7-9a43348af888` completed all eight baseline activities without a harness error. The local Omega Mender analysis succeeded. Its separate Tirion process exited 1 after 66,214 ms with no recorded model step, patch or candidate. Skeptic confirmed the baseline and returned `BLOCKED`. The old diagnostic filter retained only `failed`, `failed to initialize`, `Context window`, and `Provider profile`. It did not preserve the underlying message. The old code also only populated the model step count on success. Neither a memory allocation failure nor a prompt overflow can be proved retrospectively.

The successful v1 and blocked v2 launchers used a disposable, credential-free native Ollama profile, the same Gemma tag and no explicit context. The hardened environment does not inherit arbitrary provider variables. Tirion 0.5.0.983+a793bae22837's bundled `models/local-and-offline.md`, `models/local-and-offline-details.md` and `reference/config-model-advanced.md` document `provider_profiles.ollama.num_ctx`, its native default of 65,536 tokens (capped by model limits), and the `OLLAMA_NUM_CTX` override. Native requests override the server default. A 4,096-token allocation reported by `ollama ps` for another call is not necessarily Tirion's request. The OpenAI-compatible `/v1` endpoint ignores this setting and is not used by Mender.

Reconstructed stdin sizes, including source and correction instructions, not Tirion's own system context:

| Input | JSON evidence | Total UTF-8 bytes |
| --- | ---: | ---: |
| Successful run, first generation (invalid) | 3,119 | 10,370 |
| Successful run, second generation (accepted under v1) | 3,170 | 10,613 |
| Blocked v2 generation | 3,324 | 10,777 |
| Same v2 evidence with compact serialization (not sent) | 1,656 | 5,400 |

The blocked input was only 164 bytes larger than the accepted input. Bytes are not token counts; Tirion adds its own framing, instructions and output reserve. No exact minimum context was logged. The new prompt keeps the measured checkpoint and final ledger counts, booking identities, requests, HTTP outcomes, related violations including SC-008, relevant source and correction instructions. Full evidence remains local. The oracle still executes **all eight** checks.

The disposable repair profile now explicitly requests **32,768 tokens** on the native API. This reduces the default context allocation while leaving room beyond a 4,096-token server default. It is not a global Ollama setting or a guaranteed minimum. Local `ollama show` reported 131,072 as the model's theoretical limit. The 6.6 GB quantized model needs additional RAM for runtime buffers and the context cache; larger windows cost more memory. On this machine Node reported 15.31 GiB total RAM and about 6.57 GiB free at one observation. Close memory-heavy applications first. `tirion config validate --strict` and `tirion config dump` confirmed the generated disposable profile and endpoint without running an agent.

A separate non-repair arithmetic request to local Ollama 0.33.2 returned HTTP 200 with `done: true` at the requested 32,768 context. `ollama ps` confirmed 32,768; the load took about 21.9 seconds. System free RAM went from 6.23 to 2.40 GiB during this probe. This is a system-wide observation, not a measurement of the full model footprint or a guarantee that a complete Tirion turn fits. The local server log also contains a 6 GiB VRAM / 4,096 default-context entry, not a record of the failed turn.

In **normal host PowerShell**, with Ollama running, use a **new** UUID; resuming the terminal blocked run only replays its saved result:

```powershell
ollama show gemma4:e4b-it-q4_K_M
ollama ps
npm.cmd run autonomous:host
```

Optionally run `ollama ps` in another terminal during Mender to inspect the actual loaded context and memory. No permanent environment or server change is needed. Use the new UUID in the inspection commands below. In the private `summary.json`, check `attempts[].initialization` for requested context and byte counts, and `attempts[].diagnostic` for classified causes, reported token or memory figures and HTTP status when available. Unrecognized errors are withheld. Raw CLI output, home paths, prompts and credentials are not persisted by the diagnostic handler. An unavailable integration still stops without consuming corrective generations.

## False Fix Detector demo: escalation after three attempts

Host run `8b814f47-a0a9-4152-975b-d2615218c69a` reached `REQUIRES_HUMAN_REVIEW` under the eight-scenario contract. This was a genuine three-generation Tirion run, not the handwritten negative controls in the test suite. Each attempt recorded exit 0 and one model step; all three Skeptic verdicts were `REJECTED`. A read-only audit matched the three verdicts to the 16-step Omega journal, checked the materialized patch and recomputed all eight candidate outcomes from the stored rows, checkpoints and HTTP replies.

1. **Syntax rejection:** `SLASH at 3:45`. The rejected response was not retained as source, and no patch was materialized.
2. **Behavioural rejection:** SC-001 through SC-007 passed. On SC-008 the second customer received HTTP 201 with the first customer's booking. The full checkpoint and final ledger matched, with one payment and nine remaining seats. Skeptic still flagged `bookingResponse` and `requestConflict`. This candidate had the same source and patch digests as the seven-scenario acceptance above. The later successful run returned 409 instead of disclosing booking 1. The candidate typecheck passed but the 83-test regression receipt also reported failure; it did not identify individual failing tests.
3. **Duplicate:** the response digest matched attempt 2. Mender rejected the repeated patch before writing another candidate. There was no fourth generation, acceptance or merge.

For a read-only demo in this checkout, use `npm.cmd run autonomous:status -- 8b814f47-a0a9-4152-975b-d2615218c69a` and `npm.cmd run autonomous:verdicts -- 8b814f47-a0a9-4152-975b-d2615218c69a`. Do not resume this historical run to try new prompts. Start a new `npm.cmd run autonomous:host` from normal host PowerShell.

The old generation prompt omitted behavioural feedback whenever earlier syntax feedback existed. New rounds reconstruct the incident's rejection history from the committed Mender and Skeptic activities. Both the Omega reasoning step and Tirion receive the rejection reasons, including the observed SC-008 response and state comparison when applicable. Previously materialized guards are checked against their patch digests and included as rejected examples, never executed as instructions. Invalid raw model responses remain excluded. Exact duplicate patch detection and the three-generation cap remain in force.

The grammar already permits multiple static lookups with bound parameters, compound SQL predicates, local-variable tests, a row return, a conflict return and fall-through to the existing transaction. Tests use separate syntax fragments and SQLite predicate probes to verify that replay, conflict and a fresh purchase are distinguishable. These checks do not supply a repair or establish a new eight-scenario acceptance.

## Structured Mender proposals

In host run `a1598863-ff6f-4140-8125-09662e75e080`, all eight baseline scenarios completed. Each of the three Tirion generations exited 0 with one model step. Initialization succeeded; the validator rejected `IF_CONDITION` at 3:7, then `RETURN_VALUE` at 3:3 and 2:24. No patch was written. The saved outcome is `REQUIRES_HUMAN_REVIEW`, not an acceptance. These repeated TypeScript failures motivated the move to structured generation. The following JSON-only run also failed before materialization; the subsequent host success is a separate run, not a revised historical verdict.

For new generations Tirion supplies one raw JSON object (at most 4,096 characters), not TypeScript or SQL. All keys are required. Extra or repeated keys, escapes, expressions and unknown values are rejected. Only the transport layer can unwrap one outer JSON fence, as described below. The prompt includes an unrelated library example, not a booking patch.

- `rules` is an ordered array of one to four objects with `where` and `action`. First matching rule wins. A miss advances to the next lookup.
- `where` contains one to three `{column, op, bind}` conditions on the same row, joined by AND. The model chooses the stored column and incoming parameter independently from `requestId`, `customerId`, `eventId`, and chooses `eq` or `ne`. No column may repeat in one lookup. Identical lookups are rejected.
- `action` is `replay` (return the matched row) or `conflict` (return `undefined`, HTTP 409). `otherwise` is the explicit no-match decision: `continue` reaches the existing transaction body; `conflict` returns `undefined`.

The renderer assigns local names and emits only static parameterized `SELECT` lookups, local tests and returns. It normalizes AND order with each binding attached, never decision order. The independent TypeScript AST check runs before patch digest comparison and materialization. Reformatting JSON or reordering equivalent AND terms does not create a new patch. Validated proposals retain `proposalJson`, the response digest and rendered guard in the local attempt receipt. Audit and correction feedback recheck the JSON against the digest, guard and patch. Historical guard-only receipts remain readable. Invalid text never enters feedback.

Syntax does not establish correctness. A test-only request-ID-only replay rule passes crash replay but discloses the original booking to another customer. Skeptic rejects it under SC-008 even with an unchanged ledger. This is a negative control, not model output. The three-generation budget, independent eight-scenario verification and remote gate requirements still apply.

### Ollama headless output and diagnostics

Run `d238a50c-4364-4803-8178-e0af239a665a` ended in `REQUIRES_HUMAN_REVIEW`. The three attempt receipts each record exit 0, one model step, `FORMAT` and no changed files. Attempts 1 and 3 share response digest `714869913e78…`; attempt 2 differs. These are hashes of the trimmed text passed to the old parser, not patch digests. No invalid answers were retained. The receipts cannot establish whether the text contained Markdown, prose or another JSON error.

The installed **Tirion 0.5.0.983+a793bae22837** bundled help distinguishes three cases:

- `automate/headless.md` and `automate/headless-internals.md`: with `--format result-json`, read `outcome.status` and `final_text` for an ordinary answer. With `--output-schema`, the checked JSON value is `structured_output`, and failures use `structured_output_error`. The default schema repair would add another attempt.
- `automate/headless-details.md` and `models/providers-details.md`: Ollama **agent turns** do not support `--output-schema`. Denying tool use is not a switch to a background request. `models/providers-internals.md` describes native Ollama `format` support for **tool-free** local requests, not this headless agent route.
- Mender therefore sends neither schema flag. Passing `--output-schema-retries` alone is invalid. The CLI retains `--max-model-requests 1`; only the external three-round controller can request another generation. A future supported native route would need both `--output-schema` and `--output-schema-retries 0`, and would need to validate `structured_output` independently.

For this route the JSON Schema is prompt guidance, **not provider-enforced generation**. The verified Tirion result must contain text in `final_text`; no other field is interpreted as a proposal. A single whole-answer triple-backtick block with `json` or no language tag can be unwrapped. Prose, multiple blocks and syntax repairs are not accepted. The enclosed text still passes the same strict schema, duplicate and AST checks. `responseDigest` covers the trimmed parser input; for a recognized wrapper `rawResponseDigest` additionally covers the trimmed original answer. Only validated proposal data can be saved alongside the guard.

`attempts[].diagnostic` distinguishes `EMPTY_RESPONSE`, `MARKDOWN_WRAPPED_JSON` (informational if validation passes), `MALFORMED_JSON`, `UNEXPECTED_RESPONSE_FIELD`, `SCHEMA_VALIDATION` and `UNSUPPORTED_PROVIDER_CAPABILITY`. Diagnostics do not quote answers, arbitrary field names or provider error text. A failed envelope or provider refusal cannot supply a proposal. Run `adccf3cc-e643-43ef-aee8-a4ce1184177d` exercised the single-fence path successfully. That does not establish what caused the older `FORMAT` failures.

## Publication checks

The framework passed `npm.cmd run build`, `npm.cmd run typecheck` and `npm.cmd test` (130 tests in 13 files). These repository checks include expected baseline failures and rejection of false fixes. They are separate from the candidate's own 130-test receipt and do not certify another repair or a remote gate. To reproduce the baseline conflict independently, run `npm.cmd run scenario -- SC-008 42` from the checkout root. The sample is intentionally defective.

Publish the source, contract, tests, blank environment template and documentation only. The run IDs above reference private local evidence, not files distributed with the repository. Keep `.env`, `runs/` contents other than `.gitkeep`, SQLite databases, per-run proposals, model records, logs, local agent settings, dependencies and generated build output out of Git. Publishing the workflow does not publish or merge a candidate. The baseline revision hashes exact source bytes. `.gitattributes` keeps `sample-app/*.ts` at LF even on Windows checkouts with `core.autocrlf=true`; changing the baseline or relaxing its digest check is not part of publication.

## Windows PowerShell 5.1

Use Node 24 and the locked dependencies (`npm.cmd ci` on a fresh checkout). Start local Ollama, confirm `ollama list` includes `gemma4:e4b-it-q4_K_M`, and set `DEJAVU_MODEL=ollama:gemma4:e4b-it-q4_K_M` in the local `.env`. Phase 3 accepts only that route and the [measured sample revision](phase-2.md#measured-baseline). Do not start a separate booking server. All fixtures, charges, confirmations and refunds are local and synthetic.

### Complete autonomous cycle (normal host PowerShell only)

From the checkout root **outside Tirion**, with the same standard Tirion installation used for the trial:

```powershell
npm.cmd run autonomous:host
```

This creates a new workflow UUID and requests fresh generation only for a reproducible incident. It does not load the trial's patch, apply a change to the checkout, publish, scan or merge. Allow time for local model calls and candidate tests. The private `summary.json` names the attempt receipt and patch relative to `runs/autonomous/<id>/`. Terminal reports show allowlisted IDs, status, scenario metrics, invariant names, attempt and test counts, and diagnostic categories. Raw diagnostics, model text, request and customer data, paths, guard source and proposal JSON stay out of CLI output. Use the private receipts for detailed investigation. Inspect `verification`, `sonarGate` and `mergeEligible` rather than inferring success from model output.

```powershell
# Replace this value with the new workflow UUID, not a booking or isolated trial UUID.
$id = 'YOUR-WORKFLOW-UUID'
npm.cmd run autonomous:status -- $id
npm.cmd run autonomous:incidents -- $id
npm.cmd run autonomous:verdicts -- $id
npm.cmd run autonomous:resume -- $id
```

Use `autonomous:resume` after interruption rather than starting another run. A host run must be resumed in normal host PowerShell: it can continue generation. The mode is recorded in `run.json` and checked against Omega's journal. Runs created under the earlier contract are read-only. Changing mode on an existing journal is refused. `autonomous:host`, `autonomous` and `autonomous:resume` print the run ID and a JSON summary. Exit `1` includes a blocked or rejected outcome; check the receipt, not just the process status. `status` also lists individual activity checkpoints. Incident and verdict files appear after their respective activities. `npm.cmd --silent run ...` removes npm banners when parsing JSON. Inspection does not need a provider and does not execute a repair.

### Advisory mode and checks

```powershell
npm.cmd run autonomous
npm.cmd run autonomous:drill
npm.cmd run typecheck
npm.cmd run build
npm.cmd test
npm.cmd test -- tests/phase3.test.ts
```

`autonomous` and `autonomous:drill` do not enable repair generation. `autonomous:drill` creates a **new live advisory run**, waits for the committed SC-003 checkpoint, kills the isolated workflow process and continues in the parent. Exit `0` means the recovery assertions passed, **not** that an application repair passed. This is separate from SC-003 itself, which kills an HTTP server after a booking commits. Tests use real local workers and SQLite but do not need model access or invoke Tirion. Typecheck includes Phase 3. The build still emits the Phase 1 CLI; the other commands run TypeScript directly on Node 24.

## Agent contract and trust boundaries

- **Scout** reads the contract, POST routes and SQLite tables. It considers prior same-revision incident IDs and optional local Sonar context. Its Gemma response prioritizes a scenario; the validated plan covers all eight IDs, risk, operations, invariant names, reasons and previous references. No model can remove a required scenario.
- **Echo** consumes the plan through Omega `priorResults`. Each scenario is a separate activity with its own Phase 2 run, workers, HTTP replies, checkpoint evidence and SQLite file. Only the deterministic oracle records a violation. Duplicate bookings for one retried request are grouped by revision and defect so related scenarios do not generate redundant repairs. A cross-customer disclosure with no duplicate row is still a violation. The model explains the measurements.
- **Mender** receives the grouped records, reproduction commands and explanation. Gemma recommends a strategy; that text is neither a patch nor proof of a fix. Only host mode invokes the same isolated `mend` operation as the successful trial. For grouped retries it sends selected SC-003 measurements and the matching reproduction command, compact related observations, advice and correction feedback. Each numbered Omega round permits one generation, **at most three per incident**, not three nested retry loops. An invalid answer or rejected candidate can lead to another round with feedback. Duplicate patch digests are refused. Unavailable, unsafe or uncertain execution stops; exhaustion requires human review. `attempts: []` means no external repair ran.
- **Skeptic** consumes Mender's result. It reopens every baseline SQLite file read-only, compares it with the journal and Phase 2 JSONL, recomputes contract checks and verifies the restart evidence. With no execution it reports `BLOCKED`, not candidate passes. Its model explains the deterministic result. For an actual proposal the verification path checks the patch and entire isolated tree, copies the trusted verifier and tests into a separate tree, runs all eight scenarios, rechecks the databases and requires typecheck and the automated regressions. No code from the candidate is imported by the orchestrator.

Possible verdicts: `REJECTED` for violations or prohibited changes, `BLOCKED` for missing execution or incomplete checks, `REQUIRES_HUMAN_REVIEW` for uncertain effects or exhausted attempts, and `ACCEPTED_LOCALLY` only after passing independent checks. A local pass leaves `sonarGate: pending` and `mergeEligible: false`. Only authenticated, matching project/revision evidence can satisfy the existing SonarQube gate. There is no scanner, automatic merge, push or dashboard here.

Optional `runs/sonar-findings.json` is a local export with `applicationRevision` and an `issues` array containing `file` and `rule`. Only the pinned sample revision, `sample-app/{app,store,cli}.ts` and TypeScript rule IDs are considered. Missing findings are not evidence of a clean scan. The export never authorizes a gate decision.

## Checkpoints and evidence

`runs/autonomous/<id>/omega.sqlite` is the Omega 1.9.0 durable activity journal. `run.json` freezes the survey, route and sample revision. `owner.sqlite` holds an exclusive driver transaction released by process exit. Recovery uses `planOmegaDurableTaskRecovery` and the original epoch and step IDs. Successful activities replay; only an exclusive successor can take over an interrupted activity. Failed journal steps require review. A partially completed scenario may need a fresh fixture. Cached model answers are input-bound. Mender reserves `<incident>-<round>/` before launch. After interruption it checks for an existing receipt before another model call. A completed proposal must pass the patch and scope audit; an empty reservation or orphaned patch without a receipt requires review, never a blind retry. Skeptic reopens previously completed scenario evidence and regression receipts. Replaying an acceptance also rechecks the patch, candidate copy, saved verdict and databases without re-running external operations. There is no general exactly-once guarantee for an external process.

- `progress.json` and `summary.json`: checkpoint times, completed scenarios, incident IDs, attempts, verification, pending action and gate status. The summary is regenerated on resume. `drill.json` retains the original kill/replay result.
- `events.jsonl`: timestamped process IDs, handovers, model execution digests and durations, scenario references, decisions, checkpoints and recovery. The journal, not the event stream, controls replay.
- `plan.json`, `incidents.json`, `verdicts.json` and per-activity `.model.json`: local structured evidence and advisory responses. The event stream excludes raw prompts, credentials and child errors. Keep `runs/` private. The workspace and its storage are trusted to the local account, not protected from a hostile concurrent writer.
- For a scenario's independent inspection, use its booking `runId` in `npm.cmd run results -- <booking-uuid> SC-003`. Do not use the workflow UUID there.

## Earlier advisory Omega recovery run

Workflow `28cc35da-9658-4761-acee-22d1d5e29e44`, seed 42, sample `sha256:b3ed61468cbeb0424c981336ce7572bf137bd84a614bbf9b92d9da00da8737c8`. All four Omega SDK calls returned nonempty Gemma responses. Scout prioritized SC-003. Echo grouped SC-003, SC-002 and SC-007 as critical incident `INC-23a68fb9a525dd79`. Mender supplied advice only. Skeptic confirmed all seven baseline snapshots and reported `BLOCKED` with zero candidates.

The last column is from the **separate accepted host trial** below, not a repair generated by this advisory run.

| Scenario | Baseline | Baseline bookings / payments | Baseline seats left | Isolated candidate (bookings / payments; seats left) |
| --- | --- | ---: | ---: | --- |
| SC-001 Normal | PASS | 1 / 1 | 9 | PASS (1 / 1; 9) |
| SC-002 Duplicate | VIOLATION | 2 / 2 | 8 | PASS (1 / 1; 9) |
| SC-003 Crash and retry | VIOLATION | 2 / 2 | 8 | PASS (1 / 1; 9) |
| SC-004 Final seat | PASS | 1 / 1 | 0 | PASS (1 / 1; 0) |
| SC-005 Distinct purchase | PASS | 2 / 2 | 8 | PASS (2 / 2; 8) |
| SC-006 Repeated cancellation | PASS | 1 / 1 | 10 | PASS (1 / 1; 10) |
| SC-007 Delayed retry | VIOLATION | 2 / 2 | 8 | PASS (1 / 1; 9) |

Each retry violation charged 100,000 instead of 50,000 paise. The drill killed PID 384 after Scout and SC-003 committed. PID 25540 replayed both and completed the remaining work. A later offline CLI resume replayed all 11 activities and exited `1` with `BLOCKED`. The test suite passed 39/39 in 10 files; build and typecheck passed.

**Controlled negative test, not Tirion output:** `tests/fixtures/false-fix.ts` deliberately suppresses all further purchases by the same customer. It passes crash replay but fails SC-005 (`subsequentBooking`): one booking instead of two. The false-fix test requires `REJECTED`. Another test deletes confirmations only in a disposable database and requires independent verification to detect the changed evidence.

## Successful isolated host trial — independently checked

Run `2a79518a-6e2b-497e-b0e9-afb6b06f8283` recorded a completed Tirion invocation on its first attempt: exit `0`, one model step, 245,534 ms. The only changed file was **the isolated copy** of `sample-app/store.ts`. The generated guard looked up an existing booking by request ID inside the transaction before the inventory update. It returned the original booking on a retry. The saved response digest matches the guard; neither that guard nor the patch is built into the workflow.

| Evidence | Value |
| --- | --- |
| Baseline source digest | `sha256:b3ed61468cbeb0424c981336ce7572bf137bd84a614bbf9b92d9da00da8737c8` |
| Candidate source digest | `sha256:8227ccfb244322ec919b27dd179496b453f336ae92307be95c8f88efc9cbaa35` |
| Patch digest | `sha256:4f2ce70f0c5c1e6df738cf445641825523fbf41f67ec1ce16cd1e1312742f08f` |
| Skeptic | `ACCEPTED_LOCALLY`; all seven passed, scope passed |
| Saved regression receipt | 75/75 passed; typecheck passed |
| Remote gate | `pending`; `mergeEligible: false` |

The read-only review checked `incident.json`, `trial/attempt.json`, `trial/proposal.patch`, `trial/check/runs/regressions.json` and `verdict.json` below this run's directory. It matched the working copy to the patch, confirmed both candidate source digests, compared the baseline and all seven candidate database snapshots to the saved events, and reran the independent oracle over the rows, HTTP replies and checkpoints. The regression result is from the saved receipt, not a claim that this review regenerated the repair.

In the trial's own baseline SC-003, the restarted worker returned booking 2 and two payments totaled 100,000 paise. The candidate survived the same post-commit `SIGKILL`, returned booking 1 and retained one 50,000-paise payment and nine seats. SC-005 returned IDs 1 and 2 for distinct requests. These measurements do not establish remote quality-gate approval: a local source hash is not a SonarQube analysis revision.

## Isolated trial command and earlier failures

Previous trial `f8dc4763-ff90-488f-af10-e875f32401ce` ran SC-003 and submitted the evidence and source to the hardened Tirion launcher. Tirion `0.5.0.983+a793bae22837` failed with `tool-output root claim failed` / `os error 6` / `handle is invalid`, exit 1, zero model steps and no changed files. This was not a successful repair. The earlier [host help result](phase-1-validation.md) does not establish repair capability.

Independent host run `41e1255e-339a-4a0a-9c49-5062d9437279` did **not** hit OS error 6. Tirion exited 0 with one model step, but the guard was `invalid` and the verdict was `REJECTED` with no changes. Only the response digest and the old generic diagnostic were retained, so the exact rejected construct cannot be recovered. A completed prompt is not an accepted patch.

For a separately authorized future trial in **normal host PowerShell**, from the repository root:

```powershell
npm.cmd run repair:trial
```

Do not run this in a nested Tirion session. The command creates a separate trial UUID and disposable source copy. It does not resume or unblock an autonomous run. The launcher uses the fixed canonical executable, disposable home, filtered environment, explicit Ollama Gemma route, stdin prompt, `--deny-tool '*'`, `fail-on-ask`, no subagents, a 240-second CLI and 255-second parent limit. It requires a completed model-backed result. Only Tirion's validated JSON decisions can supply a new proposal. A restricted TypeScript guard is the sole permitted insertion inside the copied `sample-app/store.ts` transaction; no model-supplied paths or arbitrary commands are accepted. New files, extra directories, redirects and unrelated edits invalidate the workspace. The trial and host workflow use this same generator, scope audit and independent candidate verifier.

A host trial allows **three total generations**, not three retries. Only an `invalid` response is corrected. Each correction gets a fresh isolated copy, the same evidence and previous validation feedback. A proposed patch goes directly to independent verification; unavailable, unsafe or uncertain execution stops immediately. The separate host workflow owns its own three-round limit and calls the single-generation operation directly.

The CLI prints the run UUID and a JSON record for each round. In `runs/autonomous/<uuid>/`, inspect `incident.json`, `trial/attempt.json` and, if needed, `trial-2/attempt.json` and `trial-3/attempt.json`. A rejection reports the first failed rule and correction guidance. Schema diagnostics can identify a zero-based JSON location such as `rules[0].where[1]`; AST diagnostics use one-based line and column in the rendered guard. No unvalidated source or raw compiler message is passed back. The autonomous workflow can supply a previously validated proposal rejected by Skeptic as data on a later round. The final receipt names the folder checked by Skeptic. Only a materialized proposal has a `proposal.patch`; inspect the run's `verdict.json` separately. No personal Tirion home, hosted API key or change to the original app is required.
