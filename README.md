# DÉJÀ VU — The Autonomous Reliability Engineer

**Break. Repair. Verify. Resume.**

Team Sanshar · WeMakeDevs Night Shift · [Repository](https://github.com/SANDHIYAPRIYADHARSHINI/DEJA-VU)

DÉJÀ VU investigates duplicate requests, interrupted operations, process restarts and inconsistent database states. **Phase 2 adds a deliberately retry-unsafe local ticket API and an independent reliability harness.** All money movements and confirmations are simulated. The Phase 1 Omega probe remains separate. Neither phase performs autonomous repair.

## Quick start (Windows PowerShell)

Use Node.js 24 with npm. Run these commands from the checkout root. `npm.cmd` works without changing PowerShell script policy.

```powershell
npm.cmd ci
npm.cmd run typecheck
npm.cmd run build
npm.cmd test
npm.cmd run dev
```

The last command runs a one-shot **offline** probe. Copy `runId` from the receipt, then:

```powershell
npm.cmd run recover -- <run-id>
npm.cmd run dev -- daily
npm.cmd run check:tirion
```

Replace `<run-id>` with the actual ID. `node dist/cli.js probe` runs the built CLI. `daily` asks Omega whether the local probe is due, runs once if due, and exits. The next tick checks the previous scheduled completion in SQLite and refuses to bypass an unfinished run. This is a rolling 24-hour cadence, not a background service, wall-clock cron job or CI schedule. Use one scheduler caller at a time.

## Phase 2 — ticket booking and reliability testing

Run from the checkout root with Node 24. The scenarios launch their own loopback servers; you don't need to start the manual API or run a model first.

```powershell
npm.cmd run scenario -- SC-003 42
npm.cmd run scenarios -- 42
npm.cmd run results -- <run-id> SC-003
```

Use the printed booking run UUID in place of `<run-id>`. Omit the scenario ID from `results` to inspect the entire run. Each scenario keeps a separate SQLite file alongside `events.jsonl` under `runs/booking/<run-id>/`. The optional seed controls request and customer IDs.

**Read the verdict, not just the test count.** Scenario commands exit `0` when all checks pass, `2` for detected application violations, and `1` for a harness or invocation error. The baseline records a request ID but doesn't reuse its booking on retry. In the seed-42 run, SC-002, SC-003 and SC-007 each produced two charges for one logical request. A passing Vitest suite means the harness and regression tests worked, not that the sample is reliable.

For manual use, `npm.cmd run sample:init` initializes the persistent festival fixture without resetting existing data. `npm.cmd run sample:start` serves it on `127.0.0.1:3000`. See [Phase 2 usage, contract and measured results](docs/phase-2.md) and the [machine-readable contract](contracts/booking.yaml).

## Phase 1 — execution and recovery

- **Scout → Echo:** Omega Core runs two ordered `activity` steps. Scout describes the duplicate-request contract. Echo consumes the saved Scout summary and contract, attempts two inserts with one ID in a disposable in-memory SQLite table, and checks both change counts and the final row count. This verifies the fixture only. Offline workers are deterministic TypeScript functions, not language models.
- **Live mode** adds two SDK `runAgent` calls with distinct instructions and no tools. Scout's output is checkpointed before Echo receives it. The model explains the observations; it does not decide whether the database assertion passed.
- **Mender** will delegate bounded application edits to Tirion. **Skeptic** will run independent, immutable requirements and regressions and require a passing SonarQube gate. Neither performs repairs or verification of application patches yet.
- **State:** `runOmegaDurableTaskEpoch` writes activity inputs and results to `SqliteOmegaDurableTaskJournalStore` in `runs/checkpoints.sqlite`. `recover` uses `planOmegaDurableTaskRecovery` and the original task/epoch IDs. Successful activities replay their saved outputs. Unknown runs, unresolved or failed activities and changed model routes are refused. Investigate uncertain effects manually; this does not guarantee exactly-once external side effects. Keep the same contract version and model configuration when recovering.
- **Evidence:** `runs/events.jsonl` contains UTC timestamps, run and process IDs, steps and events. These are handler observations, not the commit record. The journal, not this log or `src/memory`, controls replay. The journal may contain model output; keep `runs/` private and local. Long-term repair memory is reserved, not populated.
- **Crash test:** `tests/recovery.test.ts` forks a worker, waits for its real SQLite save, kills it, then launches the CLI in a fresh process. It checks replay counts and handler starts by PID. A separate kill during an unresolved activity must not rerun it. Tests use isolated directories under `runs/`. Node 24 may print an experimental SQLite warning.

### Upstream patterns

These are design references from the published v1.0.1 cookbook, not claims that the example programs were executed. The code here uses the installed 1.9.0 APIs:

- [39 — Crash-safe workflow](https://github.com/future-agi/omega/blob/v1.0.1/examples/cookbook/39-crash-safe-workflow/index.mjs): restart from durable progress; here the checkpoint is an Omega SQLite activity record rather than a workflow graph file.
- [41 — Nightly scheduled agent](https://github.com/future-agi/omega/blob/v1.0.1/examples/cookbook/41-nightly-scheduled-agent/index.mjs): only advance the schedule after success. This probe uses the Core planner, not a queue daemon.
- [52 — Supervise CLI subagents](https://github.com/future-agi/omega/blob/v1.0.1/examples/cookbook/52-supervise-cli-subagents/index.mjs): isolate a worker's environment, bound execution and check the outcome. The Tirion probe is a direct invocation; an Omega-supervised repair worker is future work.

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
- **Automated repair — pending:** local help requires no model-backed repair. The host check does not verify Tirion provider credentials, Mender delegation, source edits or independent patch validation. No sandbox, permission or result checks were relaxed.

**SonarQube Cloud:** the repository was connected externally. No scanner properties or analysis workflow were present in this checkout. Check the project's [analysis method](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/automatic-analysis) and latest revision in Cloud before changing anything. Keep automatic analysis if already enabled; do not add a second scanner to CI. No scanner, GitHub Actions workflow or quality gate settings were added. `src/integrations/sonar.ts` requires project- and revision-matched evidence and passing requirements and regressions. It maps the [documented analysis payload](https://docs.sonarsource.com/sonarqube-cloud/discovering-sonarcloud/integrations/webhooks) only after trusted delivery: task `SUCCESS` alone is insufficient without quality gate `OK`. It does not receive, fetch or authenticate evidence yet. `SONAR_PROJECT_KEY` and `SONAR_TOKEN` are reserved for a future read-only integration. Never treat a missing analysis or a passing local test run as a Cloud gate pass.

**Deferred:** persistent repair knowledge, automated patching, enforcement of repair permissions, publishing and the frontend. Keep `contracts/`, `verification/` and regression tests outside any future repair write scope. The Phase 2 harness does not invoke Tirion or approve a repair.
