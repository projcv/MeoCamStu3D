<#
.SYNOPSIS
    M1 owner verification script for Meo Cam Studio on Windows PowerShell 5.1.
.DESCRIPTION
    - Strictly ASCII-safe source so Windows PowerShell 5.1 parses cleanly with or without BOM.
    - Works from paths containing spaces or Vietnamese characters.
    - Installs missing workspace dependencies and syncs updated av==18.1.1 in workers/asr.
    - Verifies M1 acceptance criteria (Section 18):
      1. Typecheck & all unit tests (schema, parser, slug, JSON Schema, guide, M0 regressions).
      2. Example video.md validates with 0 errors.
      3. Broken video.md fails validation and reports exact line numbers & suggestions.
      4. Guide export generates a readable Vietnamese guide file.
    - Continues after any failed check and writes docs/reports/m1.txt with PASS / FAIL / NOT RUN table.
#>

$ErrorActionPreference = "Continue"

# Process-local UTF-8 settings only (never modifies system settings)
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[Console]::InputEncoding = $utf8NoBom
[Console]::OutputEncoding = $utf8NoBom
$OutputEncoding = $utf8NoBom
$env:PYTHONUTF8 = "1"
$env:PYTHONIOENCODING = "utf-8"
$env:HF_HUB_DISABLE_SYMLINKS_WARNING = "1"

$brandName = "M" + [char]0x00E9 + "o Cam Studio"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot = (Resolve-Path (Join-Path $scriptDir "..\..")).Path
$reportDir = Join-Path $repoRoot "docs\reports"
$reportPath = Join-Path $reportDir "m1.txt"
$outDir = Join-Path $repoRoot ".tmp\m1-check"
$guideOutPath = Join-Path $outDir "guide-cartoon-3d.md"
$goodExample = Join-Path $repoRoot "skills\cartoon-3d\examples\meo-di-hoc-muon.md"
$brokenExample = Join-Path $repoRoot "skills\cartoon-3d\examples\broken-sample.md"

New-Item -ItemType Directory -Force -Path $reportDir | Out-Null
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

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
Add-Log ($brandName + " - M1 Windows Verification Report")
Add-Log ("Timestamp : " + (Get-Date -Format "yyyy-MM-dd HH:mm:ss zzz"))
Add-Log ("Repo Root : " + $repoRoot)
Add-Log ("PSVersion : " + $PSVersionTable.PSVersion.ToString())
Add-Log "============================================================"

$hasPnpm = $null -ne (Get-Command "pnpm" -ErrorAction SilentlyContinue)
$hasUv = $null -ne (Get-Command "uv" -ErrorAction SilentlyContinue)

if (-not $hasPnpm) {
    Add-Log "ERROR: pnpm not found in PATH. Install with: npm i -g pnpm@12.30.1"
    Add-Result "Setup: pnpm install" "FAIL" "pnpm missing"
}
else {
    $resInstall = Invoke-StepCommand -Title "Setup: pnpm install" -FilePath "pnpm" -Arguments @("install") -WorkingDirectory $repoRoot
    if ($resInstall.Ok) {
        Add-Result "Setup: pnpm install" "PASS" "Workspace dependencies installed (including yaml@2.9.1)"
    }
    else {
        Add-Result "Setup: pnpm install" "FAIL" ("Exit code " + $resInstall.ExitCode)
    }
}

# Sync workers/asr so av==18.1.1 (non-yanked) updates uv.lock cleanly
if ($hasUv) {
    $asrDir = Join-Path $repoRoot "workers\asr"
    $resAsrSync = Invoke-StepCommand -Title "Setup: workers/asr uv sync (av==18.1.1)" -FilePath "uv" -Arguments @("sync", "--python", "3.12") -WorkingDirectory $asrDir
    if ($resAsrSync.Ok) {
        Add-Result "Setup: workers/asr av 18.1.1" "PASS" "Synced non-yanked av==18.1.1"
    }
    else {
        Add-Result "Setup: workers/asr av 18.1.1" "FAIL" ("Exit code " + $resAsrSync.ExitCode)
    }
}
else {
    Add-Result "Setup: workers/asr av 18.1.1" "NOT RUN" "uv missing"
}

if ($hasPnpm) {
    # 1. Typecheck & all unit tests
    $resType = Invoke-StepCommand -Title "Check 1a: pnpm typecheck" -FilePath "pnpm" -Arguments @("typecheck") -WorkingDirectory $repoRoot
    $resTest = Invoke-StepCommand -Title "Check 1b: pnpm test" -FilePath "pnpm" -Arguments @("test") -WorkingDirectory $repoRoot
    if ($resType.Ok -and $resTest.Ok) {
        Add-Result "1. Typecheck & unit tests" "PASS" "tsc --noEmit and vitest passed"
    }
    else {
        Add-Result "1. Typecheck & unit tests" "FAIL" ("typecheck=" + $resType.ExitCode + ", test=" + $resTest.ExitCode)
    }

    # 2. Validate valid example video.md
    $resGood = Invoke-StepCommand -Title "Check 2: studio:validate (valid example)" -FilePath "pnpm" -Arguments @("studio:validate", $goodExample) -WorkingDirectory $repoRoot
    if ($resGood.Ok -and ($resGood.Output -match "Status\s*:\s*VALID")) {
        Add-Result "2. Example video.md valid" "PASS" "meo-di-hoc-muon.md validated with 0 errors"
    }
    else {
        Add-Result "2. Example video.md valid" "FAIL" ("Exit code " + $resGood.ExitCode)
    }

    # 3. Validate broken example (must fail with exit code 1 and report exact line numbers)
    $resBroken = Invoke-StepCommand -Title "Check 3a: studio:validate (broken sample - expect INVALID + line numbers)" -FilePath "pnpm" -Arguments @("studio:validate", $brokenExample) -WorkingDirectory $repoRoot
    $resCopyErr = Invoke-StepCommand -Title "Check 3b: studio:validate --copy-errors (broken sample)" -FilePath "pnpm" -Arguments @("studio:validate", $brokenExample, "--copy-errors") -WorkingDirectory $repoRoot
    $hasExpectedLines = ($resBroken.Output -match "Line 6") -and ($resBroken.Output -match "Line 12") -and ($resBroken.Output -match "Line 17") -and ($resBroken.Output -match "Line 21") -and ($resBroken.Output -match "Line 25")
    if ((-not $resBroken.Ok) -and $hasExpectedLines) {
        Add-Result "3. Broken video.md line report" "PASS" "Reported expected line numbers (6, 12, 17, 21, 25) and suggestions"
    }
    else {
        Add-Result "3. Broken video.md line report" "FAIL" ("Exit code " + $resBroken.ExitCode + ", expectedLines=" + $hasExpectedLines)
    }

    # 4. Guide export
    $resGuide = Invoke-StepCommand -Title "Check 4: studio:guide cartoon-3d --channel meo-cam" -FilePath "pnpm" -Arguments @("studio:guide", "cartoon-3d", "--channel", "meo-cam", "--out", $guideOutPath) -WorkingDirectory $repoRoot
    $guideExists = Test-Path -LiteralPath $guideOutPath
    if ($resGuide.Ok -and $guideExists) {
        Add-Result "4. Guide export" "PASS" ("Saved: " + $guideOutPath)
    }
    else {
        Add-Result "4. Guide export" "FAIL" ("Exit code " + $resGuide.ExitCode)
    }
}
else {
    Add-Result "1. Typecheck & unit tests" "NOT RUN" "pnpm missing"
    Add-Result "2. Example video.md valid" "NOT RUN" "pnpm missing"
    Add-Result "3. Broken video.md line report" "NOT RUN" "pnpm missing"
    Add-Result "4. Guide export" "NOT RUN" "pnpm missing"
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
Add-Log ("Report written to: " + $reportPath)

[System.IO.File]::WriteAllLines($reportPath, $reportLines, $utf8NoBom)

if ($failCount -gt 0) {
    exit 1
}
exit 0
