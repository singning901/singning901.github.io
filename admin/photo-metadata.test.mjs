import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { normalizeMetadata, readPhotoMetadata, writeSanitizedPhoto } from './photo-metadata.mjs';
const python = process.env.DSH_PYTHON || path.join(process.env.USERPROFILE, '.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/python/python.exe');

test('allowlist, exact wall-clock timestamp, rational exposure and signed GPS', () => {
  const exif = normalizeMetadata({ Make: 'SONY', Model: 'ILCE-7M4', LensModel: 'FE 35mm F1.4 GM', DateTimeOriginal: '2026:12:21 09:32:10', FocalLength: 35, FNumber: 1.4, ExposureTime: 1 / 250, ISO: 200, ExifImageWidth: 6000, ExifImageHeight: 4000, Orientation: 6, GPSLatitude: [31, 13, 48], GPSLatitudeRef: 'N', GPSLongitude: [121, 28, 12], GPSLongitudeRef: 'E', GPSAltitude: 12.5, BodySerialNumber: 'SECRET', OwnerName: 'PRIVATE' });
  assert.equal(exif.captured, '2026-12-21 09:32:10');
  assert.equal(exif.exposureTime, 0.004);
  assert.ok(Math.abs(exif.gps.latitude - 31.23) < 1e-9);
  assert.ok(Math.abs(exif.gps.longitude - 121.47) < 1e-9);
  assert.equal(exif.gps.altitude, 12.5);
  assert.equal(exif.BodySerialNumber, undefined); assert.equal(exif.OwnerName, undefined);
  assert.equal(normalizeMetadata({ DateTimeOriginal: '2026:02:30 12:00:00' }).captured, undefined);
  assert.equal(normalizeMetadata({ GPSLatitude: [33, 30, 0], GPSLatitudeRef: 'S', GPSLongitude: [70, 15, 0], GPSLongitudeRef: 'W' }).gps.latitude, -33.5);
});

test('reads real JPEG EXIF before sanitized WebP strips private metadata and rotates pixels', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'liubai-exif-'));
  try {
    const original = path.join(folder, 'fixture.jpg'), clean = path.join(folder, 'clean.webp');
    const create = spawnSync(python, ['-c', `from PIL import Image\nimport sys\nim=Image.new('RGB',(80,40),(20,100,70))\ne=Image.Exif()\ne[271]='SONY'\ne[272]='ILCE-7M4'\ne[274]=6\ne[34665]={36867:'2026:12:21 09:32:10',42036:'FE 35mm F1.4 GM',33434:0.004,33437:1.4,37386:35.0,34855:200,40962:80,40963:40,42033:'PRIVATE-SERIAL'}\ne[34853]={1:'N',2:(31.0,13.0,48.0),3:'E',4:(121.0,28.0,12.0),5:0,6:12.5}\nim.save(sys.argv[1],exif=e)`, original], { encoding: 'utf8' });
    assert.equal(create.status, 0, create.stderr);
    const bytes = await readFile(original);
    const result = await readPhotoMetadata(bytes);
    assert.equal(result.metadataStatus, 'read');
    assert.equal(result.exif.make, 'SONY');
    assert.equal(result.exif.captured, '2026-12-21 09:32:10');
    assert.equal(result.exif.orientation, 6);
    assert.ok(Math.abs(result.exif.gps.latitude - 31.23) < 1e-9);
    assert.equal(result.exif.iso, 200);
    assert.equal(result.exif.BodySerialNumber, undefined);
    const dimensions = writeSanitizedPhoto(bytes, clean, python);
    assert.equal(dimensions.width, 40); assert.equal(dimensions.height, 80);
    const sanitized = await readPhotoMetadata(await readFile(clean));
    assert.equal(sanitized.exif.gps, undefined);
    assert.equal(sanitized.exif.make, undefined);
    const check = spawnSync(python, ['-c', `from PIL import Image\nimport sys\nim=Image.open(sys.argv[1]);assert im.size==(40,80);assert not im.getexif();assert 'xmp' not in im.info;print('clean')`, clean], { encoding: 'utf8' });
    assert.equal(check.status, 0, check.stderr);
    assert.equal((await readPhotoMetadata(Buffer.from('not an image'))).metadataStatus, 'unreadable');
  } finally { await rm(folder, { recursive: true, force: true }); }
});
