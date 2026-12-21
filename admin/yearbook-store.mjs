import fsp from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

const stamp = (contents) => createHash('md5').update(contents).digest('hex').slice(0, 8);
const revisionOf = (contents) => createHash('sha256').update(contents).digest('hex');
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const dataLink = /(\b(?:\.\/)?assets\/js\/yearbook-data\.js\?v=)[\da-f]{8}(?=["'])/gi;

function string(value, label, required = false) {
  if (value == null && !required) return;
  if (typeof value !== 'string' || (required && !value.trim())) fail(`${label}必须填写文字。`);
}

function imagePath(value, label) {
  string(value, label);
  if (value == null || !value.trim()) return;
  let decoded;
  try { decoded = decodeURIComponent(value.trim()); } catch { fail(`${label}含有无效的路径编码。`); }
  const match = /^(?:\.\/)?(?:asset[s]\/photos\/|\/yearbook\/assets\/photos\/|\/img\/)(.+)$/i.exec(decoded);
  if (!match || /[\u0000-\u001f\u007f%\\?#:<>"|*]/u.test(match[1]) || !/\.(?:avif|gif|jpe?g|png|webp)$/i.test(match[1]) ||
      match[1].split('/').some((part) => !part || part === '.' || part === '..' || part !== part.trim())) {
    fail(`${label}请使用 assets/photos/ 或 /img/ 下的 JPG、PNG、WebP、AVIF、GIF 图片路径。`);
  }
}

function date(value, year, label) {
  string(value, label);
  if (value == null || !value.trim()) return;
  const parts = /^(?:(\d{4})[-.])?(\d{1,2})[.-](\d{1,2})$/.exec(value.trim());
  if (parts) {
    const y = Number(parts[1] || year), m = Number(parts[2]), d = Number(parts[3]);
    const parsed = new Date(Date.UTC(y, m - 1, d));
    if (parsed.getUTCFullYear() === y && parsed.getUTCMonth() === m - 1 && parsed.getUTCDate() === d) return;
  }
  fail(`${label}无效，请填写 MM.DD 或 YYYY-MM-DD。`);
}

function validateExif(photo, label) {
  if (photo.publishGps != null && typeof photo.publishGps !== 'boolean') fail(`${label}的公开 GPS 选项必须为布尔值。`);
  if (photo.publishGps === true && !photo.exif?.gps) fail(`${label}请先填写完整 GPS 坐标，或取消公开选项。`);
  if (photo.exif == null) return;
  if (!object(photo.exif)) fail(`${label}的 EXIF 必须是对象。`);
  const exif = photo.exif;
  for (const key of ['make', 'model', 'lens', 'captured']) string(exif[key], `${label}的 EXIF ${key}`);
  if (exif.captured) {
    const parts = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(exif.captured);
    const values = parts?.slice(1).map(Number);
    const parsed = values && new Date(Date.UTC(values[0], values[1] - 1, values[2], values[3], values[4], values[5]));
    if (!values || values[0] < 1000 || parsed.getUTCFullYear() !== values[0] || parsed.getUTCMonth() !== values[1] - 1 || parsed.getUTCDate() !== values[2] || values[3] > 23 || values[4] > 59 || values[5] > 59) fail(`${label}的拍摄时间无效，请填写真实的 YYYY-MM-DD HH:mm:ss，不附加推测的时区。`);
  }
  for (const key of ['focalLength', 'aperture', 'exposureTime', 'iso', 'width', 'height', 'orientation']) {
    if (exif[key] != null && (typeof exif[key] !== 'number' || !Number.isFinite(exif[key]) || exif[key] <= 0)) fail(`${label}的 ${key} 必须是正数。`);
  }
  if (exif.orientation != null && (!Number.isInteger(exif.orientation) || exif.orientation > 8)) fail(`${label}的方向应为 1–8。`);
  if (exif.gps != null) {
    const gps = exif.gps;
    if (!object(gps) || !Number.isFinite(gps.latitude) || Math.abs(gps.latitude) > 90 || !Number.isFinite(gps.longitude) || Math.abs(gps.longitude) > 180 || (gps.altitude != null && !Number.isFinite(gps.altitude))) fail(`${label}的 GPS 坐标无效。`);
  }
}

function publicArchive(data) {
  const clean = structuredClone(data);
  const photos = [clean.meta?.cover, ...clean.chapters.flatMap((chapter) => chapter.photos)];
  for (const photo of photos) {
    if (photo?.exif && photo.publishGps !== true) delete photo.exif.gps;
  }
  return clean;
}

export function validateYearbook(data, { writing = false } = {}) {
  if (!object(data) || !object(data.meta) || !Array.isArray(data.chapters)) fail('年鉴数据必须包含 meta 对象和 chapters 列表。');
  const { meta, chapters } = data;
  string(meta.cn, '中文标题', writing);
  string(meta.en, '英文标题');
  string(meta.subtitle, '副标题');
  for (const [key, label] of [['prologue', '卷首'], ['colophon', '关于']]) {
    if (meta[key] != null && (!Array.isArray(meta[key]) || !meta[key].every((line) => typeof line === 'string'))) {
      fail(`年鉴${label}文案需以段落列表保存。`);
    }
  }
  if (!Number.isInteger(meta.year) || meta.year < 1000 || meta.year > 9999) fail('年份必须是四位数字。');
  if (meta.cover != null) {
    if (!object(meta.cover)) fail('封面信息必须是对象。');
    for (const [key, label] of [['src', '封面图片'], ['mobileSrc', '移动端封面']]) imagePath(meta.cover[key], label);
    for (const key of ['title', 'alt', 'location', 'captured']) string(meta.cover[key], '封面文字');
    validateExif(meta.cover, '封面');
  }
  if (chapters.length > 500) fail('年鉴最多可保存 500 章。');
  const chapterIds = new Set();
  for (const [index, chapter] of chapters.entries()) {
    const label = `第 ${index + 1} 章`;
    if (!object(chapter) || !Array.isArray(chapter.photos)) fail(`${label}缺少照片列表。`);
    string(chapter.title, `${label}标题`, writing);
    string(chapter.kicker, `${label}小标题`);
    if (chapter.id != null) {
      string(chapter.id, `${label}编号`);
      if (writing && chapter.id && (!/^[a-z\d]+(?:-[a-z\d]+)*$/i.test(chapter.id) || chapterIds.has(chapter.id))) {
        fail(`${label}编号应为唯一的英文字母、数字或短横线。`);
      }
      chapterIds.add(chapter.id);
    }
    if (writing) date(chapter.date, meta.year, `${label}日期`);
    else string(chapter.date, `${label}日期`);
    if (chapter.story != null && (!Array.isArray(chapter.story) || !chapter.story.every((line) => typeof line === 'string'))) {
      fail(`${label}手记需以段落列表保存。`);
    }
    if (chapter.photos.length > 500) fail(`${label}最多可保存 500 张照片。`);
    for (const [photoIndex, photo] of chapter.photos.entries()) {
      const photoLabel = `${label}第 ${photoIndex + 1} 张照片`;
      if (!object(photo)) fail(`${photoLabel}缺少照片信息。`);
      for (const key of ['title', 'alt', 'location', 'note']) string(photo[key], `${photoLabel}的文字`);
      imagePath(photo.src, `${photoLabel}的图片`);
      imagePath(photo.thumb, `${photoLabel}的缩略图`);
      validateExif(photo, photoLabel);
    }
  }
  return data;
}

export function parseYearbook(source) {
  const wrapper = /^\s*window\.YEARBOOK\s*=\s*(\{[\s\S]*\})\s*;\s*$/u.exec(source);
  if (!wrapper) fail('年鉴文件必须使用 window.YEARBOOK = { … }; 格式。', 422);
  let parsed;
  try { parsed = JSON.parse(wrapper[1]); }
  catch { fail('年鉴文件中的内容不是有效 JSON，未执行任何脚本。', 422); }
  try { return validateYearbook(parsed); }
  catch (error) { fail(error.message, 422); }
}

export function createYearbookStore(root) {
  const dataPath = path.join(root, 'assets', 'js', 'yearbook-data.js');
  const indexPath = path.join(root, 'index.html');
  let writes = Promise.resolve();
  async function read() {
    const source = await fsp.readFile(dataPath, 'utf8');
    return { data: parseYearbook(source), revision: revisionOf(source) };
  }

  async function save(data, revision) {
    if (typeof revision !== 'string') fail('先载入年鉴，再保存。');
    const previous = await fsp.readFile(dataPath, 'utf8');
    if (revision !== revisionOf(previous)) fail('年鉴已在其他窗口或编辑器中修改。请备份当前改动，再重新载入。', 409);
    // Keep the full JSON round-trip, including fields not exposed by the form.
    validateYearbook(data, { writing: true });
    const cleaned = publicArchive(data);
    const source = `window.YEARBOOK = ${JSON.stringify(cleaned, null, 2).replace(/[\u2028\u2029]/g, (c) => c === '\u2028' ? '\\u2028' : '\\u2029')};\n`;
    const nextRevision = revisionOf(source);
    const nextStamp = stamp(source);
    const html = await fsp.readFile(indexPath, 'utf8');
    const matches = html.match(dataLink);
    if (!matches || matches.length !== 1) fail('找不到唯一的年鉴数据缓存戳，未保存。', 409);
    const nextHtml = html.replace(dataLink, (_, link) => link + nextStamp);
    if (source === previous && html === nextHtml) return { revision: nextRevision, data: cleaned };

    const token = randomUUID();
    const tempData = path.join(path.dirname(dataPath), `.yearbook-${token}.tmp`);
    const tempHtml = path.join(path.dirname(indexPath), `.yearbook-${token}.tmp`);
    try {
      await fsp.writeFile(tempData, source, { encoding: 'utf8', flag: 'wx' });
      await fsp.writeFile(tempHtml, nextHtml, { encoding: 'utf8', flag: 'wx' });
      if (await fsp.readFile(dataPath, 'utf8') !== previous || await fsp.readFile(indexPath, 'utf8') !== html) {
        fail('保存期间年鉴文件发生变化，未保存。请重新载入后重试。', 409);
      }
      await fsp.rename(tempData, dataPath);
      try { await fsp.rename(tempHtml, indexPath); }
      catch (error) {
        await fsp.writeFile(tempData, previous, { encoding: 'utf8', flag: 'wx' });
        await fsp.rename(tempData, dataPath);
        throw error;
      }
    } finally {
      await Promise.allSettled([fsp.rm(tempData, { force: true }), fsp.rm(tempHtml, { force: true })]);
    }
    return { revision: nextRevision, data: cleaned };
  }

  return {
    read,
    save(data, revision) {
      const job = writes.then(() => save(data, revision));
      writes = job.catch(() => {});
      return job;
    },
  };
}
