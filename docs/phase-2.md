# Phase 2 — ticket booking and reliability testing

This is a local failure lab, not a payment service. The **baseline deliberately lacks booking retry protection**. It stores `requestId` but does not look up a previous booking before reserving a seat. The application has no scenario-specific responses. Every accepted delivery runs a real SQLite transaction. The independent checks decide whether the result satisfies the contract.

## Run locally

Use Node.js 24, install the locked dependencies with `npm.cmd ci`, then run from the repository root:

```powershell
npm.cmd run sample:init
npm.cmd run sample:start
```

Both commands initialize `runs/booking.sqlite` if needed. Repeating initialization preserves existing bookings, refunds and seat counts. Stop the manual server with Ctrl+C. The API listens on loopback port 3000. Use synthetic data only; there is no authentication. No model, email, payment gateway or third-party account is involved.

| Method and route | Behavior |
| --- | --- |
| `GET /health` | Returns `200` with `status: ok`. |
| `GET /events` | Lists the College Festival (`college-fest`), ticket price, capacity and available seats. |
| `POST /bookings` | Accepts the JSON below for one seat. Returns the booking (`201`), `400` for invalid input or `409` when sold out. |
| `GET /bookings/:id` | Returns the stored booking, including its current status. |
| `POST /bookings/:id/cancel` | Cancels once, restores the seat and records one refund. Later calls return the cancelled booking (`200`). |

```json
{"eventId":"college-fest","customerId":"student-42","requestId":"request-42-1"}
```

Customer and request identifiers use 1–80 ASCII letters, digits, underscores or hyphens. Use the **same** request ID for a retry and a **new** one for another ticket, even for the same student. Booking IDs are positive integers. An invalid ID returns `400`; an unknown ID returns `404`.

The fixture starts with 10 seats. Each ticket costs ₹500 (50,000 integer paise), set by the server. `BEGIN IMMEDIATE` serializes writers. A conditional decrement, booking, simulated payment and confirmation commit together. A cancellation changes the booking from confirmed to cancelled, records the refund and releases the seat in one transaction. Original payment and confirmation rows remain for audit. A payment or confirmation is unique **per booking**; this alone cannot prevent two bookings for one request.

## Experiments and evidence

```powershell
npm.cmd run scenario -- SC-001 42
npm.cmd run scenario -- SC-003 42
npm.cmd run scenarios -- 42
npm.cmd run results -- <run-id>
npm.cmd run results -- <run-id> SC-003
```

Replace `<run-id>` with the UUID printed in the run summary. The final argument to a scenario command is an optional seed (0–2147483647); omission generates one. Reuse it to reproduce the request and customer IDs. The winner of a concurrent race need not be the same. No experiment needs the manual server. Workers have separate processes and ephemeral loopback ports. Each scenario starts from a new file; a reused fixture is a harness error. Phase 1 journal files are never inputs.

- `verification/contract.ts` loads [booking.yaml](../contracts/booking.yaml), written in the JSON subset of YAML 1.2. It derives expectations from the logical purchases, capacity and cancellation intent, not from the HTTP results.
- `verification/worker.ts` hosts the sample. Only this adapter imports application code. The post-commit pause is an injected callback, not a fault endpoint accessible to an HTTP client. `verification/exercise.ts` drives requests and coordinates the worker over IPC.
- `verification/state.ts` opens a separate, read-only database transaction. `verification/check.ts` compares rows, links, counts, individual amounts, totals, booking identities, responses, seat balances and refunds. A correct aggregate cannot conceal two incorrect payment amounts. No model decides the verdict.
- `runs/booking/<run-id>/events.jsonl` has one UTC record per scenario. It contains run and request IDs, seed, SHA-256 revision of the sample source, contract ID, process IDs, HTTP replies, checkpoint details, expected and observed data, duration, violations and outcome. The adjacent `SC-xxx.sqlite` files retain the source rows. `results` reopens each available database and reports `matchesDatabase`; a mismatch exits 1. Inspection is not a new experiment or a quality gate. Keep evidence private and out of Git.

**Scenario exit codes:** `0` all passed; `2` the harness completed but detected a reliability violation; `1` a harness or invocation error, which takes precedence over violations. Check the per-scenario `outcome` and summary `harnessPassed`. Treat missing evidence as inconclusive, not success. A harness error is not an application verdict.

## Worker storage boundary

`verification/storage.ts` anchors `runs/booking/` to the project installation, not a CLI argument or environment variable. The parent creates a fresh UUID v4 directory and exclusively reserves the scenario's SQLite file. It starts each worker in that directory **without command-line arguments**. The IPC startup message contains only an exact scenario ID (`SC-001` through `SC-007` originally, now including `SC-008`) and a pause flag. Capacity comes from the fixture contract.

Before opening SQLite, the worker checks that its working directory is the expected canonical run directory and derives the filename from the allowlist. The runner and results reader use the same checks, never the database path recorded in JSONL. Missing databases, redirected directories, non-regular files and multiply linked database, sidecar or evidence files are rejected. A restart or second concurrent worker opens the original reserved file; it does not allocate a fresh fixture. The standalone manual API continues to use `runs/booking.sqlite`.

These checks assume the local account controls the checkout and `runs/`. They are not an OS sandbox against another process with permission to replace files while SQLite is opening them.

## Measured baseline

These are historical Phase 2 measurements under `college-fest-v1`. Current `scenarios` runs also include the [Phase 3 conflicting customer check](phase-3.md#sc-008--conflicting-request-id-reuse), under `college-fest-v2`.

Seed `42`, application revision `sha256:b3ed61468cbeb0424c981336ce7572bf137bd84a614bbf9b92d9da00da8737c8`. The seven recorded snapshots matched the SQLite files. This is an example run, not a list of hardcoded verdicts. `B/P/C` means bookings, payments and confirmations. Monetary columns are gross totals in paise.

| ID | Experiment | B/P/C | Paid | Refunded | Seats left | Verdict |
| --- | --- | --- | ---: | ---: | ---: | --- |
| SC-001 | One purchase | 1/1/1 | 50000 | 0 | 9/10 | Pass |
| SC-002 | Repeat identical POST | 2/2/2 | 100000 | 0 | 8/10 | Violation |
| SC-003 | Kill after commit, restart and retry | 2/2/2 | 100000 | 0 | 8/10 | Violation |
| SC-004 | Two workers compete for the final seat | 1/1/1 | 50000 | 0 | 0/1 | Pass |
| SC-005 | Same customer, new request ID | 2/2/2 | 100000 | 0 | 8/10 | Pass |
| SC-006 | Cancel twice | 1/1/1 | 50000 | 50000 | 10/10 | Pass |
| SC-007 | Hold first response until retry returns | 2/2/2 | 100000 | 0 | 8/10 | Violation |

In SC-003 the parent waited for the committed request ID, sent `SIGKILL`, waited for exit and a dropped HTTP connection, then read the database **before** starting a new worker against the same file. SC-007 used a release signal instead of a timing guess. Both checkpoint snapshots preserve the original booking. In all three violation cases, booking IDs 1 and 2 shared `request-42-1`. The contract expected one booking, one 50,000-paise charge, one confirmation, nine remaining seats and the original ID on retry. SC-005 instead used distinct request IDs. SC-004 required a successful booking and a sold-out response, regardless of winner.

## Validation and boundaries

`npm.cmd run typecheck` covers `sample-app/`, `verification/`, the original source and tests. `npm.cmd run build` still emits the Phase 1 CLI in `dist/`; Node 24 runs the new TypeScript entry points directly. `npm.cmd test` checks the API, rollback, real crash recovery, evidence, verifier and the original Phase 1 behavior. The tests allow a correct future retry implementation to pass.

No autonomous edits, publishing, frontend or new SonarQube scanner are enabled. Restrict any future repair writer to `sample-app/`; do not grant it the contract, verifier, tests or evidence. Directory separation is not an OS sandbox. A repair will still need independent requirements, regressions and a trusted passing SonarQube gate for its exact project and revision. The source digest above is for local reproducibility, not a Cloud analysis revision. The host Tirion help probe is not proof of repair capability.
