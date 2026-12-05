#!/bin/bash
# Instalador do Fluss para Mac (vai na raiz do pacote como Instalar-Mac.command). Feito a partir do instalador
# enviado por um usuario de Mac da comunidade (veja NOTICE).
# - Copia o painel para ~/Library/Application Support/Adobe/CEP/extensions/com.felix.fluss
# - Liga o PlayerDebugMode do CEP (o painel nao e assinado), nas versoes 9 a 20
# Feche o Premiere antes. Para remover: Remover-Mac.command (ou este arquivo com --remover)
set -e
SOURCE="$(cd "$(dirname "$0")" && pwd)"
EXT="$HOME/Library/Application Support/Adobe/CEP/extensions"
TARGET="$EXT/com.felix.fluss"

if pgrep -f "Adobe Premiere Pro[^/]*\.app/Contents/MacOS" >/dev/null 2>&1; then
  echo "Feche o Premiere antes de instalar ou remover o Fluss."
  exit 1
fi

# Versao antiga, com o nome Frey Curves: sai para o painel nao aparecer duas vezes.
OLD="$EXT/com.felix.freycurves"
if [ -L "$OLD" ]; then rm "$OLD"; echo "Frey Curves (versao antiga) removido."
elif [ -f "$OLD/CSXS/manifest.xml" ] && grep -q 'ExtensionBundleId="com.felix.freycurves"' "$OLD/CSXS/manifest.xml"; then
  rm -rf "$OLD"; echo "Frey Curves (versao antiga) removido."
fi

if [ -L "$TARGET" ]; then
  rm "$TARGET"  # atalho da versao de desenvolvimento: sai so o atalho
  echo "Versao anterior removida."
elif [ -e "$TARGET" ]; then
  if ! grep -q 'ExtensionBundleId="com.felix.fluss"' "$TARGET/CSXS/manifest.xml" 2>/dev/null; then
    echo "A pasta $TARGET nao parece ser do Fluss. Nada foi mudado."
    exit 1
  fi
  rm -rf "$TARGET"
  echo "Versao anterior removida."
fi
if [ "$1" = "--remover" ]; then echo "Fluss removido."; exit 0; fi

mkdir -p "$TARGET"
for name in CSXS ui jsx cep src template; do cp -R "$SOURCE/$name" "$TARGET/"; done
xattr -dr com.apple.quarantine "$TARGET" 2>/dev/null || true
echo "Painel instalado em $TARGET"

for v in $(seq 9 20); do defaults write "com.adobe.CSXS.$v" PlayerDebugMode 1; done

echo ""
echo "Abra o Premiere Pro e use Janela > Extensoes > Fluss."
echo "No primeiro Aplicar, o macOS pede permissao de Acessibilidade para o Premiere:"
echo "Ajustes do Sistema > Privacidade e Seguranca > Acessibilidade > ligue o Adobe Premiere Pro e reabra o Premiere."
