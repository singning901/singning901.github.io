"""Build the four browser meshes with python -B bake.py from this folder.

Uses the same Embree, NumPy and Pillow environment as models.py. Bakes two
sided vertex lighting and a top-down ground shadow in model space. The browser
changes the view matrix and train position, never the baked light direction.
"""
import gzip
from pathlib import Path
import numpy as np
import models
import model_engine as engine

SIZE = 256
OUT = Path(__file__).resolve().parents[2] / 'themes/liubai/source/img/miniatures'
F = np.float32
sun = engine.normalize(np.array([.94, -.30, 1.3], F))
east = engine.normalize(np.cross(sun, [0, 1, 0])).astype(F)
north = np.cross(sun, east)


def light(scene, points, normals, ground=False):
    # The same sample pattern on adjacent facets avoids a sparkling silhouette.
    origin = np.ascontiguousarray(points + normals * F(.0006), dtype=F)
    axis = np.where((np.abs(normals[:, 2]) > .8)[:, None], [0, 1, 0], [0, 0, 1]).astype(F)
    tangent = engine.normalize(np.cross(normals, axis))
    bitangent = np.cross(normals, tangent)
    occlusion = np.zeros(len(origin), F)
    direct = np.zeros(len(origin), F)
    samples = 24
    for i in range(samples):
        radius = F(np.sqrt((i + .5) / samples))
        u = F(np.cos(2.399963 * i) * radius)
        v = F(np.sin(2.399963 * i) * radius)
        d = tangent*u + bitangent*v + normals*F(np.sqrt(1 - radius*radius))
        distance = scene.run(origin, d, query='DISTANCE')
        occlusion += 1 / (1 + 1.7 * distance)
        if i % 2 == 0:
            ray = sun + (u * east + v * north) * F(.13)
            direct += scene.run(origin, np.full_like(origin, ray), query='DISTANCE') > 100
    occlusion /= samples
    direct /= samples // 2
    if ground:
        return (1-direct) * .29 + occlusion * .91
    sky = (.65 + .14 * normals[:, 2]) * (1 - .90 * occlusion)
    return sky + .31 * np.maximum(0, normals @ sun) * direct


def mesh():
    tris = np.ascontiguousarray(np.vstack(engine.TRIS), dtype=F)
    albedo = np.array(engine.ALBEDO, F)
    scene = engine.EmbreeScene()
    geometry = engine.TriangleMesh(scene, tris)
    # int16 xyz at 1/2048 unit precision, then a pair of UNORM8 colors.
    packed = np.zeros((len(tris), 3, 8), np.uint8)
    packed[:, :, :6] = np.rint(tris*2048).astype('<i2').view(np.uint8)
    for start in range(0, len(tris), 18000):
        group = slice(start, start+18000)
        t = tris[group]
        n = engine.normalize(np.cross(t[:, 1]-t[:, 0], t[:, 2]-t[:, 0])).repeat(3, axis=0)
        # Move each probe slightly inward from edges to avoid sampling the
        # wrong side of a bevel or a thin window frame.
        probes = (t*.91 + t.mean(axis=1, keepdims=True)*.09).reshape(-1, 3)
        for i, normal in enumerate([n, -n]):
            value = light(scene, probes, normal) * albedo[group].repeat(3)
            packed[group, :, 6+i] = np.clip(value**.65 * 249, 0, 255).reshape(-1, 3)
    engine.TRIS.clear()
    engine.ALBEDO.clear()
    return packed.tobytes(), scene, geometry


def build(name, view):
    engine.MARKS.clear()
    func, azimuth, elevation, span, _, _, x, y = view
    func()
    body, scene, geometry = mesh()
    coord = ((np.arange(SIZE, dtype=F) + .5) / SIZE - .5) * span
    grid = np.stack(np.meshgrid(coord, coord), axis=2).reshape(-1, 2)
    points = np.column_stack((grid, np.zeros(len(grid), F)))
    shadow = light(scene, points, np.full_like(points, [0, 0, 1]), ground=True)
    shadow *= np.clip((.5 - np.abs(grid).max(axis=1)/span)*20, 0, 1)
    train = b''
    if name == 'city':
        models.train()
        train = mesh()[0]
    header = np.array([azimuth, elevation, span, x, y, *engine.MARKS[0], len(body)//8], '<f4')
    raw = header.tobytes() + np.clip(shadow*255, 0, 255).astype('u1').tobytes() + body + train
    result = gzip.compress(raw, compresslevel=8, mtime=0)
    print(name, len(body)//24, 'faces', len(result), 'bytes', flush=True)
    (OUT / (name + '.bin')).write_bytes(result)


if __name__ == '__main__':
    for key, view in models.views().items():
        if key != 'train':
            build(key, view)
