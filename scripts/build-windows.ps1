param(
  [ValidateSet('all', 'installer', 'portable')]
  [string]$Target = 'all'
)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$bin = Join-Path $root 'bin'
$temp = Join-Path $env:TEMP ('Brynetic-FFmpeg-' + [guid]::NewGuid().ToString('N'))
$archiveName = 'ffmpeg-9.1-essentials_build.zip'
$archiveUrl = 'https://www.gyan.dev/ffmpeg/builds/packages/ffmpeg-9.1-essentials_build.zip'
$expectedSha256 = 'b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd'
$sourceFiles = @(
  'ffmpeg.exe',
  'ffprobe.exe',
  'FFMPEG-LICENSE.txt',
  'FFMPEG-README.txt',
  'FFMPEG-BUILD-INFO.txt'
)
$backups = @{}

function Invoke-CheckedCommand([string]$Command, [string[]]$Arguments) {
  & $Command @Arguments
  if ($LASTEXITCODE -ne 0) {
    throw "Command failed with exit code $LASTEXITCODE`: $Command $($Arguments -join ' ')"
  }
}

try {
  Set-Location $root
  New-Item -ItemType Directory -Force -Path $bin, $temp | Out-Null

  foreach ($name in $sourceFiles) {
    $targetPath = Join-Path $bin $name
    if (Test-Path -LiteralPath $targetPath) {
      $backupPath = Join-Path $temp ("original-" + $name)
      Copy-Item -LiteralPath $targetPath -Destination $backupPath
      $backups[$name] = $backupPath
    } else {
      $backups[$name] = $null
    }
  }

  $archivePath = Join-Path $temp $archiveName
  Write-Host "Downloading pinned FFmpeg 9.1 Essentials from Gyan..."
  Invoke-WebRequest -UseBasicParsing -Uri $archiveUrl -OutFile $archivePath
  $actualSha256 = (Get-FileHash -LiteralPath $archivePath -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($actualSha256 -ne $expectedSha256) {
    throw "FFmpeg archive checksum mismatch. Expected $expectedSha256, received $actualSha256."
  }

  $extractDir = Join-Path $temp 'extracted'
  Expand-Archive -LiteralPath $archivePath -DestinationPath $extractDir
  $ffmpeg = Get-ChildItem -LiteralPath $extractDir -Recurse -File -Filter 'ffmpeg.exe' |
    Select-Object -First 1
  $ffprobe = Get-ChildItem -LiteralPath $extractDir -Recurse -File -Filter 'ffprobe.exe' |
    Select-Object -First 1
  $license = Get-ChildItem -LiteralPath $extractDir -Recurse -File -Filter 'LICENSE*' |
    Select-Object -First 1
  $readme = Get-ChildItem -LiteralPath $extractDir -Recurse -File -Filter 'README*' |
    Select-Object -First 1
  if (-not $ffmpeg -or -not $ffprobe -or -not $license -or -not $readme) {
    throw 'The verified FFmpeg archive is missing its executables (ffmpeg.exe / ffprobe.exe) or license materials.'
  }

  $versionOutput = (& $ffmpeg.FullName -hide_banner -version 2>&1 | Out-String)
  $protocolOutput = (& $ffmpeg.FullName -hide_banner -protocols 2>&1 | Out-String)
  $encoderOutput = (& $ffmpeg.FullName -hide_banner -encoders 2>&1 | Out-String)
  if ($versionOutput -notmatch 'ffmpeg version 9\.1') {
    throw 'The FFmpeg archive did not contain the expected 9.1 executable.'
  }
  if ($protocolOutput -notmatch '(?m)^\s*rtmp\s*$' -or $protocolOutput -notmatch '(?m)^\s*srt\s*$') {
    throw 'The FFmpeg executable must include both RTMP and SRT protocols.'
  }
  if ($encoderOutput -notmatch '\blibx264\b' -or $encoderOutput -notmatch '\baac\b') {
    throw 'The FFmpeg executable must include libx264 and AAC encoders.'
  }

  Copy-Item -LiteralPath $ffmpeg.FullName -Destination (Join-Path $bin 'ffmpeg.exe')
  Copy-Item -LiteralPath $ffprobe.FullName -Destination (Join-Path $bin 'ffprobe.exe')
  Copy-Item -LiteralPath $license.FullName -Destination (Join-Path $bin 'FFMPEG-LICENSE.txt')
  Copy-Item -LiteralPath $readme.FullName -Destination (Join-Path $bin 'FFMPEG-README.txt')
  @"
FFmpeg 9.1 Essentials, Windows x64 static build
Distributor: Gyan Doshi (https://www.gyan.dev/ffmpeg/builds/)
Archive: $archiveUrl
Archive SHA-256: $actualSha256
FFmpeg source: https://github.com/FFmpeg/FFmpeg/commit/74e4393595
License: GPL version 3; see FFMPEG-LICENSE.txt and FFMPEG-README.txt.
"@ | Set-Content -LiteralPath (Join-Path $bin 'FFMPEG-BUILD-INFO.txt') -Encoding UTF8

  Invoke-CheckedCommand 'npm.cmd' @('run', 'lint')
  Invoke-CheckedCommand 'npm.cmd' @('test')
  Invoke-CheckedCommand 'npm.cmd' @('run', 'build')
  Invoke-CheckedCommand 'npm.cmd' @('run', 'build:server')

  $builder = Join-Path $root 'node_modules\.bin\electron-builder.cmd'
  if (-not (Test-Path -LiteralPath $builder)) {
    throw 'electron-builder is missing. Run npm ci before packaging.'
  }
  if ($Target -eq 'all') {
    Invoke-CheckedCommand $builder @('--win', 'nsis', 'portable')
  } elseif ($Target -eq 'installer') {
    Invoke-CheckedCommand $builder @('--win', 'nsis')
  } else {
    Invoke-CheckedCommand $builder @('--win', 'portable')
  }
} finally {
  foreach ($name in $sourceFiles) {
    $targetPath = Join-Path $bin $name
    $backupPath = $backups[$name]
    if ($backupPath) {
      Copy-Item -LiteralPath $backupPath -Destination $targetPath -Force
    } elseif (Test-Path -LiteralPath $targetPath) {
      Remove-Item -LiteralPath $targetPath -Force
    }
  }
  if (Test-Path -LiteralPath $temp) {
    Remove-Item -LiteralPath $temp -Recurse -Force
  }
}
