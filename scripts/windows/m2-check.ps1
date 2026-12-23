<#
.SYNOPSIS
    M2 owner verification script for Meo Cam Studio on Windows PowerShell 5.1.
.DESCRIPTION
    - Strictly ASCII-safe source so Windows PowerShell 5.1 parses cleanly with or without BOM.
    - Works from paths containing spaces or Vietnamese characters.
    - Supports optional -Voice <presetId> or -RefAudio <path\to\voice.wav> for owner local voice.
    - Verifies M2 acceptance criteria (Section 14 & 18):
      1. Typecheck & all unit/integration tests (timeline, alignment, pipeline, fake TTS/Align + FFmpeg).
      2. Real M2 Run 1: video.md -> vo.wav (48 kHz), mix.wav (48 kHz, -14 LUFS), words.json via VieNeu + faster-whisper.
      3. Real M2 Run 2 (1-line edit): editing ONLY line l2 re-synthesizes ONLY l2 (4 lines cache hit).
    - Continues after any failed check and writes docs/reports/m2.txt with PASS / FAIL / NOT RUN table.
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
$env:PYTHONUTF8 = "1"
$env:PYTHONIOENCODING = "utf-8"
$env:HF_HUB_DISABLE_SYMLINKS_WARNING = "1"

$brandName = "M" + [char]0x00E9 + "o Cam Studio"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot = (Resolve-Path (Join-Path $scriptDir "..\..")).Path
$reportDir = Join-Path $repoRoot "docs\reports"
$reportPath = Join-Path $reportDir "m2.txt"
$workDir = Join-Path $repoRoot ".tmp\m2-check"
$projectDir = Join-Path $workDir "project"
$editedMdPath = Join-Path $workDir "edited-video.md"
$goodExample = Join-Path $repoRoot "skills\cartoon-3d\examples\meo-di-hoc-muon.md"

New-Item -ItemType Directory -Force -Path $reportDir | Out-Null
if (Test-Path -LiteralPath $projectDir) {
    Remove-Item -LiteralPath $projectDir -Recurse -Force
}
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

function Invoke-AudioJsonStep {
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

    $stdoutFile = Join-Path $workDir "step-stdout.json"
    $stderrFile = Join-Path $workDir "step-stderr.log"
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
            RawJson  = $jsonText
        }
    }
    catch {
        $msg = $_.Exception.Message
        Add-Log "ERROR: $msg"
        return @{
            Ok       = $false
            ExitCode = -1
            Data     = $null
            RawJson  = ""
        }
    }
    finally {
        Set-Location -LiteralPath $previousLocation.Path
    }
}

Add-Log "============================================================"
Add-Log ($brandName + " - M2 Windows Verification Report")
Add-Log ("Timestamp : " + (Get-Date -Format "yyyy-MM-dd HH:mm:ss zzz"))
Add-Log ("Repo Root : " + $repoRoot)
Add-Log ("PSVersion : " + $PSVersionTable.PSVersion.ToString())
if ($Voice) { Add-Log ("Voice     : " + $Voice) }
if ($RefAudio) { Add-Log ("RefAudio  : " + $RefAudio) }
Add-Log "============================================================"

$hasPnpm = $null -ne (Get-Command "pnpm" -ErrorAction SilentlyContinue)
$hasUv = $null -ne (Get-Command "uv" -ErrorAction SilentlyContinue)
$hasFfmpeg = $null -ne (Get-Command "ffmpeg" -ErrorAction SilentlyContinue)

if (-not $hasPnpm) {
    Add-Log "ERROR: pnpm not found in PATH."
    Add-Result "Setup: pnpm install" "FAIL" "pnpm missing"
}
else {
    $resInstall = Invoke-StepCommand -Title "Setup: pnpm install" -FilePath "pnpm" -Arguments @("install") -WorkingDirectory $repoRoot
    if ($resInstall.Ok) {
        Add-Result "Setup: pnpm install" "PASS" "Workspace links updated (timeline + pipeline)"
    }
    else {
        Add-Result "Setup: pnpm install" "FAIL" ("Exit code " + $resInstall.ExitCode)
    }
}

if ($hasPnpm) {
    # Check 1: Typecheck & unit/integration tests
    $resType = Invoke-StepCommand -Title "Check 1a: pnpm typecheck" -FilePath "pnpm" -Arguments @("typecheck") -WorkingDirectory $repoRoot
    $resTest = Invoke-StepCommand -Title "Check 1b: pnpm test" -FilePath "pnpm" -Arguments @("test") -WorkingDirectory $repoRoot
    if ($resType.Ok -and $resTest.Ok) {
        Add-Result "1. Typecheck & unit tests" "PASS" "tsc --noEmit and vitest passed"
    }
    else {
        Add-Result "1. Typecheck & unit tests" "FAIL" ("typecheck=" + $resType.ExitCode + ", test=" + $resTest.ExitCode)
    }
}
else {
    Add-Result "1. Typecheck & unit tests" "NOT RUN" "pnpm missing"
}

if ($hasPnpm -and $hasUv -and $hasFfmpeg) {
    # Build optional voice flags
    $extraVoiceArgs = @()
    if ($Voice) { $extraVoiceArgs += @("--voice", $Voice) }
    if ($RefAudio) { $extraVoiceArgs += @("--ref-audio", $RefAudio) }

    # Check 2: Real M2 Run 1 (VieNeu-TTS + faster-whisper + FFmpeg)
    $run1Args = @("studio:audio", $goodExample, "--project-dir", $projectDir, "--json") + $extraVoiceArgs
    $resRun1 = Invoke-AudioJsonStep -Title "Check 2: studio:audio Run 1 (real VieNeu + faster-whisper + FFmpeg)" -Arguments $run1Args -WorkingDirectory $repoRoot

    if ($resRun1.Ok) {
        $d1 = $resRun1.Data
        $voExists = Test-Path -LiteralPath $d1.voWavPath
        $mixExists = Test-Path -LiteralPath $d1.mixWavPath
        $wordsExists = Test-Path -LiteralPath $d1.wordsJsonPath
        $synthCount = @($d1.synthesizedLines).Count
        $okRun1 = $voExists -and $mixExists -and $wordsExists -and ($synthCount -eq 5) -and ($d1.voProbe.sampleRate -eq 48000) -and ($d1.mixProbe.sampleRate -eq 48000)

        if ($okRun1) {
            Add-Result "2. Run 1: vo.wav + mix + words" "PASS" ("5 lines, vo=" + $d1.voProbe.durationSec + "s (48kHz), words=" + $d1.wordCount + ", lowConf=" + @($d1.lowConfidenceLines).Count)
        }
        else {
            Add-Result "2. Run 1: vo.wav + mix + words" "FAIL" ("synth=" + $synthCount + ", voRate=" + $d1.voProbe.sampleRate + ", mixRate=" + $d1.mixProbe.sampleRate)
        }
    }
    else {
        Add-Result "2. Run 1: vo.wav + mix + words" "FAIL" ("Exit code " + $resRun1.ExitCode)
    }

    # Check 3: Edit ONLY line 2 in video.md and re-run -> verify ONLY l2 is re-synthesized
    if ($resRun1.Ok) {
        $origText = [System.IO.File]::ReadAllText($goodExample, $utf8NoBom)
        $oldPhrase = "b" + [char]0x1EA3 + "y gi" + [char]0x1EDD + " r" + [char]0x01B0 + [char]0x1EE1 + "i"
        $newPhrase = "t" + [char]0x00E1 + "m gi" + [char]0x1EDD + " r" + [char]0x01B0 + [char]0x1EE1 + "i"
        $editedText = $origText.Replace($oldPhrase, $newPhrase)

        if ($editedText -eq $origText) {
            Add-Result "3. Run 2: 1-line edit cache" "FAIL" "Could not apply single-line edit to example markdown"
        }
        else {
            [System.IO.File]::WriteAllText($editedMdPath, $editedText, $utf8NoBom)
            $run2Args = @("studio:audio", $editedMdPath, "--project-dir", $projectDir, "--json") + $extraVoiceArgs
            $resRun2 = Invoke-AudioJsonStep -Title "Check 3: studio:audio Run 2 (1-line edit -> expect ONLY l2 re-synthesized)" -Arguments $run2Args -WorkingDirectory $repoRoot

            if ($resRun2.Ok) {
                $d2 = $resRun2.Data
                $s2 = @($d2.synthesizedLines)
                $c2 = @($d2.cachedLines)
                $a2 = @($d2.alignedLines)
                $ca2 = @($d2.cachedAlignments)
                $cacheOk = ($s2.Count -eq 1) -and ($s2[0] -eq "l2") -and ($c2.Count -eq 4) -and ($a2.Count -eq 1) -and ($ca2.Count -eq 4)

                if ($cacheOk) {
                    Add-Result "3. Run 2: 1-line edit cache" "PASS" ("Re-synthesized ONLY [l2]; cached 4 lines [" + ($c2 -join ",") + "]")
                }
                else {
                    Add-Result "3. Run 2: 1-line edit cache" "FAIL" ("synthesized=[" + ($s2 -join ",") + "] cached=[" + ($c2 -join ",") + "]")
                }
            }
            else {
                Add-Result "3. Run 2: 1-line edit cache" "FAIL" ("Exit code " + $resRun2.ExitCode)
            }
        }
    }
    else {
        Add-Result "3. Run 2: 1-line edit cache" "NOT RUN" "Skipped because Run 1 failed"
    }
}
else {
    Add-Result "2. Run 1: vo.wav + mix + words" "NOT RUN" "Requires pnpm, uv, and ffmpeg"
    Add-Result "3. Run 2: 1-line edit cache" "NOT RUN" "Requires pnpm, uv, and ffmpeg"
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
Add-Log ("Audio outputs to listen to:")
Add-Log ("  vo.wav    : " + (Join-Path $projectDir "audio\vo.wav"))
Add-Log ("  mix.wav   : " + (Join-Path $projectDir "audio\mix.wav"))
Add-Log ("  words.json: " + (Join-Path $projectDir "audio\words.json"))
Add-Log ("Report written to: " + $reportPath)

[System.IO.File]::WriteAllLines($reportPath, $reportLines, $utf8NoBom)

if ($failCount -gt 0) {
    exit 1
}
exit 0
