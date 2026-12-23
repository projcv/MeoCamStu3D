<#
.SYNOPSIS
    M0 owner verification script for Meo Cam Studio on Windows PowerShell 5.1.
.DESCRIPTION
    - Works in Windows PowerShell 5.1 with UTF-8 output (saved with UTF-8 BOM and ASCII-safe source).
    - Works from paths containing spaces or Vietnamese characters.
    - Installs missing project dependencies (pnpm packages, uv worker venvs, Playwright Chromium).
    - Never modifies global Windows system settings.
    - Continues after any failed check and writes a single report to docs/reports/m0.txt.
.PARAMETER RefAudio
    Optional path to a local reference WAV voice file to test VieNeu voice cloning during M0.
#>
param(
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

# Construct Vietnamese strings via Unicode code points so PS 5.1 parses cleanly even if BOM is ever stripped
$brandName = "M" + [char]0x00E9 + "o Cam Studio"
$viTestFolder = "th" + [char]0x01B0 + " m" + [char]0x1EE5 + "c ki" + [char]0x1EC3 + "m tra"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot = (Resolve-Path (Join-Path $scriptDir "..\..")).Path
$reportDir = Join-Path $repoRoot "docs\reports"
$reportPath = Join-Path $reportDir "m0.txt"
$spikeDir = Join-Path $repoRoot ".tmp\m0-spike"
$ttsOutWav = Join-Path $spikeDir "tts-spike.wav"
$ttsVoicesJson = Join-Path $spikeDir "preset-voices.json"
$asrOutJson = Join-Path $spikeDir "asr-words.json"
$webglFramesDir = Join-Path $spikeDir "frames"
$ffmpegOutMp4 = Join-Path (Join-Path $spikeDir $viTestFolder) "out-spike.mp4"
$whisperModelsDir = Join-Path $repoRoot "models\faster-whisper"

New-Item -ItemType Directory -Force -Path $reportDir | Out-Null
New-Item -ItemType Directory -Force -Path $spikeDir | Out-Null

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
Add-Log ($brandName + " - M0 Windows Verification Report")
Add-Log ("Timestamp : " + (Get-Date -Format "yyyy-MM-dd HH:mm:ss zzz"))
Add-Log ("Repo Root : " + $repoRoot)
Add-Log ("PSVersion : " + $PSVersionTable.PSVersion.ToString())
Add-Log "============================================================"

# Check required host tools before installing project deps
$hasPnpm = $null -ne (Get-Command "pnpm" -ErrorAction SilentlyContinue)
$hasUv = $null -ne (Get-Command "uv" -ErrorAction SilentlyContinue)
$hasFfmpeg = $null -ne (Get-Command "ffmpeg" -ErrorAction SilentlyContinue)

if (-not $hasPnpm) {
    Add-Log "WARN: 'pnpm' not found in PATH. Install with: npm i -g pnpm@12.30.1"
    Add-Result "Setup: pnpm install" "FAIL" "pnpm not found (run: npm i -g pnpm@12.30.1)"
}
else {
    $resInstall = Invoke-StepCommand -Title "Setup: pnpm install" -FilePath "pnpm" -Arguments @("install") -WorkingDirectory $repoRoot
    if ($resInstall.Ok) {
        Add-Result "Setup: pnpm install" "PASS" "Workspace dependencies installed"
    }
    else {
        Add-Result "Setup: pnpm install" "FAIL" ("Exit code " + $resInstall.ExitCode)
    }

    $resPw = Invoke-StepCommand -Title "Setup: Playwright Chromium" -FilePath "pnpm" -Arguments @("exec", "playwright", "install", "chromium") -WorkingDirectory $repoRoot
    if ($resPw.Ok) {
        Add-Result "Setup: Playwright Chromium" "PASS" "Chromium binary ready"
    }
    else {
        Add-Result "Setup: Playwright Chromium" "FAIL" ("Exit code " + $resPw.ExitCode)
    }
}

if (-not $hasUv) {
    Add-Log "WARN: 'uv' not found in PATH. Install with: winget install --id=astral-sh.uv -e"
    Add-Result "Setup: workers/tts uv sync" "FAIL" "uv not found"
    Add-Result "Setup: workers/asr uv sync" "FAIL" "uv not found"
}
else {
    $ttsDir = Join-Path $repoRoot "workers\tts"
    $resTtsSync = Invoke-StepCommand -Title "Setup: workers/tts uv sync (Python 3.12)" -FilePath "uv" -Arguments @("sync", "--python", "3.12") -WorkingDirectory $ttsDir
    if ($resTtsSync.Ok) {
        Add-Result "Setup: workers/tts uv sync" "PASS" "workers/tts synced and uv.lock updated"
    }
    else {
        Add-Result "Setup: workers/tts uv sync" "FAIL" ("Exit code " + $resTtsSync.ExitCode)
    }

    $asrDir = Join-Path $repoRoot "workers\asr"
    $resAsrSync = Invoke-StepCommand -Title "Setup: workers/asr uv sync (Python 3.12)" -FilePath "uv" -Arguments @("sync", "--python", "3.12") -WorkingDirectory $asrDir
    if ($resAsrSync.Ok) {
        Add-Result "Setup: workers/asr uv sync" "PASS" "workers/asr synced and uv.lock updated"
    }
    else {
        Add-Result "Setup: workers/asr uv sync" "FAIL" ("Exit code " + $resAsrSync.ExitCode)
    }
}

# 1. studio:doctor
if ($hasPnpm) {
    $resDoctor = Invoke-StepCommand -Title "Check 1: pnpm studio:doctor" -FilePath "pnpm" -Arguments @("studio:doctor") -WorkingDirectory $repoRoot
    if ($resDoctor.Ok -and ($resDoctor.Output -notmatch "([1-9]\d*)\s+FAIL")) {
        Add-Result "1. studio:doctor" "PASS" "All doctor checks passed"
    }
    elseif ($resDoctor.Ok) {
        Add-Result "1. studio:doctor" "FAIL" "Doctor reported one or more FAIL items (see log above)"
    }
    else {
        Add-Result "1. studio:doctor" "FAIL" ("Exit code " + $resDoctor.ExitCode)
    }

    # 2. Typecheck + Unit tests (TS + Python TTS worker)
    $resType = Invoke-StepCommand -Title "Check 2a: pnpm typecheck" -FilePath "pnpm" -Arguments @("typecheck") -WorkingDirectory $repoRoot
    $resTest = Invoke-StepCommand -Title "Check 2b: pnpm test" -FilePath "pnpm" -Arguments @("test") -WorkingDirectory $repoRoot
    $pyTestOk = $true
    if ($hasUv) {
        $ttsDir = Join-Path $repoRoot "workers\tts"
        $resPyTest = Invoke-StepCommand -Title "Check 2c: Python TTS worker unit tests" -FilePath "uv" -Arguments @("run", "python", "-m", "unittest", "test_worker.py") -WorkingDirectory $ttsDir
        $pyTestOk = $resPyTest.Ok
    }
    if ($resType.Ok -and $resTest.Ok -and $pyTestOk) {
        Add-Result "2. Typecheck & unit tests" "PASS" "tsc --noEmit, vitest, and Python worker tests passed"
    }
    else {
        Add-Result "2. Typecheck & unit tests" "FAIL" ("typecheck=" + $resType.ExitCode + ", test=" + $resTest.ExitCode + ", pyTest=" + $pyTestOk)
    }
}
else {
    Add-Result "1. studio:doctor" "NOT RUN" "pnpm missing"
    Add-Result "2. Typecheck & unit tests" "NOT RUN" "pnpm missing"
}

# 3. VieNeu-TTS spike
$ttsSpikeOk = $false
if ($hasUv) {
    $ttsDir = Join-Path $repoRoot "workers\tts"
    $ttsArgs = @("run", "python", "spike.py", "--out", $ttsOutWav, "--voices-out", $ttsVoicesJson)
    if (-not [string]::IsNullOrWhiteSpace($RefAudio)) {
        $ttsArgs += @("--ref-audio", $RefAudio)
    }
    $resTts = Invoke-StepCommand -Title "Check 3: VieNeu-TTS v3 Turbo spike" -FilePath "uv" -Arguments $ttsArgs -WorkingDirectory $ttsDir
    if ($resTts.Ok -and (Test-Path -LiteralPath $ttsOutWav)) {
        $ttsSpikeOk = $true
        Add-Result "3. VieNeu-TTS spike" "PASS" ("WAV saved: " + $ttsOutWav)
    }
    else {
        Add-Result "3. VieNeu-TTS spike" "FAIL" ("Exit code " + $resTts.ExitCode)
    }
}
else {
    Add-Result "3. VieNeu-TTS spike" "NOT RUN" "uv missing"
}

# 4. faster-whisper ASR spike
if ($hasUv -and $ttsSpikeOk) {
    $asrDir = Join-Path $repoRoot "workers\asr"
    $asrArgs = @("run", "python", "spike.py", "--audio", $ttsOutWav, "--out", $asrOutJson, "--model", "medium", "--download-root", $whisperModelsDir)
    $resAsr = Invoke-StepCommand -Title "Check 4: faster-whisper word timestamps spike" -FilePath "uv" -Arguments $asrArgs -WorkingDirectory $asrDir
    if ($resAsr.Ok -and (Test-Path -LiteralPath $asrOutJson)) {
        Add-Result "4. faster-whisper spike" "PASS" ("Words JSON saved: " + $asrOutJson)
    }
    else {
        Add-Result "4. faster-whisper spike" "FAIL" ("Exit code " + $resAsr.ExitCode)
    }
}
else {
    $reason = if (-not $hasUv) { "uv missing" } else { "TTS WAV was not generated" }
    Add-Result "4. faster-whisper spike" "NOT RUN" $reason
}

# 5. Playwright WebGL capture spike
$webglSpikeOk = $false
if ($hasPnpm) {
    $resWebgl = Invoke-StepCommand -Title "Check 5: Playwright WebGL capture spike (60 frames, 1080x1920)" -FilePath "pnpm" -Arguments @("spike:webgl", "--frames", "60", "--out-dir", $webglFramesDir) -WorkingDirectory $repoRoot
    if ($resWebgl.Ok) {
        $webglSpikeOk = $true
        Add-Result "5. WebGL capture spike" "PASS" "60 frames captured and deterministic check passed"
    }
    else {
        Add-Result "5. WebGL capture spike" "FAIL" ("Exit code " + $resWebgl.ExitCode)
    }
}
else {
    Add-Result "5. WebGL capture spike" "NOT RUN" "pnpm missing"
}

# 6. FFmpeg + ffprobe spike
if ($hasPnpm -and $hasFfmpeg) {
    $ffArgs = @("spike:ffmpeg", "--out", $ffmpegOutMp4)
    if ($webglSpikeOk -and $ttsSpikeOk) {
        $ffArgs += @("--frames-dir", $webglFramesDir, "--audio", $ttsOutWav)
    }
    $resFf = Invoke-StepCommand -Title "Check 6: FFmpeg encode + ffprobe verification" -FilePath "pnpm" -Arguments $ffArgs -WorkingDirectory $repoRoot
    if ($resFf.Ok -and (Test-Path -LiteralPath $ffmpegOutMp4)) {
        Add-Result "6. FFmpeg + ffprobe spike" "PASS" ("MP4 saved: " + $ffmpegOutMp4)
    }
    else {
        Add-Result "6. FFmpeg + ffprobe spike" "FAIL" ("Exit code " + $resFf.ExitCode)
    }
}
else {
    $reason = if (-not $hasPnpm) { "pnpm missing" } else { "ffmpeg not found in PATH" }
    Add-Result "6. FFmpeg + ffprobe spike" "NOT RUN" $reason
}

# Summary table
Add-Log ""
Add-Log "============================================================"
Add-Log "SUMMARY TABLE (PASS / FAIL / NOT RUN)"
Add-Log "============================================================"
Add-Log ("{0,-30} | {1,-8} | {2}" -f "Check", "Status", "Note")
Add-Log ("{0,-30}-+-{1,-8}-+-{2}" -f ("-" * 30), ("-" * 8), ("-" * 40))

$passCount = 0
$failCount = 0
$notRunCount = 0

foreach ($r in $results) {
    Add-Log ("{0,-30} | {1,-8} | {2}" -f $r.Step, $r.Status, $r.Note)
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
