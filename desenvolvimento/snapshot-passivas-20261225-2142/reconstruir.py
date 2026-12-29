from pathlib import Path
import base64,hashlib,io,zipfile
root=Path(__file__).resolve().parent
archive=base64.b64decode(''.join((root/('%02d.txt'%i)).read_text() for i in range(18)),validate=True)
if hashlib.sha256(archive).hexdigest()!='575e42e526c34a22508f96ebf03aee67149a32fb81dc5fae3a65a967e62ccbde': raise SystemExit('Snapshot corrompido: nada extraido')
target=root/'projeto-reconstruido';target.mkdir(exist_ok=True)
with zipfile.ZipFile(io.BytesIO(archive)) as z:
 for m in z.infolist():
  if not (target/m.filename).resolve().is_relative_to(target.resolve()): raise SystemExit('Caminho invalido')
 z.extractall(target)
print('Projeto reconstruido em projeto-reconstruido. Dataset oficial nao redistribuido.')
