# Instala o painel Fluss no Premiere (modo de desenvolvimento), sem tocar no Frey.
# - Cria um atalho (junction) desta pasta em %APPDATA%\Adobe\CEP\extensions\com.felix.fluss
# - Liga o PlayerDebugMode do CEP (necessario para extensoes sem assinatura), nas versoes 9 a 12
# Feche o Premiere antes. Para remover: .\install-cep.ps1 -Remove
param([switch]$Remove)
$ErrorActionPreference = 'Stop'
$source = $PSScriptRoot
$target = Join-Path $env:APPDATA 'Adobe\CEP\extensions\com.felix.fluss'

if (Get-Process -Name 'Adobe Premiere Pro' -ErrorAction SilentlyContinue) {
  Write-Host 'Feche o Premiere antes de instalar ou remover.' -ForegroundColor Yellow
  exit 1
}

# Versao antiga, com o nome Frey Curves (com.felix.freycurves): sai para o painel nao aparecer duas vezes.
$old = Join-Path $env:APPDATA 'Adobe\CEP\extensions\com.felix.freycurves'
if (Test-Path $old) {
  $item = Get-Item $old -Force
  $oldManifest = Join-Path $old 'CSXS\manifest.xml'
  if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { $item.Delete(); Write-Host 'Frey Curves (versao antiga) removido.' }
  elseif ((Test-Path $oldManifest) -and (Select-String -Path $oldManifest -Pattern 'ExtensionBundleId="com.felix.freycurves"' -Quiet)) {
    Remove-Item -LiteralPath $old -Recurse -Force; Write-Host 'Frey Curves (versao antiga) removido.'
  }
}

if (Test-Path $target) {
  $item = Get-Item $target -Force
  if (-not ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    Write-Host "Ja existe uma pasta comum em $target. Remova-a a mao; este script so substitui o atalho que ele mesmo cria." -ForegroundColor Yellow
    exit 1
  }
  $item.Delete()
  Write-Host "Atalho anterior removido: $target"
}
if ($Remove) { exit 0 }

New-Item -ItemType Directory -Force -Path (Split-Path $target) | Out-Null
New-Item -ItemType Junction -Path $target -Target $source | Out-Null
Write-Host "Painel ligado: $target -> $source"

foreach ($v in 9..12) {
  $key = "HKCU:\Software\Adobe\CSXS.$v"
  New-Item -Path $key -Force | Out-Null
  Set-ItemProperty -Path $key -Name 'PlayerDebugMode' -Value '1' -Type String
}
Write-Host 'PlayerDebugMode ligado (CSXS 9 a 12).'
Write-Host 'Abra o Premiere e use Janela > Extensoes > Fluss.'
