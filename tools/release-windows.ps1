param([Parameter(Mandatory)][string]$OutDir)
$ErrorActionPreference='Stop'
$env:Path="$HOME/.cargo/bin;$env:Path"
Push-Location "$PSScriptRoot/.."
try {
  bun install --frozen-lockfile --ignore-scripts
  if ($LASTEXITCODE) {throw 'Dependency installation failed'}
  node tools/check-relic.mjs
  if ($LASTEXITCODE) {throw 'Missing project files'}
  npm test
  if ($LASTEXITCODE) {throw 'Application tests failed'}
  npm run desktop:test
  if ($LASTEXITCODE) {throw 'Native tests failed'}
  npm run desktop:build
  if ($LASTEXITCODE) {throw 'Release build failed'}
  & "$PSScriptRoot/verify-desktop.ps1"
  $version=(Get-Content src-tauri/tauri.conf.json -Raw | ConvertFrom-Json).version
  $release='src-tauri/target/release'
  New-Item -ItemType Directory -Path $OutDir | Out-Null
  $files=Copy-Item -LiteralPath "$release/Relic.exe","$release/bundle/nsis/Relic_${version}_x64-setup.exe" -Destination $OutDir -PassThru
  $files | ForEach-Object { "$((Get-FileHash $_.FullName).Hash)  $($_.Name)" } | Set-Content "$OutDir/SHA256SUMS.txt" -Encoding ascii
} finally { Pop-Location }
