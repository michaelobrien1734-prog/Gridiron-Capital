# Runs the daily update from this PC against the hosted (live) database.
# Optional: run the daily update from this PC against the hosted database (e.g. from a Windows scheduled task). The GitHub Action in .github/workflows/daily.yml can do this too.
# Log of the last run: logs\daily-last.log
$ErrorActionPreference = "Continue"
$app = Split-Path -Parent $PSScriptRoot
Set-Location $app

$line = Get-Content (Join-Path $app ".env") | Where-Object { $_ -match '^\s*HOSTED_DATABASE_URL\s*=' } | Select-Object -First 1
if (-not $line) { throw "HOSTED_DATABASE_URL is missing from .env" }
$env:DATABASE_URL = (($line -split '=', 2)[1]).Trim().Trim('"').Trim("'")

New-Item -ItemType Directory -Force (Join-Path $app "logs") | Out-Null
$log = Join-Path $app "logs\daily-last.log"
"Started $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')" | Out-File $log -Encoding utf8
cmd /c "npm run daily >> `"$log`" 2>&1"
"Finished $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') exit=$LASTEXITCODE" | Out-File $log -Append -Encoding utf8
exit $LASTEXITCODE
