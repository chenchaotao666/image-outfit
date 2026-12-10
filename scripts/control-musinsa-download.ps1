param(
    [Parameter(Mandatory=$true)]
    [ValidateSet('Pause','Resume','Status')]
    [string]$Action,
    [ValidateRange(1,32)]
    [int]$Workers = 12
)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$downloadRoot = Join-Path $projectRoot 'images\musinsa'
$statePath = Join-Path $downloadRoot 'crawl-state.json'
$stopPath = Join-Path $downloadRoot 'STOP'
$scriptPath = Join-Path $PSScriptRoot 'download-musinsa-all.py'
New-Item -ItemType Directory -Path $downloadRoot -Force | Out-Null

function Read-DownloadState {
    if (Test-Path -LiteralPath $statePath) {
        return (Get-Content -LiteralPath $statePath -Raw -Encoding UTF8 | ConvertFrom-Json)
    }
    return $null
}
function Get-DownloadProcess {
    $snapshot = Read-DownloadState
    if ($snapshot -and $snapshot.pid) {
        $candidate = Get-CimInstance Win32_Process -Filter "ProcessId=$([int]$snapshot.pid)" -ErrorAction SilentlyContinue
        if ($candidate -and $candidate.Name -match '^python(w)?\.exe$' -and $candidate.CommandLine -match 'download-musinsa-all\.py') {
            return $candidate
        }
    }
    return $null
}

switch ($Action) {
    'Pause' {
        [System.IO.File]::WriteAllText($stopPath, 'Pause requested by user')
        if (Get-DownloadProcess) {
            Write-Host 'Pause requested. The current page will finish and save its checkpoint, then stop.'
            Write-Host 'Images and progress are preserved. Run resume-musinsa-download.cmd to continue.'
        } else {
            Write-Host 'Downloader is not running. Pause marker saved; existing images and progress are preserved.'
        }
    }
    'Resume' {
        if ((Test-Path -LiteralPath $stopPath) -and (Get-DownloadProcess)) {
            Write-Host 'Waiting for the previous pause request to finish safely...'
            $deadline = (Get-Date).AddSeconds(180)
            while ((Get-DownloadProcess) -and (Get-Date) -lt $deadline) { Start-Sleep -Seconds 2 }
            if (Get-DownloadProcess) {
                throw 'Still finishing the current page. Wait a little and run Resume again; no duplicate download was started.'
            }
        }
        if (Get-DownloadProcess) {
            Write-Host 'Downloader is already running. No duplicate process started.'
            break
        }
        $snapshot = Read-DownloadState
        if ($snapshot -and $snapshot.status -eq 'complete') {
            Write-Host 'Download is already complete.'
            break
        }
        if (Test-Path -LiteralPath $stopPath) { Remove-Item -LiteralPath $stopPath }
        $pythonPath = (Get-Command python -ErrorAction Stop).Source
        $stamp = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
        foreach ($name in @('download.log','download-error.log')) {
            $logPath = Join-Path $downloadRoot $name
            if (Test-Path -LiteralPath $logPath) {
                Copy-Item -LiteralPath $logPath -Destination (Join-Path $downloadRoot "$name.$stamp.bak")
            }
        }
        $arguments = '-u "' + $scriptPath + '" --workers ' + $Workers
        $process = Start-Process -FilePath $pythonPath -ArgumentList $arguments -WorkingDirectory $projectRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $downloadRoot 'download.log') -RedirectStandardError (Join-Path $downloadRoot 'download-error.log') -PassThru
        Write-Host "Started background downloader. PID=$($process.Id), workers=$Workers. Existing checkpoint and deletion records are reused."
        Write-Host "Progress: $statePath"
    }
    'Status' {
        $snapshot = Read-DownloadState
        if ($snapshot) { $snapshot | Select-Object status,current_page,pages_completed,downloaded_images,failed_images,workers,last_error,updated_at }
        Write-Host "Process running: $([bool](Get-DownloadProcess))"
        Write-Host "Pause requested: $(Test-Path -LiteralPath $stopPath)"
    }
}
