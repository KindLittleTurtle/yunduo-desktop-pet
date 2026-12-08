param(
    [int]$ParentPid,
    [string]$TargetRoot,
    [string]$ZipPath,
    [string]$ExpectedHash,
    [string]$ExpectedVersion,
    [ValidateSet("wrapped", "single")]
    [string]$Layout,
    [string]$WorkDir,
    [switch]$NoLaunch
)

$ErrorActionPreference = "Stop"
$TargetRoot = [IO.Path]::GetFullPath($TargetRoot)
$ZipPath = [IO.Path]::GetFullPath($ZipPath)
$WorkDir = [IO.Path]::GetFullPath($WorkDir)
$logPath = Join-Path $WorkDir "apply.log"
$staging = Join-Path $WorkDir "staging"

function Write-Log([string]$Message) {
    $line = "[{0}] {1}" -f (Get-Date).ToString("yyyy-MM-dd HH:mm:ss"), $Message
    Add-Content -LiteralPath $logPath -Value $line -Encoding UTF8
}

function Show-Failure([string]$Message) {
    try {
        Add-Type -AssemblyName System.Windows.Forms
        [System.Windows.Forms.MessageBox]::Show(
            $Message + "`r`n`r`n日志：" + $logPath,
            "云朵桌宠 · 更新失败",
            [System.Windows.Forms.MessageBoxButtons]::OK,
            [System.Windows.Forms.MessageBoxIcon]::Error
        ) | Out-Null
    } catch {}
}

function Start-UpdatedApp {
    if ($Layout -eq "single") {
        $electron = Join-Path $TargetRoot "electron.exe"
        $appDir = Join-Path $TargetRoot "resources\app"
        if (Test-Path -LiteralPath $electron) {
            Start-Process -FilePath $electron -ArgumentList @("--no-sandbox", $appDir) -WorkingDirectory $TargetRoot
        }
        return
    }

    $launcher = Join-Path $TargetRoot "云朵桌宠.exe"
    if (!(Test-Path -LiteralPath $launcher)) {
        $launcher = Get-ChildItem -LiteralPath $TargetRoot -Filter "*.exe" -File |
            Where-Object { $_.Name -notmatch "卸载" } |
            Select-Object -First 1 -ExpandProperty FullName
    }
    if ($launcher -and (Test-Path -LiteralPath $launcher)) {
        Start-Process -FilePath $launcher -WorkingDirectory $TargetRoot
    }
}

try {
    New-Item -ItemType Directory -Path $WorkDir -Force | Out-Null
    Write-Log "start parent=$ParentPid target=$TargetRoot layout=$Layout version=$ExpectedVersion"

    if ($ParentPid -gt 0) {
        Write-Log "waiting for parent process"
        Wait-Process -Id $ParentPid -Timeout 60 -ErrorAction SilentlyContinue
        if (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue) {
            throw "主程序在 60 秒内没有退出，无法安全替换文件"
        }
        Start-Sleep -Milliseconds 800
    }

    if (!(Test-Path -LiteralPath $TargetRoot)) { throw "目标目录不存在：$TargetRoot" }
    if (!(Test-Path -LiteralPath $ZipPath)) { throw "更新包不存在：$ZipPath" }

    Write-Log "verifying sha256"
    $actualHash = (Get-FileHash -LiteralPath $ZipPath -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($actualHash -ne $ExpectedHash.ToLowerInvariant()) {
        throw "更新包 SHA256 不一致"
    }

    if (Test-Path -LiteralPath $staging) {
        $resolvedStaging = [IO.Path]::GetFullPath($staging)
        if (!$resolvedStaging.StartsWith($WorkDir, [StringComparison]::OrdinalIgnoreCase)) {
            throw "临时目录越界"
        }
        Remove-Item -LiteralPath $resolvedStaging -Recurse -Force
    }
    New-Item -ItemType Directory -Path $staging -Force | Out-Null
    Write-Log "extracting release zip"
    Expand-Archive -LiteralPath $ZipPath -DestinationPath $staging -Force

    $sourceRoot = $staging
    if (!(Test-Path -LiteralPath (Join-Path $sourceRoot "runtime"))) {
        $candidate = Get-ChildItem -LiteralPath $staging -Directory |
            Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName "runtime") } |
            Select-Object -First 1
        if (!$candidate) { throw "更新包中没有 runtime 目录" }
        $sourceRoot = $candidate.FullName
    }

    $packagePath = Join-Path $sourceRoot "runtime\resources\app\package.json"
    if (!(Test-Path -LiteralPath $packagePath)) { throw "更新包缺少 package.json" }
    $package = Get-Content -LiteralPath $packagePath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ([string]$package.version -ne $ExpectedVersion) {
        throw "更新包版本不一致：期望 $ExpectedVersion，实际 $($package.version)"
    }

    $parentDir = Split-Path -Parent $TargetRoot
    $leaf = Split-Path -Leaf $TargetRoot
    Get-ChildItem -LiteralPath $parentDir -Directory -Filter ($leaf + ".backup-*") -ErrorAction SilentlyContinue |
        ForEach-Object {
            try {
                Remove-Item -LiteralPath $_.FullName -Recurse -Force
                Write-Log ("removed old backup " + $_.FullName)
            } catch {
                Write-Log ("old backup kept " + $_.FullName + " (" + $_.Exception.Message + ")")
            }
        }
    $backup = Join-Path $parentDir ($leaf + ".backup-" + (Get-Date).ToString("yyyyMMdd-HHmmss"))
    if (Test-Path -LiteralPath $backup) { throw "备份目录已存在：$backup" }

    Write-Log "moving current version to backup=$backup"
    Move-Item -LiteralPath $TargetRoot -Destination $backup

    try {
        New-Item -ItemType Directory -Path $TargetRoot -Force | Out-Null
        if ($Layout -eq "single") {
            Write-Log "moving runtime payload into single-file installation"
            Get-ChildItem -LiteralPath (Join-Path $sourceRoot "runtime") -Force |
                Move-Item -Destination $TargetRoot -Force
        } else {
            Write-Log "moving portable release into installation"
            Get-ChildItem -LiteralPath $sourceRoot -Force |
                Move-Item -Destination $TargetRoot -Force
        }

        if ($Layout -eq "single") {
            $oldUserData = Join-Path $backup "resources\app\userdata"
            $newUserData = Join-Path $TargetRoot "resources\app\userdata"
        } else {
            $oldUserData = Join-Path $backup "runtime\resources\app\userdata"
            $newUserData = Join-Path $TargetRoot "runtime\resources\app\userdata"
        }
        if (Test-Path -LiteralPath $oldUserData) {
            Write-Log "restoring userdata"
            if (Test-Path -LiteralPath $newUserData) {
                Remove-Item -LiteralPath $newUserData -Recurse -Force
            }
            Copy-Item -LiteralPath $oldUserData -Destination $newUserData -Recurse -Force
        }

        Set-Content -LiteralPath (Join-Path $TargetRoot ".ready") -Value ("$ExpectedVersion " + (Get-Date).ToString("s")) -Encoding UTF8
        Write-Log "update applied; backup retained at $backup"
        @{
            status = "success"
            version = $ExpectedVersion
            backup = $backup
            finishedAt = (Get-Date).ToString("o")
        } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $WorkDir "update-result.json") -Encoding UTF8

        if (Test-Path -LiteralPath $staging) { Remove-Item -LiteralPath $staging -Recurse -Force }
        if (Test-Path -LiteralPath $ZipPath) { Remove-Item -LiteralPath $ZipPath -Force }
        if (!$NoLaunch) { Start-UpdatedApp }
    }
    catch {
        Write-Log ("apply failed: " + $_.Exception.Message)
        if (Test-Path -LiteralPath $TargetRoot) {
            Remove-Item -LiteralPath $TargetRoot -Recurse -Force
        }
        Move-Item -LiteralPath $backup -Destination $TargetRoot
        @{
            status = "error"
            version = $ExpectedVersion
            message = $_.Exception.Message
            finishedAt = (Get-Date).ToString("o")
        } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $WorkDir "update-result.json") -Encoding UTF8
        throw
    }
}
catch {
    Write-Log ("fatal: " + $_.Exception.ToString())
    if (!$NoLaunch) {
        Show-Failure ("更新没有完成，旧版本已保留或恢复。`r`n`r`n" + $_.Exception.Message)
    }
    exit 1
}
