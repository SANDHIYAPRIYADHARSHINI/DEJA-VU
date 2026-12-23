param(
  [ValidateSet('check','demo','watch','preview','status','guided','auto')][string]$Mode = 'check',
  [string]$Campaign = ''
)
$ErrorActionPreference = 'Stop'
if ($Mode -eq 'watch' -and !$Campaign) { throw 'Supply -Campaign with the active campaign UUID.' }
$nodeArgs = @((Join-Path $PSScriptRoot 'bot.mjs'),$Mode)
if ($Campaign) { $nodeArgs += $Campaign }
if ($Mode -in @('preview','status')) { & node @nodeArgs; exit $LASTEXITCODE }
$secret = Read-Host 'Paste Discord bot token here (hidden, never saved)' -AsSecureString
try {
  $env:DISCORD_BOT_TOKEN = [System.Net.NetworkCredential]::new('', $secret).Password
  if ($Mode -eq 'guided') {
    & node (Join-Path $PSScriptRoot 'bot.mjs') check
    if ($LASTEXITCODE -ne 0) { return }
    $send = Read-Host 'Send one rehearsal review card and one overnight summary to your private Discord channel? Type YES to send'
    if ($send -eq 'YES') { & node (Join-Path $PSScriptRoot 'bot.mjs') demo }
  } else {
    & node @nodeArgs
  }
} finally {
  Remove-Item Env:DISCORD_BOT_TOKEN -ErrorAction SilentlyContinue
  $secret.Dispose()
}
