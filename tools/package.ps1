# Monta o pacote de distribuicao em dist\: so o que o painel usa (sem testes, ferramentas, rascunhos, copias de
# seguranca do modelo nem .debug). Gera dist\Fluss-<versao>.zip com Instalar.cmd / Instalar.ps1.
# Se houver ZXPSignCmd.exe e um certificado (.p12), tambem gera o .zxp assinado:
#   .\tools\package.ps1 -Sign -Cert C:\certs\frey.p12 -Password ****
param([switch]$Sign, [string]$Cert, [string]$Password, [string]$ZxpSignCmd = 'ZXPSignCmd.exe')
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
[xml]$manifest = Get-Content -Raw -LiteralPath (Join-Path $root 'CSXS\manifest.xml')
$version = $manifest.ExtensionManifest.ExtensionBundleVersion
$dist = Join-Path $root 'dist'
$stage = Join-Path $dist 'Fluss'

# Arquivos usados em tempo de execucao (o resto fica de fora).
$files = @(
  'CSXS\manifest.xml',
  'ui\index.html', 'ui\curves.css', 'ui\curves.js',
  'jsx\fluss.jsx',
  'cep\host.js', 'cep\keys.ps1',
  'src\apply-timing.cjs', 'src\audio-effects.cjs', 'src\curve.js', 'src\helper-project.cjs',
  'src\overwrite-project.cjs', 'src\preset-builder.cjs', 'src\selection-probe.cjs', 'src\target-plan.cjs',
  'template\FlussModelo.prproj', 'template\silencio-estereo.wav'
)

if (Test-Path $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
New-Item -ItemType Directory -Force -Path $stage | Out-Null
foreach ($f in $files) {
  $from = Join-Path $root $f
  if (-not (Test-Path -LiteralPath $from)) { throw "Falta $f" }
  $to = Join-Path $stage $f
  New-Item -ItemType Directory -Force -Path (Split-Path $to) | Out-Null
  Copy-Item -LiteralPath $from -Destination $to
}
if (Get-ChildItem -LiteralPath $stage -Recurse -Force -Filter '.debug') { throw '.debug no pacote' }

foreach ($f in 'LICENSE', 'NOTICE') { Copy-Item -LiteralPath (Join-Path $root $f) -Destination (Join-Path $stage $f) }
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'instalar-usuario.ps1') -Destination (Join-Path $stage 'Instalar.ps1')
Set-Content -LiteralPath (Join-Path $stage 'Instalar.cmd') -Encoding ASCII -Value @(
  '@echo off',
  'powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Instalar.ps1" %*',
  'pause'
)
Set-Content -LiteralPath (Join-Path $stage 'Remover.cmd') -Encoding ASCII -Value @(
  '@echo off',
  'powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Instalar.ps1" -Remover',
  'pause'
)
Set-Content -LiteralPath (Join-Path $stage 'LEIA-ME.txt') -Encoding UTF8 -Value @(
  "Fluss $version - painel de curvas para o Premiere Pro 2026 ou mais novo (Windows).",
  '',
  '1. Feche o Premiere.',
  '2. Clique duas vezes em Instalar.cmd.',
  "3. Abra o Premiere: Janela > Extens$([char]0xF5)es > Fluss.",
  '',
  'Para remover: feche o Premiere e clique duas vezes em Remover.cmd.'
)

$zip = Join-Path $dist "Fluss-$version.zip"
if (Test-Path $zip) { Remove-Item -LiteralPath $zip -Force }
# tar.exe do Windows grava o zip com barras normais (o Compress-Archive do PowerShell 5.1 usa barras invertidas,
# que quebram a extracao fora do Windows).
$tar = Join-Path $env:SystemRoot 'System32\tar.exe'
if (Test-Path $tar) { & $tar -a -c -f $zip -C $dist 'Fluss'; if ($LASTEXITCODE) { throw 'tar falhou' } }
else { Compress-Archive -Path $stage -DestinationPath $zip }
Write-Host "Pacote: $zip"

if ($Sign) {
  if (-not $Cert -or -not (Test-Path $Cert)) { throw 'Informe -Cert com o certificado .p12.' }
  $zxp = Join-Path $dist "Fluss-$version.zxp"
  if (Test-Path $zxp) { Remove-Item -LiteralPath $zxp -Force }
  # O .zxp leva so a extensao (sem o instalador).
  $ext = Join-Path $dist 'zxp-stage'
  if (Test-Path $ext) { Remove-Item -LiteralPath $ext -Recurse -Force }
  New-Item -ItemType Directory -Force -Path $ext | Out-Null
  foreach ($name in 'CSXS', 'ui', 'jsx', 'cep', 'src', 'template') { Copy-Item -LiteralPath (Join-Path $stage $name) -Destination $ext -Recurse }
  & $ZxpSignCmd -sign $ext $zxp $Cert $Password -tsa http://timestamp.digicert.com
  if ($LASTEXITCODE -ne 0) { throw 'ZXPSignCmd falhou.' }
  Remove-Item -LiteralPath $ext -Recurse -Force
  Write-Host "Assinado: $zxp"
}
