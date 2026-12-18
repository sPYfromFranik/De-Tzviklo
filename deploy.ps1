param([switch]$Resume, [string]$WorkerUrl)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$env:WRANGLER_SEND_METRICS = 'false'
function Run-Wrangler {
    & npx.cmd --yes wrangler@latest @args
    if ($LASTEXITCODE -ne 0) { throw "Wrangler failed (exit $LASTEXITCODE)." }
}
if ($Resume) {
    if (-not $WorkerUrl) { $WorkerUrl = (Read-Host 'Enter the existing Worker HTTPS URL').TrimEnd('/') }
    Write-Host 'Continuing setup of the existing Worker (no login or redeploy).'
} else {
Write-Host 'Sign in to Cloudflare in the browser when prompted.'
Run-Wrangler login
Run-Wrangler whoami
Write-Host 'Deploying de-tzviklo-42 (SQLite Durable Object; Workers Free compatible).'
& npx.cmd --yes wrangler@latest deploy | Tee-Object -Variable deployLog | Out-Host
if ($LASTEXITCODE -ne 0) { throw 'Deployment failed.' }
$match = [regex]::Match(($deployLog -join ' '), 'https://de-tzviklo-42\.[a-z0-9-]+\.workers\.dev/?')
if ($match.Success) { $workerUrl = $match.Value.TrimEnd('/') } else {
    $workerUrl = (Read-Host 'Paste the deployed https://de-tzviklo-42...workers.dev URL').TrimEnd('/')
}
}
if ($workerUrl -notmatch '^https://[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$') { throw 'Unexpected Worker URL.' }

do {
    $secure = Read-Host 'Copy ONLY the token from BotFather, then press Enter WITHOUT pasting (or paste here, hidden)' -AsSecureString
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { $token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr).Trim() }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr); $secure.Dispose() }
    if ($token -notmatch '^\d+:[A-Za-z0-9_-]+$') {
        $token = ([string](Get-Clipboard -Raw)).Trim()
    }
    if ($token -notmatch '^\d+:[A-Za-z0-9_-]+$') {
        Write-Host 'Invalid token format. Copy the complete token, including the colon, and try again.' -ForegroundColor Yellow
    }
} until ($token -match '^\d+:[A-Za-z0-9_-]+$')
$setup = (& node.exe -e "process.stdout.write(require('node:crypto').randomBytes(24).toString('hex'))").Trim()
if ($setup -notmatch '^[a-f0-9]{48}$') { throw 'Could not generate setup secret.' }
try {
    # Deploy both secret bindings in a single version; do not print or save the JSON.
    $secretJson = @{ BOT_TOKEN = $token; SETUP_CODE = $setup } | ConvertTo-Json -Compress
    $secretJson | & npx.cmd --yes wrangler@latest secret bulk
    if ($LASTEXITCODE -ne 0) { throw 'Secret upload failed.' }
} finally {
    Remove-Variable token,secretJson -ErrorAction SilentlyContinue
}

$result = $null
Write-Host 'Waiting for the new Worker version to become active...'
for ($attempt = 1; $attempt -le 12; $attempt++) {
    try {
        $result = Invoke-RestMethod -Method Post -Uri "$workerUrl/setup" -Headers @{ Authorization = "Bearer $setup" } -TimeoutSec 60
        if ($result.ok) { break }
    } catch {
        $status = 0
        if ($_.Exception.Response) { $status = [int]$_.Exception.Response.StatusCode }
        if ($status -notin @(0,403,429,500,502,503,504) -or $attempt -eq 12) {
            throw "Webhook setup failed (HTTP $status). Do not share your token."
        }
        Write-Host "Worker not ready yet (HTTP $status, attempt $attempt/12); retrying in 5 seconds."
    }
    if ($attempt -lt 12) { Start-Sleep -Seconds 5 }
}
if (-not $result.ok) { throw 'Webhook setup failed.' }
Write-Host ''
Write-Host 'Webhook registered. In your private Telegram chat with the bot, send:' -ForegroundColor Green
Write-Host "/start $setup" -ForegroundColor Cyan
Write-Host 'Then send /refresh. Keep the setup code private.'
Write-Host "Worker: $workerUrl"

