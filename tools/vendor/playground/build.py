"""Build walking scenes from local checkouts of MuJoCo Playground and Menagerie."""
import argparse
import base64
import gzip
import hashlib
import json
from pathlib import Path
import xml.etree.ElementTree as ET

import numpy as np
import onnx
import onnxruntime as rt
import trimesh

vendor = Path(__file__).resolve().parent
public = vendor.parents[2] / 'public'
out = public / 'walk'
parser = argparse.ArgumentParser()
parser.add_argument('playground', type=Path, help='rss2025/mujoco_playground directory')
parser.add_argument('menagerie', type=Path)
args = parser.parse_args()
checksums = {}
def source(path):
    raw = path.read_bytes()
    rel = path.relative_to(args.playground if path.is_relative_to(args.playground) else args.menagerie)
    checksums[str(rel)] = hashlib.sha256(raw).hexdigest()
    return raw

def network(robot):
    # Discard only the unused stochastic head. Test the exported deterministic
    # action against ONNX Runtime before writing the packed float32 matrices.
    raw = source(args.playground / 'experimental/sim2sim/onnx' / f'{robot}_policy.onnx')
    g = onnx.load_from_string(raw).graph
    tensors = {t.name: onnx.numpy_helper.to_array(t) for t in g.initializer}
    mean, scale = [tensors[node.input[1]] for node in g.node[:2]]
    layers = []
    x = np.random.default_rng(142).normal(0, .5, (3, len(mean))).astype('f')
    x[0] = mean
    session = rt.InferenceSession(raw, providers=['CPUExecutionProvider'])
    expected = np.vstack([session.run(None, {'obs': row[None]})[0] for row in x])
    y = (x - mean) * scale
    for i, node in enumerate(n for n in g.node if n.op_type == 'Gemm'):
        w, b = (tensors[key] for key in node.input[1:])
        if i == 3:
            w, b = w[:, :len(b)//2], b[:len(b)//2]
        y = y @ w + b
        y = np.tanh(y) if i == 3 else y / (1 + np.exp(np.clip(-y, -85, 85)))
        layers.append(dict(rows=len(b), cols=len(w), bias=b.tolist(),
                           packed=base64.b64encode(w.T.astype('<f4').tobytes()).decode(),
                           activation='tanh' if i == 3 else 'silu'))
    np.testing.assert_allclose(expected, y, atol=2e-5)
    (vendor / f'{robot}.test.json').write_text(json.dumps(dict(x=x.tolist(), y=expected.tolist())))
    spec = dict(mean=mean.tolist(), std=(1/scale.astype(float)).tolist(), layers=layers)
    (out / f'{robot}.json').write_text(json.dumps(spec, separators=(',', ':')))

def geom(w, name, pos, size, kind='box', **attrs):
    return ET.SubElement(w, 'geom', name=name, type=kind, pos=' '.join(map(str,pos)),
                         size=' '.join(map(str,size)), **dict({'contype':'0','conaffinity':'0'}, **attrs))

def pack(robot):
    folder = out / robot
    folder.mkdir(parents=True, exist_ok=True)
    raw = args.menagerie / ('unitree_' + robot)
    (public / f'licenses/{robot}.txt').write_bytes(source(raw / 'LICENSE'))
    xmls = args.playground / '_src/locomotion' / robot / 'xmls'
    base = ET.fromstring(source(xmls / f'{robot}_mjx_feetonly.xml'))
    base.insert(0, ET.Comment(' Adapted from MuJoCo Playground. See licenses/playground.txt and licenses/'+robot+'.txt. '))
    scene = ET.fromstring(source(xmls / 'scene_mjx_feetonly_flat_terrain.xml'))
    base.find('compiler').attrib.pop('meshdir',None)
    files=[]
    for mesh in base.findall('asset/mesh'):
        file = Path(mesh.get('file')).name
        path = raw / 'assets' / file
        source(path)
        shape = trimesh.load_mesh(path)
        # Simplify visual meshes only. All bodies have explicit inertias.
        limit = 12500 if file.startswith(('trunk','torso','head')) else 3200
        if len(shape.faces)>limit:
            shape = shape.simplify_quadric_decimation(face_count=limit)
        file = file.lower()
        mesh.set('file', robot+'/'+file)
        (folder / (file+'.gz')).write_bytes(gzip.compress(shape.export(file_type='stl'),mtime=0))
        files.append(robot+'/'+file+'.gz')
    for body in base.iter('body'):
        seen=set()
        for g in body.findall('geom'):
            if g.get('class')!='visual':continue
            mesh=g.get('mesh')
            key=(mesh,g.get('pos'))
            if mesh and key in seen:
                body.remove(g)
                continue
            seen.add(key)
            if mesh in ['head_link','logo_link','trunk','left_rubber_hand','right_rubber_hand']:
                g.set('name',mesh+'_visual')
    key = scene.find(".//key[@name='%s']" % ('knees_bent' if robot=='g1' else 'home'))
    root = base.find('worldbody')
    home = np.fromstring(key.get('qpos'),sep=' ')
    manifest[robot]=dict(assets=files,home=home.tolist())
    floor = scene.find('worldbody/geom')
    floor.attrib.pop('material')
    floor.set('size','2.25 1.15 .01')
    root.append(floor)
    if robot=='g1':
        # Lane markings are visual. The robot walks on the MuJoCo floor.
        for side in [-1,1]:
            for j in range(12):
                geom(root,f'lane{side}_{j}',(-1.925+.35*j,side*.65,.002),(.095,.009,.001))
        for x in [-1.55,1.55]:
            geom(root,f'gate{x}',(x,0,.002),(.012,.64,.001))
        save(base,'stride')
    else:
        # A low, stepped path with the same foot contacts as the floor.
        for j,h in enumerate([.035,.07,.105,.07,.035]):
            x=(j-2)*.36
            geom(root,'step'+str(j),(x,0,h/2),(.18,.67,h/2),contype='1',priority='1',friction='0.6',condim='3')
            for s in [-1,1]:
                geom(root,f'edge{j}_{s}',(x,s*.6,h+.002),(.088,.016,.001))
        save(base,'ridge')
        for g in list(root.findall('geom')):
            if g.get('name')!='floor':root.remove(g)
        # Only the ball can contact these existing collision geoms.
        for g in base.findall('.//body/geom'):
            if g.get('class')!='visual':g.set('contype','2')
        ball=ET.SubElement(root,'body',name='ball',pos='-.75 0 .126')
        ET.SubElement(ball,'freejoint')
        geom(ball,'football',(0,0,0),(.124,),'sphere',mass='.245',friction='.74 .01 .004',
             contype='0',conaffinity='3',condim='6',priority='2',solref='.008 .75')
        for s in [-1,1]:
            geom(root,f'post{s}',(1.51,s*.54,.23),(.023,.23),'cylinder',contype='1')
            geom(root,f'side{s}',(0,s*.93,.001),(1.87,.008,.001))
        geom(root,'bar',(1.51,0,.46),(.022,.56,.021),contype='1')
        geom(root,'halfway',(0,0,.001),(.009,.93,.001))
        geom(root,'line',(1.51,0,.001),(.012,.54,.001))
        save(base,'strike')
    network(robot)

def save(root,name):
    ET.indent(root)
    (out / (name+'.xml')).write_text(ET.tostring(root,encoding='unicode')+'\n')

manifest={}
out.mkdir(exist_ok=True)
for robot in ['go1','g1']:
    pack(robot)
(public / 'licenses/playground.txt').write_bytes((args.playground.parent.parent / 'LICENSE').read_bytes())
(vendor / 'SHA256SUMS').write_text(''.join(f'{h}  {p}\n' for p,h in sorted(checksums.items())))
(public.parent / 'src/walk_assets.js').write_text('// Generated by tools/vendor/playground/build.py\nexport const robots = '+json.dumps(manifest,indent=2)+'\n')
