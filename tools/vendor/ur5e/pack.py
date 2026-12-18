"""Repack a pinned Menagerie universal_robots_ur5e/ checkout for the web."""
import gzip
import hashlib
from pathlib import Path
from struct import pack, unpack_from, iter_unpack
import sys
from xml.etree import ElementTree as ET

here = Path(__file__).resolve().parent
out = here.parents[2]/'public/cells/ur5e/assets'
source = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)
assert (source/'ur5e.xml').read_bytes() == (here/'ur5e.xml').read_bytes()
assert (source/'LICENSE').read_bytes() == (out.parents[2]/'licenses/ur5e.txt').read_bytes()
checksums = {line.split()[1]:line.split()[0] for line in (here/'SHA256SUMS').read_text().splitlines()}

def convert(raw):
    # MuJoCo mesh vertices are float32. Re-index coincident positions only.
    # Keep all ordered triangles. The renderer computes shading normals.
    coords, triangles, lookup = [], [], {}
    for line in raw.splitlines():
        if line.startswith(b'v '):
            key = pack('<3f', *map(float, line.split()[1:]))
            coords.append(key)
            lookup.setdefault(key, len(lookup))
        elif line.startswith(b'f '):
            corners = [coords[int(w.split(b'/')[0])-1] for w in line.split()[1:]]
            assert len(corners)==3
            triangles.append(corners)
    header = pack('<4i', len(lookup), 0, 0, len(triangles))
    faces = b''.join(pack('<3i', *(lookup[c] for c in tri)) for tri in triangles)
    return header + b''.join(lookup) + faces, triangles

def verify(decoded, triangles):
    count, normals, uv, faces = unpack_from('<4i', decoded)
    assert normals==uv==0 and faces==len(triangles)
    end = 16+count*12
    coords = [decoded[i:i+12] for i in range(16,end,12)]
    assert len(decoded)==end+12*faces
    for tri,indices in zip(triangles,iter_unpack('<3i', decoded[end:])):
        assert [coords[i] for i in indices] == tri

total=0
for mesh in ET.parse(here/'ur5e.xml').findall('asset/mesh'):
    name = mesh.get('file')
    raw = (source/'assets'/name).read_bytes()
    assert hashlib.sha256(raw).hexdigest()==checksums[name],name
    data, triangles = convert(raw)
    path = out/(Path(name).stem+'.msh.gz')
    if '--verify' not in sys.argv:
        with path.open('wb') as f, gzip.GzipFile(fileobj=f,mode='wb',mtime=0,filename='') as gz:
            gz.write(data)
    verify(gzip.decompress(path.read_bytes()), triangles)
    total+=len(triangles)
print('Verified',len(checksums),'meshes,',total,'ordered triangles per UR5e')
