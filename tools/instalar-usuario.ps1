# Instalador do Fluss para quem recebe o pacote (vai na raiz do pacote como Instalar.ps1).
# - Copia o painel para %APPDATA%\Adobe\CEP\extensions\com.felix.fluss
# - Liga o PlayerDebugMode do CEP (o painel nao e assinado), nas versoes 9 a 20
# Feche o Premiere antes. Para remover: Instalar.ps1 -Remover
param([switch]$Remover)
$ErrorActionPreference = 'Stop'
$source = $PSScriptRoot
$target = Join-Path $env:APPDATA 'Adobe\CEP\extensions\com.felix.fluss'

if (Get-Process -Name 'Adobe Premiere Pro' -ErrorAction SilentlyContinue) {
  Write-Host 'Feche o Premiere antes de instalar ou remover o Fluss.' -ForegroundColor Yellow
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
  if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
    $item.Delete() # atalho da versao de desenvolvimento: sai so o atalho
  } else {
    $manifest = Join-Path $target 'CSXS\manifest.xml'
    if (-not ((Test-Path $manifest) -and (Select-String -Path $manifest -Pattern 'ExtensionBundleId="com.felix.fluss"' -Quiet))) {
      Write-Host "A pasta $target nao parece ser do Fluss. Nada foi mudado." -ForegroundColor Yellow
      exit 1
    }
    Remove-Item -LiteralPath $target -Recurse -Force
  }
  Write-Host 'Versao anterior removida.'
}
if ($Remover) { Write-Host 'Fluss removido.'; exit 0 }

New-Item -ItemType Directory -Force -Path $target | Out-Null
foreach ($name in 'CSXS', 'ui', 'jsx', 'cep', 'src', 'template') {
  Copy-Item -LiteralPath (Join-Path $source $name) -Destination $target -Recurse -Force
}
Write-Host "Painel instalado em $target"

foreach ($v in 9..20) {
  $key = "HKCU:\Software\Adobe\CSXS.$v"
  New-Item -Path $key -Force | Out-Null
  Set-ItemProperty -Path $key -Name 'PlayerDebugMode' -Value '1' -Type String
}
Write-Host 'Abra o Premiere Pro e use Janela > Extensoes > Fluss. (Testado no 2026 ou mais novo; 2023 a 2025 funcionam do mesmo jeito, ainda sem testes.)'
