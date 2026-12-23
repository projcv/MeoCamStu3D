<#
.SYNOPSIS
    M6 owner verification script for Meo Cam Studio on Windows PowerShell 5.1.
.DESCRIPTION
    - Strictly ASCII-safe source so Windows PowerShell 5.1 parses cleanly with or without BOM.
    - Explicitly clears GEMINI_API_KEY in this process to prove 100% no-API-key operation.
    - Verifies M6 acceptance criteria (Section 14 & 18):
      1. Core unchanged check (git diff packages apps).
      2. pnpm typecheck & pnpm test (including M6 stickman discovery, Section 7 sweep & determinism).
      3. studio:validate on skills/stickman/examples/vi-sao-troi-xanh-30s.md & studio:guide stickman export.
      4. Full Playwright Canvas2D + VieNeu TTS + faster-whisper + FFmpeg render of 30s stickman MP4 + stills.
    - Continues after any failed check and writes docs/reports/m6.txt with PASS / FAIL / NOT RUN table.
#>

param(
    [string]$Voice = "",
    [string]$RefAudio = "",
    [int]$ChunkSize = 300
)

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
$reportPath = Join-Path $reportDir "m6.txt"
$workDir = Join-Path $repoRoot ".tmp\m6-check"
$projectDir = Join-Path $workDir "project"
$guideOutPath = Join-Path $workDir "guide-stickman.md"
$exampleRel = "skills/stickman/examples/vi-sao-troi-xanh-30s.md"

New-Item -ItemType Directory -Force -Path $reportDir | Out-Null
New-Item -ItemType Directory -Force -Path $workDir | Out-Null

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
Add-Log ($brandName + " - M6 Windows Verification Report (stickman)")
Add-Log ("Timestamp      : " + (Get-Date -Format "yyyy-MM-dd HH:mm:ss zzz"))
Add-Log ("Repo Root      : " + $repoRoot)
Add-Log ("PSVersion      : " + $PSVersionTable.PSVersion.ToString())
Add-Log ("GEMINI_API_KEY : <empty - no API key mode>")
Add-Log "============================================================"

# Check 1: Verify core unchanged via git diff (if git repo present)
$hasGit = $null -ne (Get-Command "git" -ErrorAction SilentlyContinue)
$isGitRepo = Test-Path -LiteralPath (Join-Path $repoRoot ".git")
if ($hasGit -and $isGitRepo) {
    $resGit = Invoke-StepCommand -Title "Check 1: Verify core (packages/ & apps/) unchanged in git diff" -FilePath "git" -Arguments @("status", "--short", "--", "packages", "apps") -WorkingDirectory $repoRoot
    if ($resGit.Ok -and $resGit.Output.Trim().Length -eq 0) {
        Add-Result "1. Core unchanged check" "PASS" "git status --short packages apps is empty"
    }
    else {
        Add-Result "1. Core unchanged check" "FAIL" ("Core modified: " + $resGit.Output.Trim())
    }
}
else {
    Add-Result "1. Core unchanged check" "NOT RUN" "No .git folder or git CLI in working directory"
}

$hasPnpm = $null -ne (Get-Command "pnpm" -ErrorAction SilentlyContinue)

if (-not $hasPnpm) {
    Add-Log "ERROR: pnpm not found in PATH."
    Add-Result "2. Typecheck & unit tests" "FAIL" "pnpm missing"
    Add-Result "3. Validate & guide export" "NOT RUN" "pnpm missing"
    Add-Result "4. Stickman 30s MP4 render" "NOT RUN" "pnpm missing"
}
else {
    # Check 2: Typecheck & all Vitest suites (including M6 stickman-skill.test.ts)
    $resType = Invoke-StepCommand -Title "Check 2a: pnpm typecheck" -FilePath "pnpm" -Arguments @("typecheck") -WorkingDirectory $repoRoot
    $resTest = Invoke-StepCommand -Title "Check 2b: pnpm test" -FilePath "pnpm" -Arguments @("test") -WorkingDirectory $repoRoot
    if ($resType.Ok -and $resTest.Ok) {
        Add-Result "2. Typecheck & unit tests" "PASS" "tsc --noEmit and vitest passed (incl. M6 stickman)"
    }
    else {
        Add-Result "2. Typecheck & unit tests" "FAIL" ("typecheck=" + $resType.ExitCode + ", test=" + $resTest.ExitCode)
    }

    # Check 3: Validate stickman example & export Vietnamese guide
    $resVal = Invoke-StepCommand -Title "Check 3a: studio:validate stickman example" -FilePath "pnpm" -Arguments @("-s", "studio:validate", $exampleRel) -WorkingDirectory $repoRoot
    $resGuide = Invoke-StepCommand -Title "Check 3b: studio:guide stickman" -FilePath "pnpm" -Arguments @("-s", "studio:guide", "stickman", "--channel", "meo-cam", "--out", $guideOutPath) -WorkingDirectory $repoRoot
    $guideOk = $false
    if ($resGuide.Ok -and (Test-Path -LiteralPath $guideOutPath)) {
        $guideContent = [System.IO.File]::ReadAllText($guideOutPath, $utf8NoBom)
        if ($guideContent.Contains("skill: stickman") -and $guideContent.Contains("whiteboard") -and $guideContent.Contains("notebook")) {
            $guideOk = $true
        }
    }
    if ($resVal.Ok -and $guideOk) {
        Add-Result "3. Validate & guide export" "PASS" "vi-sao-troi-xanh-30s.md valid & guide-stickman.md exported"
    }
    else {
        Add-Result "3. Validate & guide export" "FAIL" ("validate=" + $resVal.ExitCode + ", guideOk=" + $guideOk)
    }

    # Check 4: Real full stickman build (TTS + align + stills + Canvas2D frames + FFmpeg MP4 + QA)
    if (Test-Path -LiteralPath $projectDir) {
        Remove-Item -LiteralPath $projectDir -Recurse -Force
    }
    New-Item -ItemType Directory -Force -Path $projectDir | Out-Null

    $buildArgs = @(
        "studio:build",
        $exampleRel,
        "--project-dir", $projectDir,
        "--chunk-size", [string]$ChunkSize,
        "--json"
    )
    if ($Voice -ne "") { $buildArgs += @("--voice", $Voice) }
    if ($RefAudio -ne "") { $buildArgs += @("--ref-audio", $RefAudio) }

    $resBuild = Invoke-PnpmJsonStep -Title "Check 4: Full stickman build (TTS + Stills + Canvas2D MP4 + QA)" -Arguments $buildArgs -WorkingDirectory $repoRoot -Tag "build"
    if ($resBuild.Ok -and $resBuild.Data.ok) {
        $r = $resBuild.Data.render
        $vqa = $r.videoQa
        $s7 = $r.section7Qa
        $det = $r.deterministicCheck
        $allOk = ($vqa.ok -and $s7.ok -and $det.match)
        $note = ("frames={0}, capFps={1}, drift={2}s, s7Fail={3}, detMatch={4}, videoQa={5}" -f `
            $r.totalFrames, $r.captureFps, $vqa.avDriftSec, $s7.failedFrames, $det.match, $vqa.ok)
        if ($allOk) {
            Add-Result "4. Stickman 30s MP4 render" "PASS" $note
        }
        else {
            Add-Result "4. Stickman 30s MP4 render" "FAIL" ("QA failed: " + $note)
        }
    }
    else {
        Add-Result "4. Stickman 30s MP4 render" "FAIL" ("Exit code " + $resBuild.ExitCode)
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
Add-Log "Artifacts generated:"
Add-Log ("  1. Authoring guide : " + $guideOutPath)
Add-Log ("  2. Shot stills     : " + (Join-Path $projectDir "stills"))
Add-Log ("  3. Stickman MP4    : " + (Join-Path $projectDir "out.mp4"))
Add-Log ("Report written to: " + $reportPath)

[System.IO.File]::WriteAllLines($reportPath, $reportLines, $utf8NoBom)

if ($failCount -gt 0) {
    exit 1
}
exit 0
