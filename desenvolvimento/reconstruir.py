from pathlib import Path
import base64,hashlib,io,zipfile
root=Path(__file__).resolve().parent
parts=[root/'snapshot-passivas-20261225'/('%02d.txt'%i) for i in range(17)]
archive=base64.b64decode(''.join(p.read_text() for p in parts),validate=True)
if hashlib.sha256(archive).hexdigest()!='e3dcfc9c978382ed44003c6cde4b88ba1ac29d92a64baa7745727eb8e9c4be5b': raise SystemExit('Snapshot corrompido: nada extraido')
with zipfile.ZipFile(io.BytesIO(archive)) as z:
 for m in z.infolist():
  if not (root/m.filename).resolve().is_relative_to(root): raise SystemExit('Caminho invalido')
 z.extractall(root)
print('Projeto reconstruido. O dataset oficial nao foi redistribuido; veja data/tree-adapter.md.')
