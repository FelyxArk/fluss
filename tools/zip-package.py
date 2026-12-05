# Grava dist\Fluss-<versao>.zip a partir de dist\Fluss (tools\package.ps1 chama). Barras normais nos caminhos e os
# .command do Mac com permissao de execucao (0755), para abrirem com dois cliques depois de extrair no Finder.
# Uso: python tools/zip-package.py <pasta dist> <arquivo zip>
import os, sys, zipfile

dist, out = sys.argv[1], sys.argv[2]
stage = os.path.join(dist, 'Fluss')
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
    for folder, dirs, files in os.walk(stage):
        dirs.sort()
        for name in sorted(files):
            full = os.path.join(folder, name)
            arc = os.path.relpath(full, dist).replace(os.sep, '/')
            info = zipfile.ZipInfo.from_file(full, arc)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.create_system = 3  # Unix: o Mac le as permissoes
            info.external_attr = ((0o100755 if name.endswith('.command') else 0o100644) << 16)
            with open(full, 'rb') as f:
                z.writestr(info, f.read())
