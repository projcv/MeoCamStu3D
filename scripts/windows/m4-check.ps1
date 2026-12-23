<#
.SYNOPSIS
    M4 owner verification script for Meo Cam Studio on Windows PowerShell 5.1.
.DESCRIPTION
    - Strictly ASCII-safe source so Windows PowerShell 5.1 parses cleanly with or without BOM.
    - Explicitly clears GEMINI_API_KEY in this process to prove 100% no-API-key operation (Section 14 & 18).
    - Verifies:
      1. pnpm typecheck & pnpm test (incl. job-manager, cancel/resume, external-agent 2-round guide tests).
      2. Authoring guide export (guide-cartoon-3d.md) & studio:validate --copy-errors repair prompt.
      3. Real mid-render process kill -> studio:status detects 'interrupted' -> studio:build resumes from
         audio cache (0 lines re-synthesized) & completed render chunk(s) to finish valid 30s out.mp4!
    - Continues after any failed check and writes docs/reports/m4.txt with PASS / FAIL / NOT RUN table.
#>

param(
    [string]$Voice = "",
    [string]$RefAudio = "",
    [int]$ChunkSize = 150
)

$ErrorActionPreference = "Continue"

# Process-local UTF-8 settings only (never modifies system settings)
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[Console]::InputEncoding = $utf8NoBom
[Console]::OutputEncoding = $utf8NoBom
$OutputEncoding = $utf8NoBom

# Explicitly clear GEMINI_API_KEY in this verification process (Section 14 & 18: No API key)
$env:GEMINI_API_KEY = ""

$brandName = "M" + [char]0x00E9 + "o Cam Studio"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot = (Resolve-Path (Join-Path $scriptDir "..\..")).Path
$reportDir = Join-Path $repoRoot "docs\reports"
$reportPath = Join-Path $reportDir "m4.txt"
$workDir = Join-Path $repoRoot ".tmp\m4-check"
$projectDir = Join-Path $workDir "project"
$guideOutPath = Join-Path $workDir "guide-cartoon-3d.md"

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
Add-Log ($brandName + " - M4 Windows Verification Report")
Add-Log ("Timestamp      : " + (Get-Date -Format "yyyy-MM-dd HH:mm:ss zzz"))
Add-Log ("Repo Root      : " + $repoRoot)
Add-Log ("PSVersion      : " + $PSVersionTable.PSVersion.ToString())
Add-Log ("GEMINI_API_KEY : <empty - no API key mode>")
Add-Log "============================================================"

$hasPnpm = $null -ne (Get-Command "pnpm" -ErrorAction SilentlyContinue)

if (-not $hasPnpm) {
    Add-Log "ERROR: pnpm not found in PATH."
    Add-Result "1. Typecheck & unit tests" "FAIL" "pnpm missing"
    Add-Result "2. Guide & copy-errors CLI" "NOT RUN" "pnpm missing"
    Add-Result "3. Mid-render kill & detect" "NOT RUN" "pnpm missing"
    Add-Result "4. Resume build & Video QA" "NOT RUN" "pnpm missing"
}
else {
    # Check 1: Typecheck & all Vitest suites
    $resType = Invoke-StepCommand -Title "Check 1a: pnpm typecheck" -FilePath "pnpm" -Arguments @("typecheck") -WorkingDirectory $repoRoot
    $resTest = Invoke-StepCommand -Title "Check 1b: pnpm test" -FilePath "pnpm" -Arguments @("test") -WorkingDirectory $repoRoot
    if ($resType.Ok -and $resTest.Ok) {
        Add-Result "1. Typecheck & unit tests" "PASS" "tsc --noEmit and vitest passed"
    }
    else {
        Add-Result "1. Typecheck & unit tests" "FAIL" ("typecheck=" + $resType.ExitCode + ", test=" + $resTest.ExitCode)
    }

    # Check 2: Guide export (includes meo + ban voices) & --copy-errors repair prompt
    $resGuide = Invoke-StepCommand -Title "Check 2a: Export guide-cartoon-3d.md" -FilePath "pnpm" -Arguments @("-s", "studio:guide", "cartoon-3d", "--channel", "meo-cam", "--out", $guideOutPath) -WorkingDirectory $repoRoot
    $resCopy = Invoke-StepCommand -Title "Check 2b: studio:validate --copy-errors on broken-sample.md" -FilePath "pnpm" -Arguments @("-s", "studio:validate", "skills/cartoon-3d/examples/broken-sample.md", "--copy-errors") -WorkingDirectory $repoRoot

    $guideOk = $false
    if ($resGuide.Ok -and (Test-Path -LiteralPath $guideOutPath)) {
        $guideContent = [System.IO.File]::ReadAllText($guideOutPath, $utf8NoBom)
        if ($guideContent.Contains("meo:") -and $guideContent.Contains("ban:") -and $guideContent.Contains("bedroom")) {
            $guideOk = $true
        }
    }
    # broken-sample.md must exit non-zero (1) and include valid catalog suggestions in --copy-errors output
    $copyOk = ($resCopy.ExitCode -eq 1 -and $resCopy.Output.Contains("bedroom") -and $resCopy.Output.Contains("closeup"))

    if ($guideOk -and $copyOk) {
        Add-Result "2. Guide & copy-errors CLI" "PASS" "Guide (meo+ban) exported & --copy-errors lists suggestions + catalog"
    }
    else {
        Add-Result "2. Guide & copy-errors CLI" "FAIL" ("guideOk=" + $guideOk + ", copyOk=" + $copyOk)
    }

    # Check 3: Real mid-render kill test on Windows
    Add-Log ""
    Add-Log "------------------------------------------------------------"
    Add-Log "STEP: Check 3: Start studio:build and force-kill mid-render after chunk 0"
    Add-Log "------------------------------------------------------------"

    if (Test-Path -LiteralPath $projectDir) {
        Remove-Item -LiteralPath $projectDir -Recurse -Force
    }
    New-Item -ItemType Directory -Force -Path $projectDir | Out-Null

    $killStdout = Join-Path $workDir "run1-kill-stdout.log"
    $killStderr = Join-Path $workDir "run1-kill-stderr.log"
    if (Test-Path -LiteralPath $killStdout) { Remove-Item -LiteralPath $killStdout -Force }
    if (Test-Path -LiteralPath $killStderr) { Remove-Item -LiteralPath $killStderr -Force }

    $extraFlags = ""
    if ($Voice -ne "") { $extraFlags += " --voice `"$Voice`"" }
    if ($RefAudio -ne "") { $extraFlags += " --ref-audio `"$RefAudio`"" }

    $cmdLine = "pnpm -s studio:build skills/cartoon-3d/examples/meo-va-ban-30s.md --project-dir `"$projectDir`" --chunk-size $ChunkSize --skip-stills$extraFlags"
    Add-Log ("SPAWN: cmd.exe /c " + $cmdLine)

    $proc = Start-Process -FilePath "cmd.exe" `
        -ArgumentList @("/c", $cmdLine) `
        -WorkingDirectory $repoRoot `
        -RedirectStandardOutput $killStdout `
        -RedirectStandardError $killStderr `
        -WindowStyle Hidden `
        -PassThru

    $chunksPath = Join-Path $projectDir "render\chunks.json"
    $killedMidRender = $false
    $deadline = (Get-Date).AddSeconds(240)

    while ((Get-Date) -lt $deadline) {
        if (Test-Path -LiteralPath $chunksPath) {
            try {
                $rawChunks = [System.IO.File]::ReadAllText($chunksPath, $utf8NoBom)
                $parsedChunks = $rawChunks | ConvertFrom-Json
                if ($null -ne $parsedChunks.completedChunks -and $parsedChunks.completedChunks.Count -ge 1) {
                    if (-not $proc.HasExited) {
                        Add-Log ("Detected chunk 0 completed on disk (completedChunks=" + $parsedChunks.completedChunks.Count + "). Killing PID " + $proc.Id + " mid-render...")
                        & taskkill /PID $proc.Id /T /F 2>&1 | Out-Null
                        $killedMidRender = $true
                        break
                    }
                    else {
                        Add-Log "Process exited before kill trigger."
                        break
                    }
                }
            }
            catch {
                # chunks.json may be mid-write; retry next tick
            }
        }
        if ($proc.HasExited) {
            Add-Log ("Process exited early with code " + $proc.ExitCode)
            break
        }
        Start-Sleep -Milliseconds 1000
    }

    if (-not $proc.HasExited) {
        & taskkill /PID $proc.Id /T /F 2>&1 | Out-Null
    }
    Start-Sleep -Seconds 2

    if (Test-Path -LiteralPath $killStdout) {
        Add-Log "--- Run 1 (killed) stdout ---"
        foreach ($line in [System.IO.File]::ReadAllLines($killStdout, $utf8NoBom)) {
            Add-Log $line
        }
    }
    if (Test-Path -LiteralPath $killStderr) {
        $errContent = [System.IO.File]::ReadAllText($killStderr, $utf8NoBom)
        if ($errContent.Trim().Length -gt 0) {
            Add-Log "--- Run 1 (killed) stderr ---"
            Add-Log $errContent
        }
    }

    $outMp4BeforeResume = Test-Path -LiteralPath (Join-Path $projectDir "out.mp4")
    $resStatus = Invoke-PnpmJsonStep -Title "Check 3b: studio:status detects interrupted run & resumable chunks" -Arguments @("studio:status", $projectDir, "--json") -WorkingDirectory $repoRoot -Tag "status"

    if ($killedMidRender -and (-not $outMp4BeforeResume) -and $resStatus.Ok -and $resStatus.Data.state -eq "interrupted" -and $resStatus.Data.completedChunks -ge 1 -and $resStatus.Data.resumable) {
        Add-Result "3. Mid-render kill & detect" "PASS" ("Killed mid-render, recovered state=interrupted, completedChunks=" + $resStatus.Data.completedChunks + "/" + $resStatus.Data.totalChunks + ", cachedAudio=" + $resStatus.Data.cachedAudioLines)
    }
    else {
        $st = if ($resStatus.Data) { $resStatus.Data.state } else { "none" }
        Add-Result "3. Mid-render kill & detect" "FAIL" ("killed=" + $killedMidRender + ", mp4Early=" + $outMp4BeforeResume + ", state=" + $st)
    }

    # Check 4: Resume build -> verify 0 TTS lines re-synthesized, >= 1 chunk reused, valid MP4
    $resumeArgs = @(
        "studio:build",
        "skills/cartoon-3d/examples/meo-va-ban-30s.md",
        "--project-dir", $projectDir,
        "--chunk-size", [string]$ChunkSize,
        "--skip-stills",
        "--json"
    )
    if ($Voice -ne "") { $resumeArgs += @("--voice", $Voice) }
    if ($RefAudio -ne "") { $resumeArgs += @("--ref-audio", $RefAudio) }

    $resResume = Invoke-PnpmJsonStep -Title "Check 4: Resume studio:build after kill (no API key)" -Arguments $resumeArgs -WorkingDirectory $repoRoot -Tag "resume"
    if ($resResume.Ok -and $resResume.Data.ok) {
        $d = $resResume.Data
        $r = $d.render
        $a = $d.audio
        $vqa = $r.videoQa
        $s7 = $r.section7Qa
        $det = $r.deterministicCheck
        $resumeValid = ($d.resumed -and $a.synthesizedLines -eq 0 -and $a.cachedLines -ge 1 -and $r.chunksReused -ge 1 -and $vqa.ok -and $s7.ok -and $det.match)
        $note = ("resumed={0}, synth={1}, cached={2}, chunksReused={3}/{4}, capFps={5}, drift={6}s, gpu={7}, qa={8}" -f `
            $d.resumed, $a.synthesizedLines, $a.cachedLines, $r.chunksReused, $r.totalChunks, `
            $r.captureFps, $vqa.avDriftSec, $r.usesHardwareGpu, $vqa.ok)
        if ($resumeValid) {
            Add-Result "4. Resume build & Video QA" "PASS" $note
        }
        else {
            Add-Result "4. Resume build & Video QA" "FAIL" ("Cache/resume check failed: " + $note)
        }
    }
    else {
        Add-Result "4. Resume build & Video QA" "FAIL" ("Exit code " + $resResume.ExitCode)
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
Add-Log ("  2. Resumed MP4     : " + (Join-Path $projectDir "out.mp4"))
Add-Log ("  3. Project logs    : " + (Join-Path $projectDir "logs"))
Add-Log ("Report written to: " + $reportPath)

[System.IO.File]::WriteAllLines($reportPath, $reportLines, $utf8NoBom)

if ($failCount -gt 0) {
    exit 1
}
exit 0
