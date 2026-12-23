# Discord review companion

The companion reads a selected local campaign on the laptop. It needs Node 24, the project's dependencies and an internet connection. No public callback endpoint or dashboard login is involved.

1. From the repository root, install with `npm.cmd --prefix discord ci`. Create `discord/.env.local` with DISCORD_GUILD_ID and DISCORD_CHANNEL_ID on separate lines as NAME=value. Use the two numeric IDs from the Discord channel URL.
2. In the [Developer Portal](https://discord.com/developers/applications) create a dedicated bot. Leave Interactions Endpoint URL empty for Gateway delivery. Install in the server with bot scope. Use a private text channel with View Channel denied to @everyone. Allow the bot View Channel, Send Messages, Embed Links and Read Message History. Limit the other roles that can see the channel. Enable All Messages notifications for that channel on the owner's phone.
3. In PowerShell run the commands below from the repo root. Enter the token only at the hidden local prompt. Keep the bot terminal open. Never share or record the token. The token is held in the process environment during execution.

```powershell
.\discord\connect.ps1 preview
.\discord\connect.ps1 check
.\discord\connect.ps1 demo
```

Preview reads the recorded overnight campaign locally. Check contacts Discord without sending messages. Demo posts a clearly labelled rehearsal card and summary for the completed overnight campaign. The evidence link opens the public recording. Only the server owner can respond. Use a separate terminal for status.

```powershell
.\discord\connect.ps1 status
.\discord\connect.ps1 watch -Campaign YOUR-ACTIVE-CAMPAIGN-UUID
```

Watch polls a running campaign five seconds after each sweep and sends a summary upon completion. Use one bot process at a time. A request is deduplicated per mode, campaign, channel, incident, candidate and patch. Repeating a demo will not resend its cards. Use the original message. A failed or superseded candidate cannot receive a fresh decision. The bot must be online for button clicks to work. A process crash during message delivery can require manual reconciliation.

The private channel receives identifiers, candidate and patch digests, local test counts and aggregate results. No source, patch contents or raw logs are sent. Only approve after reviewing the exact patch. Decisions live in runs/discord-reviews.sqlite. Restart the local dashboard server after installing this update and refresh Morning Report to see them. The public recording excludes private history. For a completed campaign only, the exporter can include a later approved rehearsal's UTC time and independently verified candidate digest. It matches the incident and patch to the latest verification and exports no Discord identifiers. Review decisions are advisory. They never edit historical data, stop or resume the campaign, approve a release, bypass exact-commit SonarQube checks, or merge code.

## Automatic morning handover

Run `.\discord\connect.ps1 auto` once before the shift. Keep this PowerShell session open, online and awake. Start the campaign in another window as usual. Auto mode watches active and future campaigns targeting at least six hours. No campaign ID is needed. It posts a report when each shift closes, including incomplete outcomes. It does not start a campaign or send empty daily reminders.

The first activation sets a per-channel cutoff. Subsequent starts catch up on eligible shifts closed since then. Delivery receipts suppress repeats. Use preview for historical evidence. Temporary errors retry five seconds after each sweep. The delivery reservation expires after five minutes if the bot crashes. A stable nonce helps Discord recognize short-term retries; it is not an unlimited exactly-once guarantee after a crash. Check Discord and `status` before retrying an uncertain send. Old delivery receipts without timestamps prevent repeat reports but do not supply a delivery time. Unreadable or still-running campaigns wait for readable terminal evidence. The timestamps in the report use UTC. Only aggregate counts, fixed descriptions of booking failures, decision counts and the campaign ID are included in the handover.

## Ask about the latest shift

In auto mode the server owner can mention the bot in the configured private channel and ask for the morning report. For ordinary messages enable Message Content Intent in the Developer Portal before starting auto. In that mode every new owner message in this channel is treated as a question. Keep unrelated or confidential messages elsewhere.

The report comes from the latest closed shift targeting six hours or longer. Questions use local Gemma through Ollama, with two recent turns held in memory for up to ten minutes of inactivity. Use `ollama list` to verify `gemma4:e4b-it-q4_K_M` is available on the local server (port 11434). Gemma receives only the routing prompt and bounded recent questions and topic labels, not logs or credentials. A validated label chooses a fixed answer based on the campaign. Full report requests work without inference. An outage or malformed model response falls back to the report. Be specific if a follow-up is misclassified. No chat response can record an approval or run a command. Older messages are not replayed.

## Manual sharing

Start auto mode and keep the private dashboard pairing code off screen recordings. On this laptop open Morning Report, choose Send to Discord, paste the pairing code and select Pair and send. Permit local network access when prompted. Pairing lasts for the tab session or until the bot restarts. The Discord token stays in the bot. Only a closed campaign ID is accepted. The bot rebuilds the report from local evidence, ignores browser-supplied content and checks the private destination before sending. Manual copies are independent of scheduled deliveries and do not create approval cards.

The production static hosting policy must allow http://127.0.0.1:4198 in connect-src for paired browsers. Only the production origin and designated local dashboard ports are accepted.
