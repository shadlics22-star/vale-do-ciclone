from pathlib import Path
import base64, hashlib, io, zipfile
root=Path(__file__).resolve().parent
parts=[root/'snapshot-20261225'/('%02d.txt'%i) for i in range(14)]
archive=base64.b64decode(''.join(p.read_text() for p in parts),validate=True)
if hashlib.sha256(archive).hexdigest()!='aac4cd38bafb338554e1dcdd6e1d0e960005af0151870ccaf68d395513da09ab': raise SystemExit('Snapshot corrompido: nada foi extraido')
with zipfile.ZipFile(io.BytesIO(archive)) as z:
 for member in z.infolist():
  if not (root/member.filename).resolve().is_relative_to(root): raise SystemExit('Caminho invalido')
 z.extractall(root)
print('Projeto reconstruido. Execute node --test tests/*.test.js')
