# Phase 1 verification and Tirion startup diagnosis

## Omega: verified separately

Omega 1.9.0 completed the SDK Scout → Echo handover with local Ollama model `gemma4:e4b-it-q4_K_M`. For execution `b6aae67b-5811-4785-a729-c35614d9fe6c`, the original receipt reported two successes, two journaled activities and no replays. Inspection confirmed the model identifier and nonempty answers on both records. Scout identified duplicate rows as the risk; Echo related the observed single row to the uniqueness requirement. The fixture, not the model, asserted the insert counts.

A fresh CLI process recovered this **completed** run without network access: two successes, two replays, zero failures. All journal fields, including the responses and timestamps, compared equal before and after. This is distinct from the isolated worker-kill tests, which use offline activities. No inference or application repair is needed to replay those completed steps. The database and execution logs are local, not part of the checkout.

## Tirion: host headless help verified; automated repair pending

**Host PowerShell (owner-verified).** The project owner added the installed Tirion directory to the host process's `PATH` and ran `npm.cmd run check:tirion` from the repository root. The unchanged probe returned:

```json
{"passed":true,"exitCode":0,"outcome":"completed","hasAnswer":true,"diagnostic":[]}
```

This verifies a non-interactive local help response with the probe's disposable home, filtered environment, permission controls and timeouts. It does not verify provider authentication or source editing. Automated repair remains pending until Mender delegates a real isolated repair and the resulting change is independently checked.

**Nested PowerShell (agent-observed).** On Windows with PowerShell 5.1 and Tirion `0.5.0.983+a793bae22837`, `npm.cmd run check:tirion` returned exit 1, `outcome.status=failed`, no answer, and `tool-output root claim failed: The handle is invalid. (os error 6)`. The exact `/help headless` topic is local. The check requires exit 0, a completed result and the expected help in `final_text`; a result file alone is not a pass.

| Comparison | Observed | What it establishes |
| --- | --- | --- |
| Working session vs. nested CLI | The interactive session works. The shell had redirected streams and sandbox indicators, but no explicit home, user settings path or session directory override. The parent process environment was not directly visible. | It is not valid to equate the sandbox shell's environment with that of the interactive host. |
| Normal vs. disposable storage discovery | `tirion storage paths --json` identified the same workspace ID but distinct homes. The normal home resolved outside the checkout. Changing `LOCALAPPDATA` alone did not move it under `runs/`. | An explicit absolute `TIRION_HOME` reliably contained the probe. We did not run a prompt against the personal home or copy user settings or credentials. A dependency on the home or host context remains possible. |
| Environment | Both the Node allowlist and a native PowerShell launch inheriting ordinary shell variables failed with the same claim error. Both redirected home and temp storage to the checkout. | Environment filtering by Node alone does not explain the error. |
| Windows handles | Node pipes, regular file descriptors and PowerShell `Start-Process` with a separate console and a structured result file all failed at the same stage. | The failure is not specific to redirected stdin, stdout or stderr. This does not identify the internal handle that failed. |
| Storage permissions | In the exact disposable `cache/tool-outputs` directory reported by Tirion, directory creation, file open, byte-range lock/unlock and delete-on-close succeeded. The subsequent CLI failure named that same pre-created directory. | An ordinary file-write or byte-range lock denial was not reproduced. A specialized directory claim can use different operations. Error 6 is not an access-denied result. |

**Conclusion:** the same Node probe succeeded on the host, so neither the wrapper, temporary home nor filtered environment alone always causes the failure. The nested CLI resolved and started, then failed during tool-output initialization. The comparison does not isolate a single variable: the host launch context and `PATH` differed. It does not establish a `PATH` fix, an upstream bug, a sandbox defect or a known fixed release. No permission changes, installation changes, process injections or alternate success criteria were used.

## Official documentation and public issue check

The [headless reference](https://www.tirioncode.com/reference/automate/headless/) and [headless troubleshooting guide](https://www.tirioncode.com/reference/automate/headless-details/) describe the supported prompt, timeout and result handling. The reviewed material did not identify a fix for this root-claim failure. The GitHub CLI was unavailable; the public [Tirion issue list](https://github.com/tirioncode/tirion/issues) and indexed searches did not surface a matching OS error 6 report. This is not an exhaustive search of closed or private issues.

The visible Windows report (#6) concerns a missing `tirion-sandbox-spawner.exe` in the 0.5.0.983 installer archive. That issue number is unrelated to Windows error code 6. The [installation guide](https://www.tirioncode.com/reference/getting-started/install/) describes the helper as starting sandboxed shell commands. No helper was visible directly beside the PATH launcher here, but the release can keep binaries in a versioned directory. With a disposable home, `tirion doctor --json --only sandbox` reported `ok: true`, zero failures, `sandbox: ok` (MXC process container), `sandbox:binary: ok`, and one `sandbox:session` warning. The diagnostic did not report a missing helper. This does not demonstrate that the installer issue caused the headless startup failure, or that reinstalling would fix it.

## Supported next steps

1. Use host PowerShell for the verified help probe. Confirm `Get-Command tirion` resolves the intended installation, then run `npm.cmd run check:tirion` from the checkout root. Preserve the isolation and timeout settings. Report any nested failure separately rather than substituting a host result.
2. Check the installed release with `tirion update check --json` and compare `data.current_version` and `data.latest_version`. No update was installed. With a supported updated or separate Linux/macOS CLI installation, rerun the identical probe before enabling any automated delegation. Neither is a verified fix.
3. Do not treat the host help response or interactive output as Mender verification. Require a separate end-to-end repair test before enabling automated edits. For escalation, search the [official issue tracker](https://github.com/tirioncode/tirion/issues) for the exact error. Include the version, OS, isolated reproduction, and sanitized findings above. Do not upload a personal home, credential files, raw JSONL or a private diagnostic archive. No issue was filed or matched to this failure here.

References: bundled Tirion help for `0.5.0.983+a793bae22837`, `docs/external/automate/headless.md` and `headless-details.md` (terminal record and local help), `getting-started/platforms.md` and `workflows/storage.md` (home and storage), `sandbox/windows.md` (host differences), `cli/maintenance.md` (update check), and `security/telemetry-and-feedback.md` (reporting). These are documentation references, not evidence that a maintainer has confirmed the defect.
