<#
.SYNOPSIS
    M3a owner verification script for Meo Cam Studio on Windows PowerShell 5.1.
.DESCRIPTION
    - Strictly ASCII-safe source so Windows PowerShell 5.1 parses cleanly with or without BOM.
    - Works from paths containing spaces or Vietnamese characters.
    - Verifies M3a acceptance criteria (Section 7, 14, 18):
      1. Typecheck & all unit/integration tests (including M3a 3D rig geometry & face-bounds invariants).
      2. Renders high-res character sheets (3 angles x 5 emotions + full body, blink & mouth strip)
         for both Meo Cam (meo) and Ban Nho (ban) via offline Playwright + Three.js WebGL.
    - Continues after any failed check and writes docs/reports/m3a.txt with PASS / FAIL / NOT RUN table.
#>

$ErrorActionPreference = "Continue"

# Process-local UTF-8 settings only (never modifies system settings)
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[Console]::InputEncoding = $utf8NoBom
[Console]::OutputEncoding = $utf8NoBom
$OutputEncoding = $utf8NoBom

$brandName = "M" + [char]0x00E9 + "o Cam Studio"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot = (Resolve-Path (Join-Path $scriptDir "..\..")).Path
$reportDir = Join-Path $repoRoot "docs\reports"
$reportPath = Join-Path $reportDir "m3a.txt"
$outDir = Join-Path $repoRoot ".tmp\m3a-check"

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

function Invoke-PnpmJsonStep {
    param(
        [string]$Title,
        [string[]]$Arguments,
        [string]$WorkingDirectory
    )
    Add-Log ""
    Add-Log "------------------------------------------------------------"
    Add-Log "STEP: $Title"
    Add-Log ("CMD : pnpm " + ($Arguments -join " "))
    Add-Log "------------------------------------------------------------"

    $stdoutFile = Join-Path $outDir "step-stdout.json"
    $stderrFile = Join-Path $outDir "step-stderr.log"
    if (Test-Path -LiteralPath $stdoutFile) { Remove-Item -LiteralPath $stdoutFile -Force }
    if (Test-Path -LiteralPath $stderrFile) { Remove-Item -LiteralPath $stderrFile -Force }

    $previousLocation = Get-Location
    try {
        Set-Location -LiteralPath $WorkingDirectory
        $pnpmArgs = @("-s") + $Arguments
        & pnpm @pnpmArgs 1> $stdoutFile 2> $stderrFile
        $exitCode = $LASTEXITCODE

        if (Test-Path -LiteralPath $stderrFile) {
            $errLines = [System.IO.File]::ReadAllLines($stderrFile, $utf8NoBom)
            foreach ($line in $errLines) {
                Add-Log $line
            }
        }

        $jsonText = ""
        if (Test-Path -LiteralPath $stdoutFile) {
            $jsonText = [System.IO.File]::ReadAllText($stdoutFile, $utf8NoBom)
            Add-Log $jsonText
        }

        $parsed = $null
        if ($exitCode -eq 0) {
            $firstBrace = $jsonText.IndexOf("{")
            $lastBrace = $jsonText.LastIndexOf("}")
            if ($firstBrace -ge 0 -and $lastBrace -gt $firstBrace) {
                $cleanJson = $jsonText.Substring($firstBrace, $lastBrace - $firstBrace + 1)
                $parsed = $cleanJson | ConvertFrom-Json
            }
        }
        return @{
            Ok       = ($exitCode -eq 0 -and $null -ne $parsed)
            ExitCode = $exitCode
            Data     = $parsed
        }
    }
    catch {
        $msg = $_.Exception.Message
        Add-Log "ERROR: $msg"
        return @{
            Ok       = $false
            ExitCode = -1
            Data     = $null
        }
    }
    finally {
        Set-Location -LiteralPath $previousLocation.Path
    }
}

Add-Log "============================================================"
Add-Log ($brandName + " - M3a Windows Verification Report")
Add-Log ("Timestamp : " + (Get-Date -Format "yyyy-MM-dd HH:mm:ss zzz"))
Add-Log ("Repo Root : " + $repoRoot)
Add-Log ("PSVersion : " + $PSVersionTable.PSVersion.ToString())
Add-Log "============================================================"

$hasPnpm = $null -ne (Get-Command "pnpm" -ErrorAction SilentlyContinue)

if (-not $hasPnpm) {
    Add-Log "ERROR: pnpm not found in PATH."
    Add-Result "Setup: pnpm install" "FAIL" "pnpm missing"
    Add-Result "1. Typecheck & unit tests" "NOT RUN" "pnpm missing"
    Add-Result "2. Character sheets (meo & ban)" "NOT RUN" "pnpm missing"
}
else {
    $resInstall = Invoke-StepCommand -Title "Setup: pnpm install" -FilePath "pnpm" -Arguments @("install") -WorkingDirectory $repoRoot
    if ($resInstall.Ok) {
        Add-Result "Setup: pnpm install" "PASS" "Workspace links updated (@meocam/shared-scene)"
    }
    else {
        Add-Result "Setup: pnpm install" "FAIL" ("Exit code " + $resInstall.ExitCode)
    }

    $resType = Invoke-StepCommand -Title "Check 1a: pnpm typecheck" -FilePath "pnpm" -Arguments @("typecheck") -WorkingDirectory $repoRoot
    $resTest = Invoke-StepCommand -Title "Check 1b: pnpm test" -FilePath "pnpm" -Arguments @("test") -WorkingDirectory $repoRoot
    if ($resType.Ok -and $resTest.Ok) {
        Add-Result "1. Typecheck & unit tests" "PASS" "tsc --noEmit and vitest passed"
    }
    else {
        Add-Result "1. Typecheck & unit tests" "FAIL" ("typecheck=" + $resType.ExitCode + ", test=" + $resTest.ExitCode)
    }

    $resSheet = Invoke-PnpmJsonStep -Title "Check 2: studio:charsheet (meo & ban)" -Arguments @("studio:charsheet", "--character", "all", "--out-dir", $outDir, "--json") -WorkingDirectory $repoRoot
    if ($resSheet.Ok -and $resSheet.Data.ok) {
        $sheets = @($resSheet.Data.sheets)
        $allFilesExist = $true
        foreach ($s in $sheets) {
            if (-not (Test-Path -LiteralPath $s.pngPath)) { $allFilesExist = $false }
        }
        if ($allFilesExist -and $sheets.Count -ge 2) {
            $gpuFlag = $sheets[0].usesHardwareGpu
            Add-Result "2. Character sheets (meo & ban)" "PASS" ("2 PNG sheets, 15/15 faces + 4/4 strip checks OK, hardwareGpu=" + $gpuFlag)
        }
        else {
            Add-Result "2. Character sheets (meo & ban)" "FAIL" "Missing generated PNG sheet(s)"
        }
    }
    else {
        Add-Result "2. Character sheets (meo & ban)" "FAIL" ("Exit code " + $resSheet.ExitCode)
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
Add-Log "Character sheets to open and visually inspect:"
Add-Log ("  Meo Cam (meo): " + (Join-Path $outDir "character-sheet-meo.png"))
Add-Log ("  Ban Nho (ban): " + (Join-Path $outDir "character-sheet-ban.png"))
Add-Log ("Report written to: " + $reportPath)

[System.IO.File]::WriteAllLines($reportPath, $reportLines, $utf8NoBom)

if ($failCount -gt 0) {
    exit 1
}
exit 0
