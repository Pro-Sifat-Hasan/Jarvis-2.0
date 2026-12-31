# Installs offline voice-to-text into the data folder (about 2 GB). Needs Python 3.10+.
$root = Split-Path $PSScriptRoot
$ErrorActionPreference = 'Stop'
$cfg = Get-Content (Join-Path $root 'config.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$data = if ($cfg.dataDir) { $cfg.dataDir } else { 'data' }
if (-not [IO.Path]::IsPathRooted($data)) { $data = Join-Path $root $data }
$voice = Join-Path $data 'voice'
New-Item -ItemType Directory -Force $voice | Out-Null
python -m venv (Join-Path $voice 'venv')
if ($LASTEXITCODE -ne 0) { throw 'Python was not found or could not make the folder.' }
$py = Join-Path $voice 'venv\Scripts\python.exe'
$env:PIP_CACHE_DIR = Join-Path $data 'pip-cache'
& $py -m pip install faster-whisper
if ($LASTEXITCODE -ne 0) { throw 'The voice library could not be installed.' }
$model = (Join-Path $voice 'model')
& $py -c "import sys; from faster_whisper import download_model; download_model('large-v3-turbo', output_dir=sys.argv[1])" $model
if ($LASTEXITCODE -ne 0) { throw 'The voice model could not be downloaded. Run this script again to continue.' }
Write-Host 'Voice is ready. Restart the bot.'
