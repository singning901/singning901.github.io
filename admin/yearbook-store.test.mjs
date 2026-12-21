import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createYearbookStore, parseYearbook } from './yearbook-store.mjs';

const temporary = await fsp.mkdtemp(path.join(os.tmpdir(), 'liubai-yearbook-test-'));
const root = path.join(temporary, 'yearbook');
await fsp.mkdir(path.join(root, 'assets', 'js'), { recursive: true });
await fsp.mkdir(path.join(root, 'assets', 'css'), { recursive: true });
const dataPath = path.join(root, 'assets', 'js', 'yearbook-data.js');
const indexPath = path.join(root, 'index.html');
const initial = {
  meta: { cn: 'Sample', en: 'Sample', year: 2026, subtitle: 'Field notes', futureMeta: { edition: 3 }, cover: { src: 'assets/photos/cover.webp', thumb: 'assets/photos/cover-thumb.webp', extra: { lens: 'unknown' } } },
  chapters: [{ id: 'sample', date: '01.04', title: 'First', kicker: 'Region', story: ['A paragraph'], futureChapter: true, photos: [
    { id: 'p1', title: 'One', src: '/img/one.webp', alt: 'Alt', note: 'Note', futurePhoto: { camera: 'Film' } },
    { id: 'p2', title: 'Two', src: 'assets/photos/two.jpg', futurePhoto: 'preserve too' },
  ] }],
  futureTop: ['preserve'],
};
await fsp.writeFile(dataPath, `window.YEARBOOK = ${JSON.stringify(initial, null, 2)};\n`);
await fsp.writeFile(indexPath, '<html><script src="assets/js/yearbook-data.js?v=12345678"></script></html>');
const store = createYearbookStore(root);
const before = await store.read();
assert.deepEqual(before.data, initial);
const edited = structuredClone(before.data);
edited.meta.cn = 'Changed';
edited.meta.cover = { ...edited.meta.cover, thumb: '/img/thumb.webp' };
const [saved, stale] = await Promise.allSettled([store.save(edited, before.revision), store.save(initial, before.revision)]);
assert.equal(saved.status, 'fulfilled');
assert.equal(stale.status, 'rejected');
assert.equal(stale.reason.status, 409);
const current = await store.read();
assert.equal(current.data.meta.futureMeta.edition, 3);
assert.equal(current.data.meta.cover.extra.lens, 'unknown');
assert.equal(current.data.chapters[0].futureChapter, true);
assert.deepEqual(current.data.chapters[0].photos[0].futurePhoto, { camera: 'Film' });
assert.equal((await fsp.readFile(indexPath, 'utf8')).match(/yearbook-data\.js\?v=[\da-f]{8}/)?.[0], `yearbook-data.js?v=${(await import('node:crypto')).createHash('md5').update(await fsp.readFile(dataPath)).digest('hex').slice(0, 8)}`);
assert.throws(() => parseYearbook(`window.YEARBOOK = {"meta":{"year":2026,"cn":"x"},"chapters":[]}; globalThis.compromised=true;`), /window\.YEARBOOK/);
assert.throws(() => parseYearbook('window.YEARBOOK = { meta: {}, chapters: [] };'), /不是有效 JSON/);
await assert.rejects(store.save({ ...edited, chapters: [{ ...edited.chapters[0], date: '02.30' }] }, current.revision), /MM\.DD/);
await assert.rejects(store.save({ ...edited, chapters: [{ ...edited.chapters[0], photos: [{ ...edited.chapters[0].photos[0], src: 'https://example.com/photo.jpg' }] }] }, current.revision), /assets\/photos/);
await assert.rejects(store.save({ ...edited, meta: { ...edited.meta, prologue: '不是段落列表' } }, current.revision), /卷首.*段落列表/);
await assert.rejects(store.save({ ...edited, meta: { ...edited.meta, colophon: [1] } }, current.revision), /关于.*段落列表/);
const privateGps = structuredClone(current.data);
privateGps.chapters[0].photos[0].exif = { model: 'Camera', exposureTime: 0.004, captured: '2026-12-21 09:32:10', gps: { latitude: 0, longitude: 0, altitude: 0 }, futureCalibration: 'preserved' };
privateGps.chapters[0].photos[0].publishGps = false;
privateGps.meta.cover.exif = { gps: { latitude: 31.23, longitude: 121.47 } };
const privateSaved = await store.save(privateGps, current.revision);
assert.equal(privateSaved.data.chapters[0].photos[0].exif.gps, undefined);
assert.equal(privateSaved.data.meta.cover.exif.gps, undefined);
assert.equal((await store.read()).data.chapters[0].photos[0].exif.gps, undefined);
assert.equal(privateSaved.data.chapters[0].photos[0].exif.futureCalibration, 'preserved');
const publicGps = structuredClone(privateGps);
publicGps.chapters[0].photos[0].publishGps = true;
const publicSaved = await store.save(publicGps, privateSaved.revision);
assert.deepEqual(publicSaved.data.chapters[0].photos[0].exif.gps, { latitude: 0, longitude: 0, altitude: 0 });
assert.deepEqual((await store.read()).data.chapters[0].photos[0].exif.gps, { latitude: 0, longitude: 0, altitude: 0 });
await assert.rejects(store.save({ ...publicGps, chapters: [{ ...publicGps.chapters[0], photos: [{ ...publicGps.chapters[0].photos[0], exif: { gps: { latitude: 91, longitude: 0 } } }] }] }, publicSaved.revision), /GPS/);
await assert.rejects(store.save({ ...publicGps, chapters: [{ ...publicGps.chapters[0], photos: [{ ...publicGps.chapters[0].photos[0], exif: { iso: -1 }, publishGps: false }] }] }, publicSaved.revision), /正数/);
await assert.rejects(store.save({ ...publicGps, chapters: [{ ...publicGps.chapters[0], photos: [{ ...publicGps.chapters[0].photos[0], exif: { captured: '2026-99-99 99:99:99' }, publishGps: false }] }] }, publicSaved.revision), /拍摄时间无效/);
await assert.rejects(store.save({ ...publicGps, chapters: [{ ...publicGps.chapters[0], photos: [{ ...publicGps.chapters[0].photos[0], exif: {}, publishGps: true }] }] }, publicSaved.revision), /GPS/);
console.log('Yearbook store passed: strict parser, unknown-field preservation, conflict/cache stamp, date/path/EXIF validation, GPS default removal including cover and explicit 0/0/0 opt-in');
await fsp.rm(temporary, { recursive: true, force: true });
