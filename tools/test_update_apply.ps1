param(
    [string]$Helper = (Join-Path $PSScriptRoot "..\pets\yunduo\src\update-apply.ps1")
)

$ErrorActionPreference = "Stop"
$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$tempRoot = Join-Path $workspace ("tmp\update-apply-test-" + [DateTimeOffset]::Now.ToUnixTimeMilliseconds())
$windowsPowerShell = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"

function Write-TextFile([string]$Path, [string]$Text) {
    New-Item -ItemType Directory -Path (Split-Path -Parent $Path) -Force | Out-Null
    [IO.File]::WriteAllText($Path, $Text, [Text.UTF8Encoding]::new($false))
}

function Run-Case([string]$Name, [string]$Layout) {
    $case = Join-Path $tempRoot $Name
    $target = Join-Path $case "target"
    $release = Join-Path $case "release"
    $work = Join-Path $case "work"

    if ($Layout -eq "single") {
        Write-TextFile (Join-Path $target "electron.exe") "old-electron"
        Write-TextFile (Join-Path $target "resources\app\package.json") '{"version":"1.3.0-pre"}'
        Write-TextFile (Join-Path $target "resources\app\userdata\settings.json") '{"scale":1.7}'
        Write-TextFile (Join-Path $release "runtime\electron.exe") "new-electron"
        Write-TextFile (Join-Path $release "runtime\resources\app\package.json") '{"version":"2.0.0"}'
    } else {
        Write-TextFile (Join-Path $target "runtime\electron.exe") "old-electron"
        Write-TextFile (Join-Path $target "runtime\resources\app\package.json") '{"version":"1.3.0-pre"}'
        Write-TextFile (Join-Path $target "runtime\resources\app\userdata\settings.json") '{"scale":1.8}'
        Write-TextFile (Join-Path $target "launcher.exe") "old-launcher"
        Write-TextFile (Join-Path $release "runtime\electron.exe") "new-electron"
        Write-TextFile (Join-Path $release "runtime\resources\app\package.json") '{"version":"2.0.0"}'
        Write-TextFile (Join-Path $release "launcher.exe") "new-launcher"
    }

    New-Item -ItemType Directory -Path (Join-Path $case "target.backup-20200101-000000") -Force | Out-Null
    $zip = Join-Path $case "update.zip"
    Compress-Archive -Path (Join-Path $release "*") -DestinationPath $zip -Force
    $hash = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant()

    & $windowsPowerShell -NoProfile -ExecutionPolicy Bypass -File $Helper `
        -ParentPid 0 -TargetRoot $target -ZipPath $zip -ExpectedHash $hash `
        -ExpectedVersion "2.0.0" -Layout $Layout -WorkDir $work -NoLaunch
    if ($LASTEXITCODE -ne 0) { throw "update helper failed for $Name" }

    $packagePath = if ($Layout -eq "single") {
        Join-Path $target "resources\app\package.json"
    } else {
        Join-Path $target "runtime\resources\app\package.json"
    }
    $dataPath = if ($Layout -eq "single") {
        Join-Path $target "resources\app\userdata\settings.json"
    } else {
        Join-Path $target "runtime\resources\app\userdata\settings.json"
    }
    $package = Get-Content -LiteralPath $packagePath -Raw | ConvertFrom-Json
    $settings = Get-Content -LiteralPath $dataPath -Raw | ConvertFrom-Json
    if ($package.version -ne "2.0.0") { throw "$Name version mismatch" }
    if ($Layout -eq "single" -and $settings.scale -ne 1.7) { throw "$Name userdata mismatch" }
    if ($Layout -eq "wrapped" -and $settings.scale -ne 1.8) { throw "$Name userdata mismatch" }
    $backups = @(Get-ChildItem -LiteralPath $case -Directory -Filter "target.backup-*")
    if ($backups.Count -ne 1) { throw "$Name expected exactly one backup, got $($backups.Count)" }
    Write-Host "PASS $Name version=$($package.version) scale=$($settings.scale) backups=$($backups.Count)"
}

try {
    New-Item -ItemType Directory -Path $tempRoot -Force | Out-Null
    Run-Case "single" "single"
    Run-Case "wrapped" "wrapped"
    Write-Host "OK: update helper passed for single and wrapped layouts"
} finally {
    $resolvedTemp = [IO.Path]::GetFullPath($tempRoot)
    $tmpRoot = [IO.Path]::GetFullPath((Join-Path $workspace "tmp")) + [IO.Path]::DirectorySeparatorChar
    if ($resolvedTemp.StartsWith($tmpRoot, [StringComparison]::OrdinalIgnoreCase) -and (Test-Path -LiteralPath $resolvedTemp)) {
        Remove-Item -LiteralPath $resolvedTemp -Recurse -Force
    }
}
