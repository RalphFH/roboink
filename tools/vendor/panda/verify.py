"""Verify the original Panda Hand files without network access."""
import gzip
import hashlib
from pathlib import Path

here = Path(__file__).resolve().parent
public = here.parents[2] / 'public'
sources = {'hand.xml': here / 'hand.xml', 'LICENSE': public / 'licenses/panda.txt'}
for line in (here / 'SHA256SUMS').read_text().splitlines():
    expected, name = line.split()
    if name in sources:
        data = sources[name].read_bytes()
    else:
        data = gzip.decompress((public / 'cells/panda' / (name + '.gz')).read_bytes())
    if hashlib.sha256(data).hexdigest() != expected:
        raise SystemExit('SHA-256 mismatch for ' + name)
    print('OK', name)
