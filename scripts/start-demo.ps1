# Starts the demo cafe on this computer: settings, containers, sample data, browser.
# It is safe to run again. It keeps your .env file and your data.
Set-Location (Join-Path $PSScriptRoot "..")

function Stop-WithMessage($message) {
    Write-Host ""
    Write-Host $message -ForegroundColor Red
    exit 1
}

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Stop-WithMessage "Docker Desktop is not installed. Install it, restart the computer, then run this again."
}
docker version --format "Docker {{.Server.Version}} is running."
if ($LASTEXITCODE -ne 0) {
    Stop-WithMessage "Docker Desktop is not running. Open it, wait until it says it is running, then run this again."
}

if (-not (Test-Path .env)) {
    $text = Get-Content .env.example -Raw
    $text = $text.Replace("change-me-database-password", [guid]::NewGuid().ToString("N"))
    $text = $text.Replace("change-me-session-secret", [guid]::NewGuid().ToString("N") + [guid]::NewGuid().ToString("N"))
    $text = $text.Replace("change-me-sample-password", "demo-pass-2026")
    Set-Content .env $text -Encoding ascii -NoNewline
}
$port = (Select-String -Path .env -Pattern "^APP_PORT=(\d+)").Matches[0].Groups[1].Value
$site = "http://localhost:$port"

Write-Host "Starting. The first time takes a few minutes."
docker compose up -d --build
if ($LASTEXITCODE -ne 0) { Stop-WithMessage "The app could not start. The reason is in the lines above." }

# Wait up to 60 seconds until the app answers.
$ready = $false
for ($i = 0; $i -lt 30 -and -not $ready; $i++) {
    Start-Sleep -Seconds 2
    try { Invoke-WebRequest "$site/health" -UseBasicParsing -TimeoutSec 2 | Out-Null; $ready = $true } catch { }
}
if (-not $ready) { Stop-WithMessage "The app does not answer. To see why, run: docker compose logs app" }

docker compose exec app npm run -s sample-data
if ($LASTEXITCODE -ne 0) { Stop-WithMessage "The sample data was not added. The reason is in the lines above." }

Write-Host ""
Write-Host "Ready: $site" -ForegroundColor Green
Write-Host "Username: demo-owner, demo-cashier or demo-kitchen"
Write-Host "Password: SAMPLE_PASSWORD in the .env file"
Start-Process $site
