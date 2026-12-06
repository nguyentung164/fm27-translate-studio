param(
  [switch]$SkipBuild,
  [switch]$SkipE2E,
  [switch]$SkipSmoke
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$results = [System.Collections.Generic.List[object]]::new()

function Run-Gate {
  param(
    [string]$Name,
    [scriptblock]$Action
  )
  Write-Host ""
  Write-Host "============================================================" -ForegroundColor Cyan
  Write-Host "  GATE: $Name" -ForegroundColor Cyan
  Write-Host "============================================================" -ForegroundColor Cyan
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  try {
    & $Action
    if ($LASTEXITCODE -and $LASTEXITCODE -ne 0) {
      throw "Command exited with code $LASTEXITCODE"
    }
    $sw.Stop()
    $results.Add([pscustomobject]@{
      Gate = $Name
      Status = "PASS"
      Duration = "{0:N1}s" -f $sw.Elapsed.TotalSeconds
    })
    Write-Host "  -> PASS ($("{0:N1}s" -f $sw.Elapsed.TotalSeconds))" -ForegroundColor Green
  } catch {
    $sw.Stop()
    $results.Add([pscustomobject]@{
      Gate = $Name
      Status = "FAIL"
      Duration = "{0:N1}s" -f $sw.Elapsed.TotalSeconds
    })
    Write-Host "  -> FAIL: $($_.Exception.Message)" -ForegroundColor Red
    Print-Summary
    exit 1
  }
}

function Print-Summary {
  Write-Host ""
  Write-Host "==================== RELEASE QA SUMMARY ====================" -ForegroundColor Yellow
  $results | Format-Table -AutoSize
}

# Gate 1: TypeScript Typecheck
Run-Gate "1. TypeScript (tsc --noEmit)" {
  $global:LASTEXITCODE = 0
  npx tsc --noEmit
}

# Gate 2: ESLint + React Hooks Rules
Run-Gate "2. ESLint & React Hooks" {
  $global:LASTEXITCODE = 0
  npx eslint src
}

# Gate 3: Tauri IPC Contract Check (api.ts <-> lib.rs)
Run-Gate "3. Tauri IPC Contract (api.ts <-> lib.rs)" {
  $global:LASTEXITCODE = 0
  node scripts/verify-ipc-contract.mjs
}

# Gate 4: Rust Clippy (zero warnings)
Run-Gate "4. Rust Clippy (-D warnings)" {
  $global:LASTEXITCODE = 0
  Push-Location "src-tauri"
  try {
    cargo clippy --all-targets -- -D warnings
  } finally {
    Pop-Location
  }
}

# Gate 5: Rust Unit + Sandbox + Real FM27 Integration Tests (release speed)
Run-Gate "5. Rust Test Suite (Unit + Sandbox + 198k FM27)" {
  $global:LASTEXITCODE = 0
  Push-Location "src-tauri"
  try {
    cargo test --release
  } finally {
    Pop-Location
  }
}

# Gate 6: Standalone Tauri Build (embeds dist/ with custom-protocol)
if (-not $SkipBuild) {
  Run-Gate "6. Standalone Tauri Build (--no-bundle)" {
    $global:LASTEXITCODE = 0
    npx tauri build --no-bundle
  }
} else {
  Run-Gate "6. Frontend Build (vite build)" {
    $global:LASTEXITCODE = 0
    pnpm run build
  }
}

# Gate 7: Playwright Multi-Viewport Dark & Light E2E Suite
if (-not $SkipE2E) {
  Run-Gate "7. Playwright E2E (Welcome + Dark/Light + 1100x700 & 1440x900)" {
    $global:LASTEXITCODE = 0
    python tests/e2e/release_e2e.py
  }
}

# Gate 8: Standalone .exe Clean-Machine Smoke Test
if (-not $SkipSmoke) {
  Run-Gate "8. Standalone .exe Clean-Machine Smoke Test" {
    $global:LASTEXITCODE = 0
    pwsh -NoProfile -ExecutionPolicy Bypass -File scripts/smoke-exe.ps1
  }
}

Print-Summary
Write-Host "ALL RELEASE QA GATES PASSED — READY FOR IN-GAME FM27 CHECK & RELEASE!" -ForegroundColor Green
