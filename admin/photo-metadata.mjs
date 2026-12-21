import exifr from 'exifr';
import { spawnSync } from 'node:child_process';

// A narrow allowlist: never return serial numbers, owner names, maker notes or raw EXIF.
const TAGS = ['Make', 'Model', 'LensModel', 'DateTimeOriginal', 'CreateDate', 'FocalLength', 'FNumber', 'ExposureTime', 'ISO', 'ISOSpeedRatings', 'ExifImageWidth', 'ExifImageHeight', 'ImageWidth', 'ImageHeight', 'Orientation', 'GPSLatitude', 'GPSLongitude', 'GPSLatitudeRef', 'GPSLongitudeRef', 'GPSAltitude', 'GPSAltitudeRef'];
const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const short = (value) => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 200) : '';
export function normalizeMetadata(raw = {}) {
  const exif = {};
  for (const [key, tag] of [['make', 'Make'], ['model', 'Model'], ['lens', 'LensModel']]) {
    const value = short(raw[tag]); if (value) exif[key] = value;
  }
  const captured = raw.DateTimeOriginal || raw.CreateDate;
  if (typeof captured === 'string') {
    const match = /^(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(captured);
    if (match) {
      const [, y, m, d, h, min, s] = match;
      const date = new Date(Date.UTC(+y, +m - 1, +d, +h, +min, +s));
      if (date.getUTCFullYear() === +y && date.getUTCMonth() === +m - 1 && date.getUTCDate() === +d && +h < 24 && +min < 60 && +s < 60) exif.captured = `${y}-${m}-${d} ${h}:${min}:${s}`;
    }
  }
  for (const [key, value] of [['focalLength', raw.FocalLength], ['aperture', raw.FNumber], ['exposureTime', raw.ExposureTime], ['iso', raw.ISO ?? raw.ISOSpeedRatings], ['width', raw.ExifImageWidth ?? raw.ImageWidth], ['height', raw.ExifImageHeight ?? raw.ImageHeight], ['orientation', raw.Orientation]]) {
    if (finite(value) && value > 0) exif[key] = value;
  }
  const coordinate = (value, ref) => {
    const number = finite(value) ? value : Array.isArray(value) && value.length === 3 && value.every(finite) ? value[0] + value[1] / 60 + value[2] / 3600 : NaN;
    return ['S', 'W'].includes(ref) ? -Math.abs(number) : number;
  };
  const latitude = coordinate(raw.GPSLatitude, raw.GPSLatitudeRef);
  const longitude = coordinate(raw.GPSLongitude, raw.GPSLongitudeRef);
  if (finite(latitude) && finite(longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180) {
    exif.gps = { latitude: Number(latitude.toFixed(8)), longitude: Number(longitude.toFixed(8)) };
    if (finite(raw.GPSAltitude)) exif.gps.altitude = raw.GPSAltitudeRef === 1 ? -Math.abs(raw.GPSAltitude) : raw.GPSAltitude;
  }
  return exif;
}
export async function readPhotoMetadata(bytes) {
  try {
    const raw = await exifr.parse(bytes, { pick: TAGS, reviveValues: false, translateValues: false, mergeOutput: true, gps: true, makerNote: false, userComment: false });
    const exif = normalizeMetadata(raw || {});
    return { exif, metadataStatus: Object.keys(exif).length ? 'read' : 'none' };
  } catch {
    // Malformed/unsupported metadata must not masquerade as successful extraction.
    return { exif: {}, metadataStatus: 'unreadable' };
  }
}

// Yearbook uploads publish only a re-encoded image. The original bytes, including
// hidden GPS/serial metadata, are never written under source/ or public/.
const SANITIZE = `
import sys, io, warnings
from PIL import Image, ImageOps
warnings.simplefilter('error', Image.DecompressionBombWarning)
Image.MAX_IMAGE_PIXELS = 80000000
im = Image.open(io.BytesIO(sys.stdin.buffer.read()))
if getattr(im, 'is_animated', False):
    raise ValueError('年鉴暂不接受动画图，请上传静态照片')
w, h = im.size
im = ImageOps.exif_transpose(im)
im.thumbnail((2560, 2560), Image.Resampling.LANCZOS)
if im.mode not in ('RGB', 'RGBA'):
    im = im.convert('RGBA' if 'transparency' in im.info else 'RGB')
im.info.clear()
im.save(sys.argv[1], 'WEBP', quality=88, method=6, exif=b'', xmp=b'')
print('%d %d %d %d' % (w, h, im.width, im.height))
`;
export function writeSanitizedPhoto(bytes, destination, python) {
  const result = spawnSync(python, ['-c', SANITIZE, destination], { input: bytes, timeout: 180000, maxBuffer: 2 * 1024 * 1024, windowsHide: true });
  if (result.error || result.status !== 0) throw new Error('照片无法安全转换：请上传有效的 JPG、PNG、WebP、AVIF 或 TIFF 静态照片。' + (result.error?.code === 'ETIMEDOUT' ? ' 处理超时。' : ''));
  const dimensions = result.stdout.toString().trim().split(/\s+/).map(Number);
  return { originalWidth: dimensions[0], originalHeight: dimensions[1], width: dimensions[2], height: dimensions[3] };
}
