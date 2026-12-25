from pathlib import Path
import gzip, base64
p = Path(__file__).parent
parts = sorted((p / "packed").glob("game.*.b64"))
if len(parts) != 4: raise SystemExit("Blocos ausentes")
(p / "index.html").write_bytes(gzip.decompress(base64.b64decode("".join(x.read_text() for x in parts))))
