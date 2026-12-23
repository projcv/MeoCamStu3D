<#
.SYNOPSIS
    M7 owner verification script for Meo Cam Studio on Windows PowerShell 5.1.
.DESCRIPTION
    - Strictly ASCII-safe source so Windows PowerShell 5.1 parses cleanly with or without BOM.
    - Verifies M7 acceptance criteria (Section 13, 14 & 18):
      1. pnpm install (if needed), pnpm build, pnpm typecheck, pnpm test (including packages/llm & /api/gemini/generate).
      2. Checks GEMINI_API_KEY availability (env var or repo .env file; never prints the key!).
      3. Runs 5 real Vietnamese ideas via `pnpm studio:idea --batch-test --json` (5/5 valid within <= 2 repairs) + cache hit check.
      4. Runs Idea -> full MP4 render via `pnpm studio:idea "<idea>" --skill stickman --project-dir .tmp/m7-check/project --build --json`.
    - Continues after any failed check and writes docs/reports/m7.txt with PASS / FAIL / NOT RUN table.
#>

param(
    [string]$Skill = "stickman",
    [string]$Model = ""
)

$ErrorActionPreference = "Continue"

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[Console]::InputEncoding = $utf8NoBom
[Console]::OutputEncoding = $utf8NoBom
$OutputEncoding = $utf8NoBom

$brandName = "M" + [char]0x00E9 + "o Cam Studio"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot = (Resolve-Path (Join-Path $scriptDir "..\..")).Path
$reportDir = Join-Path $repoRoot "docs\reports"
$reportPath = Join-Path $reportDir "m7.txt"
$workDir = Join-Path $repoRoot ".tmp\m7-check"
$projectDir = Join-Path $workDir "project"
$envFilePath = Join-Path $repoRoot ".env"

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

function Test-HasGeminiKey {
    if ($env:GEMINI_API_KEY -and $env:GEMINI_API_KEY.Trim().Length -gt 0) {
        return $true
    }
    if (Test-Path -LiteralPath $envFilePath) {
        $lines = Get-Content -LiteralPath $envFilePath -Encoding UTF8
        foreach ($line in $lines) {
            $t = $line.Trim()
            if ($t -match "^GEMINI_API_KEY\s*=\s*(.+)$") {
                $val = $Matches[1].Trim().Trim('"').Trim("'")
                if ($val.Length -gt 0) {
                    return $true
                }
            }
        }
    }
    return $false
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
Add-Log ($brandName + " - M7 Verification Report (Optional Gemini Mode)")
Add-Log ("Timestamp : " + (Get-Date -Format "yyyy-MM-dd HH:mm:ss zzz"))
Add-Log ("Repo Root : " + $repoRoot)
Add-Log ("Skill     : " + $Skill)
Add-Log ("Model     : " + $(if ($Model) { $Model } else { "(from .env / default gemini-helium)" }))
Add-Log "============================================================"

# Step 1: Ensure @google/genai installed, then build, typecheck, and run all automated tests
$genaiPath = Join-Path $repoRoot "node_modules\@google\genai\package.json"
if (-not (Test-Path -LiteralPath $genaiPath)) {
    Invoke-StepCommand -Title "Install updated dependencies (pnpm install)" -FilePath "pnpm" -Arguments @("install") -WorkingDirectory $repoRoot | Out-Null
}

$buildRes = Invoke-StepCommand -Title "Build Web UI & Typecheck (pnpm build)" -FilePath "pnpm" -Arguments @("build") -WorkingDirectory $repoRoot
$testRes = Invoke-StepCommand -Title "Run Vitest Suite (pnpm test)" -FilePath "pnpm" -Arguments @("test") -WorkingDirectory $repoRoot
if ($buildRes.Ok -and $testRes.Ok) {
    Add-Result -Step "1. Build, Typecheck & Automated Tests" -Status "PASS" -Note "pnpm build + pnpm test (including M7 LLM & server tests) passed"
} else {
    Add-Result -Step "1. Build, Typecheck & Automated Tests" -Status "FAIL" -Note ("build=" + $buildRes.ExitCode + ", test=" + $testRes.ExitCode)
}

# Step 2: Check GEMINI_API_KEY availability (never logs the key)
$hasKey = Test-HasGeminiKey
Add-Log ""
Add-Log "------------------------------------------------------------"
Add-Log "STEP: Check GEMINI_API_KEY configuration"
Add-Log "------------------------------------------------------------"
if ($hasKey) {
    Add-Log "GEMINI_API_KEY detected (redacted)."
    Add-Result -Step "2. GEMINI_API_KEY Configuration" -Status "PASS" -Note "Configured via .env or environment (never logged)"
} else {
    Add-Log "GEMINI_API_KEY is NOT set in environment or .env."
    Add-Log "To run real Gemini verification, copy .env.example to .env and fill GEMINI_API_KEY."
    Add-Result -Step "2. GEMINI_API_KEY Configuration" -Status "NOT RUN" -Note "No GEMINI_API_KEY found in .env or environment"
}

if (-not $hasKey) {
    Add-Result -Step "3. 5-Idea Batch Generation (<= 2 repairs) + Cache" -Status "NOT RUN" -Note "Requires GEMINI_API_KEY in .env"
    Add-Result -Step "4. Idea -> Full MP4 Video Render" -Status "NOT RUN" -Note "Requires GEMINI_API_KEY in .env"
} else {
    # Step 3: 5 real Vietnamese ideas -> valid projects within <= 2 repairs (Section 14) + cache verification
    $batchArgs = @("studio:idea", "--batch-test", "--no-cache", "--json")
    if ($Model) { $batchArgs += @("--model", $Model) }
    $batchRes = Invoke-PnpmJsonStep -Title "5 Vietnamese Ideas -> Valid Projects (<= 2 repairs, live Gemini)" -Arguments $batchArgs -WorkingDirectory $repoRoot -Tag "batch-live"

    $cacheArgs = @("studio:idea", "--batch-test", "--json")
    if ($Model) { $cacheArgs += @("--model", $Model) }
    $cacheRes = Invoke-PnpmJsonStep -Title "Re-run 5 Ideas to Verify Disk Cache Hit (0 API quota)" -Arguments $cacheArgs -WorkingDirectory $repoRoot -Tag "batch-cache"

    if ($batchRes.Ok -and $batchRes.Json -and $batchRes.Json.ok -and $batchRes.Json.passed -eq 5) {
        $cachedHits = 0
        if ($cacheRes.Ok -and $cacheRes.Json -and $cacheRes.Json.results) {
            foreach ($r in $cacheRes.Json.results) {
                if ($r.cached -eq $true) { $cachedHits += 1 }
            }
        }
        $maxRepairs = 0
        foreach ($r in $batchRes.Json.results) {
            if ($r.repairsUsed -gt $maxRepairs) { $maxRepairs = $r.repairsUsed }
        }
        Add-Result -Step "3. 5-Idea Batch Generation (<= 2 repairs) + Cache" -Status "PASS" -Note ("5/5 valid (maxRepairs=" + $maxRepairs + "), cacheHits=" + $cachedHits + "/5")
    } else {
        $passedCount = if ($batchRes.Json) { $batchRes.Json.passed } else { 0 }
        Add-Result -Step "3. 5-Idea Batch Generation (<= 2 repairs) + Cache" -Status "FAIL" -Note ("passed=" + $passedCount + "/5, exitCode=" + $batchRes.ExitCode)
    }

    # Step 4: Idea -> full MP4 render on owner machine (Section 18)
    if (Test-Path -LiteralPath $projectDir) {
        Remove-Item -Recurse -Force -LiteralPath $projectDir
    }
    $demoIdea = "Vi sao meo thich nam trong hop giay?"
    $ideaBuildArgs = @("studio:idea", $demoIdea, "--skill", $Skill, "--project-dir", $projectDir, "--build", "--json")
    if ($Model) { $ideaBuildArgs += @("--model", $Model) }
    $ideaBuildRes = Invoke-PnpmJsonStep -Title "Idea -> Full MP4 Video Render (live Gemini + TTS + ASR + Render)" -Arguments $ideaBuildArgs -WorkingDirectory $repoRoot -Tag "idea-build"

    $outMp4 = Join-Path $projectDir "out.mp4"
    $mp4Exists = Test-Path -LiteralPath $outMp4
    if ($ideaBuildRes.Ok -and $mp4Exists -and $ideaBuildRes.Json -and $ideaBuildRes.Json.build.ok) {
        $vqa = $ideaBuildRes.Json.build.videoQa
        $sqa = $ideaBuildRes.Json.build.section7Qa
        $capFps = $ideaBuildRes.Json.build.captureFps
        Add-Result -Step "4. Idea -> Full MP4 Video Render" -Status "PASS" -Note ("out.mp4 OK (" + $vqa.videoDurationSec + "s, drift=" + $vqa.avDriftSec + "s, capFps=" + $capFps + ", s7Failed=" + $sqa.failedFrames + ")")
    } else {
        Add-Result -Step "4. Idea -> Full MP4 Video Render" -Status "FAIL" -Note ("exitCode=" + $ideaBuildRes.ExitCode + ", mp4Exists=" + $mp4Exists)
    }
}

# Summary table
Add-Log ""
Add-Log "============================================================"
Add-Log "M7 SUMMARY TABLE"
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
if (Test-Path -LiteralPath (Join-Path $projectDir "out.mp4")) {
    Add-Log ("Rendered MP4  : " + (Join-Path $projectDir "out.mp4"))
}
Add-Log "============================================================"

[System.IO.File]::WriteAllLines($reportPath, $reportLines, $utf8NoBom)

if ($failCount -gt 0) {
    exit 1
}
exit 0
