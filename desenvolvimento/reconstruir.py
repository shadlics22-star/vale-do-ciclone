from pathlib import Path
import gzip, base64
p = Path(__file__).parent
(p / "index.html").write_bytes(gzip.decompress(base64.b64decode((p / "index.html.gz.b64").read_text())))
