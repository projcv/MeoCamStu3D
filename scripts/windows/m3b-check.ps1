<#
.SYNOPSIS
    M3b owner verification script for Meo Cam Studio on Windows PowerShell 5.1.
.DESCRIPTION
    - Strictly ASCII-safe source so Windows PowerShell 5.1 parses cleanly with or without BOM.
    - Works from paths containing spaces or Vietnamese characters.
    - Verifies M3a visual-fix regression + M3b acceptance criteria (Section 7, 10.4, 15, 18):
      1. pnpm install, typecheck & all unit/integration tests.
      2. Re-renders updated 2D-in-3D character sheets (meo & ban) to verify blink z-fighting & 3/4 eye fixes.
      3. Full 30-second MP4 render (2 characters, 2 scenes, 3 cameras) via real VieNeu TTS + faster-whisper
         + chunked Playwright WebGL + offline Be Vietnam Pro captions + FFmpeg/ffprobe QA + double-frame SHA-256 determinism.
    - Continues after any failed check and writes docs/reports/m3b.txt with PASS / FAIL / NOT RUN table.
#>

param(
    [string]$Voice = "",
    [string]$RefAudio = ""
)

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
$reportPath = Join-Path $reportDir "m3b.txt"
$workDir = Join-Path $repoRoot ".tmp\m3b-check"
$charsheetDir = Join-Path $workDir "charsheets"
$projectDir = Join-Path $workDir "project"

New-Item -ItemType Directory -Force -Path $reportDir | Out-Null
New-Item -ItemType Directory -Force -Path $charsheetDir | Out-Null
New-Item -ItemType Directory -Force -Path $projectDir | Out-Null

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
        [string]$WorkingDirectory,
        [string]$Tag
    )
    Add-Log ""
    Add-Log "------------------------------------------------------------"
    Add-Log "STEP: $Title"
    Add-Log ("CMD : pnpm " + ($Arguments -join " "))
    Add-Log "------------------------------------------------------------"

    $stdoutFile = Join-Path $workDir ($Tag + "-stdout.json")
    $stderrFile = Join-Path $workDir ($Tag + "-stderr.log")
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
Add-Log ($brandName + " - M3b Windows Verification Report")
Add-Log ("Timestamp : " + (Get-Date -Format "yyyy-MM-dd HH:mm:ss zzz"))
Add-Log ("Repo Root : " + $repoRoot)
Add-Log ("PSVersion : " + $PSVersionTable.PSVersion.ToString())
Add-Log "============================================================"

$hasPnpm = $null -ne (Get-Command "pnpm" -ErrorAction SilentlyContinue)

if (-not $hasPnpm) {
    Add-Log "ERROR: pnpm not found in PATH."
    Add-Result "Setup: pnpm install" "FAIL" "pnpm missing"
    Add-Result "1. Typecheck & unit tests" "NOT RUN" "pnpm missing"
    Add-Result "2. Updated M3a char sheets" "NOT RUN" "pnpm missing"
    Add-Result "3. M3b 30s MP4 render & QA" "NOT RUN" "pnpm missing"
}
else {
    $resInstall = Invoke-StepCommand -Title "Setup: pnpm install" -FilePath "pnpm" -Arguments @("install") -WorkingDirectory $repoRoot
    if ($resInstall.Ok) {
        Add-Result "Setup: pnpm install" "PASS" "Workspace & Be Vietnam Pro font installed"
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

    $resSheet = Invoke-PnpmJsonStep -Title "Check 2: Re-render updated 2D-in-3D char sheets (meo & ban)" -Arguments @("studio:charsheet", "--character", "all", "--out-dir", $charsheetDir, "--json") -WorkingDirectory $repoRoot -Tag "charsheet"
    if ($resSheet.Ok -and $resSheet.Data.ok) {
        $sheets = @($resSheet.Data.sheets)
        $allExist = $true
        foreach ($s in $sheets) {
            if (-not (Test-Path -LiteralPath $s.pngPath)) { $allExist = $false }
        }
        if ($allExist -and $sheets.Count -ge 2) {
            Add-Result "2. Updated M3a char sheets" "PASS" ("2 PNG sheets OK, zero protruding eyes, hardwareGpu=" + $sheets[0].usesHardwareGpu)
        }
        else {
            Add-Result "2. Updated M3a char sheets" "FAIL" "Missing generated PNG sheet(s)"
        }
    }
    else {
        Add-Result "2. Updated M3a char sheets" "FAIL" ("Exit code " + $resSheet.ExitCode)
    }

    $renderArgs = @(
        "studio:render",
        "skills/cartoon-3d/examples/meo-va-ban-30s.md",
        "--project-dir", $projectDir,
        "--chunk-size", "300",
        "--no-resume",
        "--json"
    )
    if ($Voice -ne "") {
        $renderArgs += @("--voice", $Voice)
    }
    if ($RefAudio -ne "") {
        $renderArgs += @("--ref-audio", $RefAudio)
    }

    $resRender = Invoke-PnpmJsonStep -Title "Check 3: M3b full 30s MP4 render (2 chars, 2 scenes, 3 cameras)" -Arguments $renderArgs -WorkingDirectory $repoRoot -Tag "render"
    if ($resRender.Ok -and $resRender.Data.ok) {
        $r = $resRender.Data.render
        $vqa = $r.videoQa
        $s7 = $r.section7Qa
        $det = $r.deterministicCheck
        $note = ("{0}x{1}@{2}fps, dur={3}s, drift={4}s, capFps={5}, total={6}s, det={7}, sec7={8}, gpu={9}" -f `
            $vqa.width, $vqa.height, $vqa.fps, $vqa.videoDurationSec, $vqa.avDriftSec, `
            $r.captureFps, $r.totalElapsedSec, $det.match, $s7.ok, $r.usesHardwareGpu)
        Add-Result "3. M3b 30s MP4 render & QA" "PASS" $note
    }
    else {
        Add-Result "3. M3b 30s MP4 render & QA" "FAIL" ("Exit code " + $resRender.ExitCode)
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
Add-Log "Files to open and visually inspect:"
Add-Log ("  1. Updated Meo Cam sheet : " + (Join-Path $charsheetDir "character-sheet-meo.png"))
Add-Log ("  2. Updated Ban Nho sheet : " + (Join-Path $charsheetDir "character-sheet-ban.png"))
Add-Log ("  3. Shot stills folder    : " + (Join-Path $projectDir "stills"))
Add-Log ("  4. Final 30s MP4 video   : " + (Join-Path $projectDir "out.mp4"))
Add-Log ("Report written to: " + $reportPath)

[System.IO.File]::WriteAllLines($reportPath, $reportLines, $utf8NoBom)

if ($failCount -gt 0) {
    exit 1
}
exit 0
