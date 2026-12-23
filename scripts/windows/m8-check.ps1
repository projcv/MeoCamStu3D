<#
.SYNOPSIS
    M8 owner verification script for Meo Cam Studio on Windows PowerShell 5.1.
.DESCRIPTION
    - Strictly ASCII-safe source so Windows PowerShell 5.1 parses cleanly with or without BOM.
    - Runs completely offline without GEMINI_API_KEY.
    - Verifies M8 acceptance criteria (PLAN.md Sections 6, 10.4, 14 & 18):
      1. pnpm install (if remotion missing), pnpm build, pnpm typecheck, pnpm test (including Remotion engine, real @remotion/bundler, and motion-graphic skill tests).
      2. Validates skills/motion-graphic/examples/ngu-du-giac-bieu-do-30s.md and exports Vietnamese author guide for motion-graphic.
      3. Renders the full 30s Vietnamese chart video via Remotion + VieNeu-TTS + faster-whisper + FFmpeg using the exact same `pnpm studio:build` pipeline (`engine = "remotion"`), verifying out.mp4, videoQa.ok, deterministicCheck.match, and avDriftSec <= 0.05s.
    - Continues after any failed check and writes docs/reports/m8.txt with PASS / FAIL / NOT RUN table.
#>

param(
    [int]$ChunkSize = 300
)

$ErrorActionPreference = "Continue"

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[Console]::InputEncoding = $utf8NoBom
[Console]::OutputEncoding = $utf8NoBom
$OutputEncoding = $utf8NoBom

# Clear GEMINI_API_KEY in this process to prove M8 runs 100% offline with zero API keys
$env:GEMINI_API_KEY = ""

$brandName = "M" + [char]0x00E9 + "o Cam Studio"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot = (Resolve-Path (Join-Path $scriptDir "..\..")).Path
$reportDir = Join-Path $repoRoot "docs\reports"
$reportPath = Join-Path $reportDir "m8.txt"
$workDir = Join-Path $repoRoot ".tmp\m8-check"
$projectDir = Join-Path $workDir "project"
$guideOutPath = Join-Path $workDir "guide-motion-graphic.md"
$examplePath = Join-Path $repoRoot "skills\motion-graphic\examples\ngu-du-giac-bieu-do-30s.md"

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

    $stdoutFile = Join-Path $workDir ("stdout-" + $Tag + ".json")
    $stderrFile = Join-Path $workDir ("stderr-" + $Tag + ".log")
    if (Test-Path -LiteralPath $stdoutFile) { Remove-Item -Force -LiteralPath $stdoutFile }
    if (Test-Path -LiteralPath $stderrFile) { Remove-Item -Force -LiteralPath $stderrFile }

    $previousLocation = Get-Location
    try {
        Set-Location -LiteralPath $WorkingDirectory
        $quotedArgs = $Arguments | ForEach-Object {
            if ($_ -match "\s") { '"' + ($_ -replace '"', '\"') + '"' } else { $_ }
        }
        $cmdLine = "pnpm " + ($quotedArgs -join " ")
        $proc = Start-Process -FilePath "cmd.exe" `
            -ArgumentList @("/d", "/c", $cmdLine) `
            -WorkingDirectory $WorkingDirectory `
            -RedirectStandardOutput $stdoutFile `
            -RedirectStandardError $stderrFile `
            -NoNewWindow -Wait -PassThru

        $stdoutText = if (Test-Path -LiteralPath $stdoutFile) { Get-Content -Raw -LiteralPath $stdoutFile -Encoding UTF8 } else { "" }
        $stderrText = if (Test-Path -LiteralPath $stderrFile) { Get-Content -Raw -LiteralPath $stderrFile -Encoding UTF8 } else { "" }

        if ($stderrText) {
            Add-Log "--- stderr ---"
            foreach ($line in ($stderrText -split "`r?`n")) {
                if ($line.Trim().Length -gt 0) { Add-Log $line }
            }
        }
        if ($stdoutText) {
            Add-Log "--- stdout ---"
            foreach ($line in ($stdoutText -split "`r?`n")) {
                if ($line.Trim().Length -gt 0) { Add-Log $line }
            }
        }

        $parsed = $null
        if ($stdoutText -and $stdoutText.Trim().StartsWith("{")) {
            try { $parsed = $stdoutText | ConvertFrom-Json } catch { $parsed = $null }
        }

        return @{
            Ok       = ($proc.ExitCode -eq 0)
            ExitCode = $proc.ExitCode
            Stdout   = $stdoutText
            Stderr   = $stderrText
            Json     = $parsed
        }
    }
    catch {
        $msg = $_.Exception.Message
        Add-Log "ERROR: $msg"
        return @{
            Ok       = $false
            ExitCode = -1
            Stdout   = ""
            Stderr   = $msg
            Json     = $null
        }
    }
    finally {
        Set-Location -LiteralPath $previousLocation.Path
    }
}

Add-Log "============================================================"
Add-Log ($brandName + " - M8 Verification Report (Remotion Adapter + motion-graphic)")
Add-Log ("Timestamp : " + (Get-Date -Format "yyyy-MM-dd HH:mm:ss zzz"))
Add-Log ("Repo Root : " + $repoRoot)
Add-Log ("Example   : " + $examplePath)
Add-Log ("ChunkSize : " + $ChunkSize)
Add-Log "============================================================"

# Step 1: Ensure Remotion packages installed, then build, typecheck, and run Vitest suite
$remotionPkg = Join-Path $repoRoot "node_modules\remotion\package.json"
$bundlerPkg = Join-Path $repoRoot "node_modules\@remotion\bundler\package.json"
$rendererPkg = Join-Path $repoRoot "node_modules\@remotion\renderer\package.json"
if (-not (Test-Path -LiteralPath $remotionPkg) -or -not (Test-Path -LiteralPath $bundlerPkg) -or -not (Test-Path -LiteralPath $rendererPkg)) {
    Invoke-StepCommand -Title "Install Remotion dependencies (pnpm install)" -FilePath "pnpm" -Arguments @("install") -WorkingDirectory $repoRoot | Out-Null
}

$buildRes = Invoke-StepCommand -Title "Build Web UI & Typecheck (pnpm build)" -FilePath "pnpm" -Arguments @("build") -WorkingDirectory $repoRoot
$testRes = Invoke-StepCommand -Title "Run Vitest Suite (pnpm test)" -FilePath "pnpm" -Arguments @("test") -WorkingDirectory $repoRoot
if ($buildRes.Ok -and $testRes.Ok) {
    Add-Result -Step "1. Build, Typecheck & Automated Tests" -Status "PASS" -Note "pnpm build + pnpm test (including Remotion engine & real @remotion/bundler) passed"
} else {
    Add-Result -Step "1. Build, Typecheck & Automated Tests" -Status "FAIL" -Note ("build=" + $buildRes.ExitCode + ", test=" + $testRes.ExitCode)
}

# Step 2: Validate motion-graphic 30s chart example & export guide
$valRes = Invoke-StepCommand -Title "Validate motion-graphic 30s Chart Example" -FilePath "pnpm" -Arguments @("studio:validate", $examplePath) -WorkingDirectory $repoRoot
$guideRes = Invoke-StepCommand -Title "Export Vietnamese Author Guide for motion-graphic" -FilePath "pnpm" -Arguments @("studio:guide", "motion-graphic", "--out", $guideOutPath) -WorkingDirectory $repoRoot
$guideExists = Test-Path -LiteralPath $guideOutPath
if ($valRes.Ok -and $guideRes.Ok -and $guideExists) {
    Add-Result -Step "2. Validate Example & Export Guide" -Status "PASS" -Note "ngu-du-giac-bieu-do-30s.md valid; guide-motion-graphic.md exported"
} else {
    Add-Result -Step "2. Validate Example & Export Guide" -Status "FAIL" -Note ("validate=" + $valRes.ExitCode + ", guide=" + $guideRes.ExitCode + ", exists=" + $guideExists)
}

# Step 3: Full chart video render through Remotion (same video.md format -> MP4)
if (Test-Path -LiteralPath $projectDir) {
    Remove-Item -Recurse -Force -LiteralPath $projectDir
}
$buildArgs = @("studio:build", $examplePath, "--project-dir", $projectDir, "--chunk-size", [string]$ChunkSize, "--json")
$renderRes = Invoke-PnpmJsonStep -Title "Render Full 30s Chart Video via Remotion + VieNeu-TTS + faster-whisper + FFmpeg" -Arguments $buildArgs -WorkingDirectory $repoRoot -Tag "remotion-build"

$outMp4 = Join-Path $projectDir "out.mp4"
$mp4Exists = Test-Path -LiteralPath $outMp4
$stillsDir = Join-Path $projectDir "stills"
$stillCount = if (Test-Path -LiteralPath $stillsDir) { (Get-ChildItem -LiteralPath $stillsDir -Filter "shot-*.png").Count } else { 0 }

if ($renderRes.Ok -and $mp4Exists -and $renderRes.Json -and $renderRes.Json.ok -and $renderRes.Json.render.engine -eq "remotion" -and $renderRes.Json.render.videoQa.ok -and $renderRes.Json.render.deterministicCheck.match) {
    $r = $renderRes.Json.render
    $vqa = $r.videoQa
    Add-Result -Step "3. Full Chart Video Render via Remotion" -Status "PASS" -Note ("engine=remotion, out.mp4 OK (" + $vqa.width + "x" + $vqa.height + ", " + $vqa.videoDurationSec + "s, drift=" + $vqa.avDriftSec + "s, capFps=" + $r.captureFps + ", stills=" + $stillCount + ", det=MATCH)")
} else {
    $eng = if ($renderRes.Json -and $renderRes.Json.render) { $renderRes.Json.render.engine } else { "unknown" }
    Add-Result -Step "3. Full Chart Video Render via Remotion" -Status "FAIL" -Note ("exitCode=" + $renderRes.ExitCode + ", engine=" + $eng + ", mp4Exists=" + $mp4Exists + ", stills=" + $stillCount)
}

# Summary table
Add-Log ""
Add-Log "============================================================"
Add-Log "M8 SUMMARY TABLE"
Add-Log "============================================================"
$passCount = 0
$failCount = 0
$notRunCount = 0
foreach ($r in $results) {
    if ($r.Status -eq "PASS") { $passCount += 1 }
    elseif ($r.Status -eq "FAIL") { $failCount += 1 }
    else { $notRunCount += 1 }
    Add-Log ("[{0,-7}] {1} -- {2}" -f $r.Status, $r.Step, $r.Note)
}
Add-Log "------------------------------------------------------------"
Add-Log ("TOTAL: PASS={0}, FAIL={1}, NOT RUN={2}" -f $passCount, $failCount, $notRunCount)
Add-Log ("Report saved to: " + $reportPath)
if ($mp4Exists) {
    Add-Log ("Rendered MP4   : " + $outMp4)
}
if ($stillCount -gt 0) {
    Add-Log ("Shot Stills    : " + $stillsDir + " (" + $stillCount + " PNGs)")
}
Add-Log "============================================================"

[System.IO.File]::WriteAllLines($reportPath, $reportLines, $utf8NoBom)

if ($failCount -gt 0) {
    exit 1
}
exit 0
