<#
.SYNOPSIS
    M5 owner verification script for Meo Cam Studio on Windows PowerShell 5.1.
.DESCRIPTION
    - Strictly ASCII-safe source so Windows PowerShell 5.1 parses cleanly with or without BOM.
    - Explicitly clears GEMINI_API_KEY in this process to prove 100% no-API-key operation.
    - Verifies:
      1. pnpm install & pnpm build (Vite Web UI production bundle + tsc --noEmit).
      2. pnpm test (all Vitest suites including Fastify Host/Origin security, path confinement, API & Range 206).
      3. pnpm studio:ui-e2e (Playwright Chromium full UI flow: Home, New, Vietnamese typing, Ctrl+S,
         keyboard shortcuts, Dark mode, System check, and screenshots saved under .tmp/m5-check/screenshots).
    - Continues after any failed check and writes docs/reports/m5.txt with PASS / FAIL / NOT RUN table.
#>

$ErrorActionPreference = "Continue"

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[Console]::InputEncoding = $utf8NoBom
[Console]::OutputEncoding = $utf8NoBom
$OutputEncoding = $utf8NoBom

# Clear GEMINI_API_KEY to prove 100% no-API-key operation
$env:GEMINI_API_KEY = ""

$brandName = "M" + [char]0x00E9 + "o Cam Studio"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot = (Resolve-Path (Join-Path $scriptDir "..\..")).Path
$reportDir = Join-Path $repoRoot "docs\reports"
$reportPath = Join-Path $reportDir "m5.txt"
$workDir = Join-Path $repoRoot ".tmp\m5-check"
$shotsDir = Join-Path $workDir "screenshots"

New-Item -ItemType Directory -Force -Path $reportDir | Out-Null
New-Item -ItemType Directory -Force -Path $shotsDir | Out-Null

$reportLines = New-Object System.Collections.Generic.List[string]
$results = New-Object System.Collections.Generic.List[object]

function Add-Log {
    param([string]$Text)
    $reportLines.Add($Text)
    Write-Host $Text
}

function Add-Result {
    param(
        [string]$Step,
        [string]$Status,
        [string]$Note
    )
    $results.Add([PSCustomObject]@{
        Step   = $Step
        Status = $Status
        Note   = $Note
    })
}

function Invoke-StepCommand {
    param(
        [string]$Title,
        [string]$FilePath,
        [string[]]$Arguments,
        [string]$WorkingDirectory
    )
    Add-Log ""
    Add-Log "------------------------------------------------------------"
    Add-Log "STEP: $Title"
    Add-Log ("CMD : " + $FilePath + " " + ($Arguments -join " "))
    Add-Log "------------------------------------------------------------"

    $previousLocation = Get-Location
    try {
        Set-Location -LiteralPath $WorkingDirectory
        $output = & $FilePath @Arguments 2>&1
        $exitCode = $LASTEXITCODE
        foreach ($line in $output) {
            Add-Log ([string]$line)
        }
        return @{
            Ok       = ($exitCode -eq 0)
            ExitCode = $exitCode
            Output   = ($output | Out-String)
        }
    }
    catch {
        $msg = $_.Exception.Message
        Add-Log "ERROR: $msg"
        return @{
            Ok       = $false
            ExitCode = -1
            Output   = $msg
        }
    }
    finally {
        Set-Location -LiteralPath $previousLocation.Path
    }
}

Add-Log "============================================================"
Add-Log ($brandName + " - M5 Windows Verification Report")
Add-Log ("Timestamp      : " + (Get-Date -Format "yyyy-MM-dd HH:mm:ss zzz"))
Add-Log ("Repo Root      : " + $repoRoot)
Add-Log ("PSVersion      : " + $PSVersionTable.PSVersion.ToString())
Add-Log ("GEMINI_API_KEY : <empty - no API key mode>")
Add-Log "============================================================"

$hasPnpm = $null -ne (Get-Command "pnpm" -ErrorAction SilentlyContinue)

if (-not $hasPnpm) {
    Add-Log "ERROR: pnpm not found in PATH."
    Add-Result "1. Install & Web UI build" "FAIL" "pnpm missing"
    Add-Result "2. Unit & Server tests" "NOT RUN" "pnpm missing"
    Add-Result "3. Browser UI E2E & Shots" "NOT RUN" "pnpm missing"
}
else {
    # Check 1: pnpm install + pnpm build (Vite Web UI bundle + tsc --noEmit)
    $resInstall = Invoke-StepCommand -Title "Check 1a: pnpm install" -FilePath "pnpm" -Arguments @("install") -WorkingDirectory $repoRoot
    $resBuild = Invoke-StepCommand -Title "Check 1b: pnpm build (apps/web + tsc)" -FilePath "pnpm" -Arguments @("build") -WorkingDirectory $repoRoot
    $webIndexPath = Join-Path $repoRoot "apps\web\dist\index.html"
    $hasWebDist = Test-Path -LiteralPath $webIndexPath

    if ($resInstall.Ok -and $resBuild.Ok -and $hasWebDist) {
        Add-Result "1. Install & Web UI build" "PASS" "apps/web/dist built and tsc --noEmit passed"
    }
    else {
        Add-Result "1. Install & Web UI build" "FAIL" ("install=" + $resInstall.ExitCode + ", build=" + $resBuild.ExitCode + ", dist=" + $hasWebDist)
    }

    # Check 2: pnpm test (includes M5 Fastify security, API, Range 206, startup recovery)
    $resTest = Invoke-StepCommand -Title "Check 2: pnpm test" -FilePath "pnpm" -Arguments @("test") -WorkingDirectory $repoRoot
    if ($resTest.Ok) {
        Add-Result "2. Unit & Server tests" "PASS" "vitest passed (all suites including M5 server)"
    }
    else {
        Add-Result "2. Unit & Server tests" "FAIL" ("exit=" + $resTest.ExitCode)
    }

    # Check 3: Playwright Chromium UI E2E (Home, New, Vietnamese typing, shortcuts, Dark mode, Doctor, Screenshots)
    $resE2e = Invoke-StepCommand -Title "Check 3: Playwright Chromium UI E2E & screenshots" -FilePath "pnpm" -Arguments @("-s", "studio:ui-e2e", "--screenshots-dir", $shotsDir, "--json") -WorkingDirectory $repoRoot
    if ($resE2e.Ok) {
        $pngFiles = @(Get-ChildItem -LiteralPath $shotsDir -Filter "*.png" -ErrorAction SilentlyContinue)
        Add-Result "3. Browser UI E2E & Shots" "PASS" ("All UI E2E steps passed; " + $pngFiles.Count + " screenshots saved")
    }
    else {
        Add-Result "3. Browser UI E2E & Shots" "FAIL" ("exit=" + $resE2e.ExitCode)
    }
}

# Summary table
Add-Log ""
Add-Log "============================================================"
Add-Log "SUMMARY TABLE (PASS / FAIL / NOT RUN)"
Add-Log "============================================================"
Add-Log ("{0,-32} | {1,-8} | {2}" -f "Check", "Status", "Note")
Add-Log ("{0,-32}-+-{1,-8}-+-{2}" -f ("-" * 32), ("-" * 8), ("-" * 40))

$passCount = 0
$failCount = 0
$notRunCount = 0

foreach ($r in $results) {
    Add-Log ("{0,-32} | {1,-8} | {2}" -f $r.Step, $r.Status, $r.Note)
    if ($r.Status -eq "PASS") { $passCount++ }
    elseif ($r.Status -eq "FAIL") { $failCount++ }
    else { $notRunCount++ }
}

Add-Log "------------------------------------------------------------"
Add-Log ("Totals: PASS=" + $passCount + " | FAIL=" + $failCount + " | NOT RUN=" + $notRunCount)
Add-Log "Screenshots for visual approval:"
Add-Log ("  Folder: " + $shotsDir)
Add-Log "Manual browser verification command (no terminal needed after start):"
Add-Log "  pnpm studio:ui"
Add-Log ("Report written to: " + $reportPath)

[System.IO.File]::WriteAllLines($reportPath, $reportLines, $utf8NoBom)

if ($failCount -gt 0) {
    exit 1
}
exit 0
