/* Structured editor for the static Yearbook page. All user content is rendered with text nodes. */
(() => {
  'use strict';
  const $ = (selector, scope = document) => scope.querySelector(selector);
  const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)];
  const photoSource = new WeakMap();
  const uploadTargets = new WeakMap();
  let archive = null;
  let revision = '';
  let loading = null;
  let busy = false;
  let uploadTarget = null;
  let metadataOnly = false;
  let previewPort = 4000;

  function status(message, isError = false) {
    const el = $('#yb-message');
    el.textContent = message;
    if (isError) el.dataset.error = '';
    else delete el.dataset.error;
    $('#yb-revision').textContent = revision ? `已载入 · ${revision.slice(0, 8)}` : '未载入';
    $('#yb-revision').className = 'pill ' + (isError ? 'bad' : revision ? 'ok' : '');
  }
  function make(tag, cls, value) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (value != null) el.textContent = value;
    return el;
  }
  function field(labelText, key, value, { multiline = false, required = false, type = 'text', maxLength = 120, className = '' } = {}) {
    const wrap = make('div', `yb-field ${className}`.trim());
    const id = `yb-${key}-${crypto.randomUUID().slice(0, 8)}`;
    const label = make('label', '', labelText);
    label.htmlFor = id;
    const input = multiline ? make('textarea') : make('input');
    if (!multiline) input.type = type;
    input.id = id;
    input.setAttribute('form', 'yb-form');
    input.dataset.ybKey = key;
    input.value = value == null ? '' : String(value);
    if (required) input.required = true;
    if (maxLength) input.maxLength = maxLength;
    wrap.append(label, input);
    return wrap;
  }
  function paragraphText(value) {
    return Array.isArray(value) ? value.filter((line) => typeof line === 'string').join('\n\n') : '';
  }
  function parseParagraphs(value) {
    return value.split(/\r?\n\s*\r?\n/g).map((line) => line.trim()).filter(Boolean);
  }
  function media(item, target, isCover = false) {
    const section = make('div');
    const fields = make('div', 'yb-fields');
    fields.append(field('图片路径', 'src', item.src, { className: 'yb-full' }));
    fields.append(field('缩略图路径（可选）', 'thumb', item.thumb, { className: 'yb-full' }));
    if (isCover) fields.append(field('移动端图片路径（可选）', 'mobileSrc', item.mobileSrc, { className: 'yb-full' }));
    fields.append(field('照片标题', 'title', item.title));
    fields.append(field('拍摄地点', 'location', item.location));
    fields.append(field('替代文字', 'alt', item.alt, { className: 'yb-full' }));
    if (isCover) fields.append(field('拍摄日期', 'captured', item.captured));
    else fields.append(field('拍摄说明', 'note', item.note, { multiline: true, className: 'yb-full' }));
    const upload = make('button', 'yb-control', '上传图片');
    upload.type = 'button';
    upload.dataset.ybUpload = '';
    uploadTargets.set(upload, target);
    const actions = make('div', 'yb-actions');
    actions.append(upload);
    const extract = make('button', 'yb-control', '读取原片 EXIF');
    extract.type = 'button'; extract.dataset.ybExtract = ''; uploadTargets.set(extract, target);
    actions.append(extract);
    const help = make('p', 'hint', '上传时先读取原片 EXIF，再自动转为已移除嵌入元数据的 WebP；原片不会写入公开图片库。已有照片可选择原片仅补读 EXIF。');
    section.append(fields, actions, help, exifEditor(item));
    return section;
  }

  const exifFields = [['相机厂商', 'make'], ['相机型号', 'model'], ['镜头', 'lens'], ['拍摄时间（原始当地时间，无时区）', 'captured'], ['焦距 · mm', 'focalLength'], ['光圈 · f/', 'aperture'], ['曝光时间 · 秒（如 0.004）', 'exposureTime'], ['ISO', 'iso'], ['原片宽度 · px', 'width'], ['原片高度 · px', 'height'], ['原始方向 · 1–8', 'orientation']];
  const numericExif = new Set(['focalLength', 'aperture', 'exposureTime', 'iso', 'width', 'height', 'orientation']);
  function exifEditor(item) {
    const box = make('fieldset', 'yb-exif');
    box.append(make('legend', '', '拍摄参数 / EXIF（自动读取后可修正）'));
    const grid = make('div', 'yb-fields');
    const legacyDimensions = /^(\d+)\s*[×x]\s*(\d+)$/.exec(item.exported || '');
    const values = item.exif || { model: item.camera || '', lens: item.lens || '', captured: /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(item.captured || '') ? item.captured : '', ...(legacyDimensions ? { width: +legacyDimensions[1], height: +legacyDimensions[2] } : {}) };
    for (const [label, key] of exifFields) {
      const wrap = field(label, key, values[key], { type: numericExif.has(key) ? 'number' : 'text', maxLength: 200 });
      const input = $('input', wrap); input.dataset.ybExif = key; delete input.dataset.ybKey;
      if (numericExif.has(key)) { input.step = 'any'; input.min = '0.000000001'; }
      if (key === 'orientation') { input.min = '1'; input.max = '8'; input.step = '1'; }
      if (key === 'captured') input.placeholder = 'YYYY-MM-DD HH:mm:ss';
      grid.append(wrap);
    }
    for (const [label, key] of [['纬度 · −90 至 90', 'latitude'], ['经度 · −180 至 180', 'longitude'], ['海拔 · 米（可选）', 'altitude']]) {
      const wrap = field(label, key, item.exif?.gps?.[key], { type: 'number' });
      const input = $('input', wrap); input.dataset.ybGps = key; delete input.dataset.ybKey; input.step = 'any';
      if (key === 'latitude') { input.min = '-90'; input.max = '90'; }
      if (key === 'longitude') { input.min = '-180'; input.max = '180'; }
      grid.append(wrap);
    }
    const consent = make('label', 'yb-gps-consent');
    const check = make('input'); check.type = 'checkbox'; check.dataset.ybPublishGps = ''; check.checked = item.publishGps === true;
    consent.append(check, document.createTextNode('公开并保存这张照片的 GPS 坐标'));
    box.append(grid, consent, make('p', 'hint', 'GPS 默认不公开：未勾选时，坐标只暂留本次编辑界面，保存时会从年鉴数据中移除；重新载入后需重读原片。勾选后坐标将写入可下载的静态数据，并显示地图链接。旧图片若曾直接上传，可能仍带原始元数据；请重新上传以清理。'));
    return box;
  }
  function collectExif(scope, photo) {
    const replaced = scope.dataset.ybExifReplaced === 'true';
    const hadExifCaptured = Boolean(photo.exif?.captured);
    const exif = replaced ? {} : { ...(photo.exif || {}) };
    if (replaced) for (const key of ['camera', 'lens', 'captured', 'exported']) delete photo[key];
    for (const input of $$('[data-yb-exif]', scope)) {
      const key = input.dataset.ybExif;
      if (!input.value.trim()) delete exif[key];
      else exif[key] = numericExif.has(key) ? Number(input.value) : input.value.trim();
    }
    const gps = {};
    for (const input of $$('[data-yb-gps]', scope)) if (input.value.trim()) gps[input.dataset.ybGps] = Number(input.value);
    if (Object.keys(gps).length) exif.gps = gps; else delete exif.gps;
    photo.exif = exif;
    photo.publishGps = $('[data-yb-publish-gps]', scope)?.checked === true;
    const camera = [exif.make, exif.model].filter(Boolean).join(' ');
    if (camera) photo.camera = camera; else delete photo.camera;
    if (exif.lens) photo.lens = exif.lens; else delete photo.lens;
    // Do not silently erase a legacy date-only value until its input is edited/replaced.
    if (exif.captured) photo.captured = exif.captured;
    else if (replaced || hadExifCaptured || $('[data-yb-exif="captured"]', scope)?.dataset.ybTouched) delete photo.captured;
    if (exif.width && exif.height) photo.exported = `${exif.width}×${exif.height}`; else delete photo.exported;
  }
  function applyExif(scope, exif) {
    // A new original replaces exposed EXIF values, never silently inherits another photo's GPS.
    scope.dataset.ybExifReplaced = 'true';
    for (const input of $$('[data-yb-exif]', scope)) input.value = exif[input.dataset.ybExif] ?? '';
    for (const input of $$('[data-yb-gps]', scope)) input.value = exif.gps?.[input.dataset.ybGps] ?? '';
    const consent = $('[data-yb-publish-gps]', scope); if (consent) consent.checked = false;
  }

  const displays = [
    ['reel', '封面胶片', [['3d', '3D 胶片'], ['flat', '平面照片']]],
    ['speed', '胶片漂浮速度', [['normal', '标准'], ['slow', '慢速'], ['fast', '快速']]],
    ['advance', '3D 胶片自动过片', [['normal', '每 7 秒'], ['slow', '每 12 秒'], ['off', '仅手动']]],
    ['develop', '照片入场', [['on', '暗房显影'], ['off', '原版淡入']]],
    ['lift', '打开大图', [['on', '相纸浮起'], ['off', '原版切换']]],
    ['start', '胶片首帧', 'evening-glow'],
    ['intro', '卷首横幅', 'cloud-break'],
    ['end', '卷尾横幅', 'evening-glow'],
    ['tone', '初始背景', [['dark', '暗色'], ['light', '亮色']]],
    ['motion', '初始动态效果', [['on', '开'], ['off', '关']]],
    ['layout', '单张照片与短手记', [['auto', '左右交错'], ['stack', '上下排列']]],
    ['pager', '桌面章节预览', [['on', '显示'], ['off', '隐藏']]],
    ['strip', '大图缩略图栏', [['on', '显示'], ['off', '隐藏']]]
  ];
  function renderDisplay() {
    const grid = make('div', 'yb-fields');
    for (const [key, caption, choices] of displays) {
      const field = make('div', 'yb-field');
      const label = make('label', '', caption);
      const select = make('select');
      label.htmlFor = select.id = 'yb-display-' + key;
      select.style.width = '100%';
      select.dataset.ybDisplay = key;
      if (typeof choices === 'string') {
        const fallback = key === 'start' ? '按日期首章' : '年鉴封面';
        select.add(new Option(fallback, ''));
        for (const chapter of archive.chapters) {
          select.add(new Option(chapter.date + ' · ' + chapter.title, chapter.id));
        }
        select.value = archive.meta.display?.[key] ?? choices;
        if (select.selectedIndex < 0) select.selectedIndex = 0;
      } else {
        for (const [value, name] of choices) select.add(new Option(name, value));
        select.value = archive.meta.display?.[key] ?? choices[0][0];
        if (select.selectedIndex < 0) select.selectedIndex = 0;
      }
      field.append(label, select);
      grid.append(field);
    }
    $('#yb-display').replaceChildren(grid);
  }

  function collect() {
    if (!archive) throw new Error('年鉴还没有载入。');
    const data = structuredClone(archive);
    data.meta.display = { ...data.meta.display };
    for (const select of $$('[data-yb-display]')) data.meta.display[select.dataset.ybDisplay] = select.value;
    data.meta.cn = $('#yb-cn').value;
    data.meta.en = $('#yb-en').value;
    data.meta.year = Number($('#yb-year').value);
    data.meta.subtitle = $('#yb-subtitle').value;
    data.meta.prologue = parseParagraphs($('#yb-prologue').value);
    data.meta.colophon = parseParagraphs($('#yb-colophon').value);
    const oldCover = data.meta.cover && typeof data.meta.cover === 'object' ? data.meta.cover : {};
    const cover = { ...oldCover };
    for (const input of $$('[data-yb-cover-key]', $('#yb-cover'))) cover[input.dataset.ybCoverKey] = input.value;
    // Remove a genuinely blank cover placeholder but keep unknown cover fields and thumb-only edits.
    const coverKeys = ['src', 'thumb', 'mobileSrc', 'title', 'location', 'alt', 'captured'];
    const hasVisibleCover = coverKeys.some((key) => String(cover[key] || '').trim());
    const hasUnknownCover = Object.keys(cover).some((key) => !coverKeys.includes(key));
    if (hasVisibleCover || hasUnknownCover) collectExif($('#yb-cover'), cover);
    data.meta.cover = hasVisibleCover || hasUnknownCover ? cover : null;

    const original = new Map((archive.chapters || []).map((chapter) => [chapter.id, chapter]));
    data.chapters = $$('.yb-chapter-editor', $('#yb-chapters')).map((section) => {
      const values = {};
      for (const input of $$('[data-yb-key]', section).filter((element) => !element.closest('.yb-photo-editor'))) values[input.dataset.ybKey] = input.value;
      const previous = original.get(section.dataset.id) || {};
      const chapter = { ...previous };
      chapter.id = section.dataset.id;
      chapter.date = values.date;
      chapter.title = values.title;
      chapter.kicker = values.kicker;
      chapter.archiveNote = values.archiveNote;
      chapter.story = parseParagraphs(values.story);
      chapter.photos = $$('.yb-photo-editor', section).map((photoSection) => {
        const prior = photoSource.get(photoSection) || {};
        const photo = { ...prior };
        for (const input of $$('[data-yb-key]', photoSection)) photo[input.dataset.ybKey] = input.value;
        if (photo.specs == null) photo.specs = [];
        collectExif(photoSection, photo);
        return photo;
      });
      return chapter;
    });
    return data;
  }
  function updatePhotoIndexes(section) {
    $$('.yb-photo-editor', section).forEach((photo, index) => {
      $('summary', photo).textContent = `${String(index + 1).padStart(2, '0')} · ${$('[data-yb-key="title"]', photo)?.value || '新照片'}`;
    });
  }
  function photoEditor(photo, index) {
    const entry = make('details', 'yb-photo-editor yb-detail yb-photo');
    photoSource.set(entry, photo);
    const heading = make('summary', '', `${String(index + 1).padStart(2, '0')} · ${photo.title || '新照片'}`);
    const controls = media(photo, entry);
    const actions = make('div', 'yb-actions yb-item-actions');
    const up = make('button', 'yb-control', '上移'); up.type = 'button'; up.dataset.ybUpPhoto = '';
    const down = make('button', 'yb-control', '下移'); down.type = 'button'; down.dataset.ybDownPhoto = '';
    const remove = make('button', 'yb-control', '移除照片'); remove.type = 'button'; remove.dataset.ybRemovePhoto = '';
    actions.append(up, down, remove);
    entry.append(heading, controls, actions);
    return entry;
  }
  function chapterEditor(chapter, index) {
    const section = make('details', 'yb-chapter-editor yb-detail yb-body');
    section.dataset.id = chapter.id;
    const heading = make('summary', '', `${String(index + 1).padStart(2, '0')} · ${chapter.title || '新章节'}`);
    const fields = make('div', 'yb-fields');
    fields.append(field('日期（MM.DD）', 'date', chapter.date, { maxLength: 10 }));
    fields.append(field('章节标题', 'title', chapter.title, { required: true }));
    fields.append(field('地点或短标题', 'kicker', chapter.kicker));
    fields.append(field('档案备注', 'archiveNote', chapter.archiveNote));
    fields.append(field('拍摄手记（空行分隔段落）', 'story', Array.isArray(chapter.story) ? chapter.story.join('\n\n') : '', { multiline: true, maxLength: 10000, className: 'yb-full' }));
    const photos = make('div', 'yb-photos');
    photos.setAttribute('aria-label', `照片 · ${chapter.title || '新章节'}`);
    (chapter.photos || []).forEach((photo, photoIndex) => photos.append(photoEditor(photo, photoIndex)));
    const actions = make('div', 'yb-actions');
    const addPhoto = make('button', 'yb-control', '＋ 添加照片'); addPhoto.type = 'button'; addPhoto.dataset.ybAddPhoto = '';
    const up = make('button', 'yb-control', '上移章节'); up.type = 'button'; up.dataset.ybUpChapter = '';
    const down = make('button', 'yb-control', '下移章节'); down.type = 'button'; down.dataset.ybDownChapter = '';
    const remove = make('button', 'yb-control', '移除章节'); remove.type = 'button'; remove.dataset.ybRemoveChapter = '';
    actions.append(addPhoto, up, down, remove);
    section.append(heading, fields, photos, actions);
    return section;
  }
  function refreshControls() {
    $$('button, input, textarea, select', $('#p-yearbook')).forEach((el) => { el.dataset.ybEditControl = ''; });
    updateButtons();
  }
  function updateButtons() {
    $$('[data-yb-edit-control]').forEach((element) => { element.disabled = busy; });
    $('#yb-save').disabled = busy || !revision;
    $('#yb-reload').disabled = busy;
    $('#yb-add-chapter').disabled = busy || !revision;
    $('#yb-preview').disabled = busy;
  }
  function render() {
    renderDisplay();
    $('#yb-cn').value = archive.meta.cn || '';
    $('#yb-en').value = archive.meta.en || '';
    $('#yb-year').value = archive.meta.year;
    $('#yb-subtitle').value = archive.meta.subtitle || '';
    $('#yb-prologue').value = paragraphText(archive.meta.prologue);
    $('#yb-colophon').value = paragraphText(archive.meta.colophon);
    const cover = archive.meta.cover || {};
    const coverView = media(cover, $('#yb-cover'), true);
    for (const input of $$('[data-yb-key]', coverView)) {
      input.dataset.ybCoverKey = input.dataset.ybKey;
      delete input.dataset.ybKey;
    }
    $('#yb-cover').replaceChildren(coverView);
    $('#yb-chapters').replaceChildren(...archive.chapters.map(chapterEditor));
    updateButtons();
  }
  async function apiError(response) {
    let body;
    try { body = await response.json(); } catch {}
    const error = new Error(body?.error || `请求失败（HTTP ${response.status}）`);
    error.status = response.status;
    throw error;
  }
  async function load({ preserve = false } = {}) {
    if (busy) return;
    if (!preserve && revision && !window.confirm('重新载入服务器中的年鉴数据？尚未保存的修改会丢失。')) return;
    busy = true; updateButtons(); status('正在载入年鉴…');
    try {
      const response = await fetch('/api/yearbook', { cache: 'no-store' });
      if (!response.ok) await apiError(response);
      const result = await response.json();
      archive = result.data;
      revision = result.revision;
      previewPort = result.previewPort || previewPort;
      render();
      status('已载入年鉴。保存后点「打开年鉴预览」查看页面。');
    } catch (error) { status(error.message, true); }
    finally { busy = false; refreshControls(); }
  }
  async function save() {
    if (busy || !archive) return;
    if (!$('#yb-form').reportValidity()) return;
    busy = true; updateButtons(); status('正在保存…');
    try {
      const data = collect();
      const response = await fetch('/api/yearbook', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data, revision }) });
      if (!response.ok) await apiError(response);
      const result = await response.json();
      archive = result.data || data; revision = result.revision;
      renderDisplay();
      status('年鉴已保存。刷新本地预览即可检查，不会发布。');
    } catch (error) {
      status(error.message + (error.status === 409 ? ' 请先备份当前输入，再点「重新载入」查看外部修改。' : ''), true);
    } finally { busy = false; refreshControls(); }
  }
  function chapterId() {
    const used = new Set($$('.yb-chapter-editor', $('#yb-chapters')).map((item) => item.dataset.id));
    let id;
    do { id = `chapter-${crypto.randomUUID().slice(0, 8)}`; } while (used.has(id));
    return id;
  }
  function appendChapter() {
    const date = new Date();
    const chapter = { id: chapterId(), date: `${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')}`, title: '', kicker: '', archiveNote: '', story: [], photos: [] };
    const editor = chapterEditor(chapter, $$('.yb-chapter-editor').length);
    $('#yb-chapters').append(editor); editor.open = true; $('input', editor)?.focus(); refreshControls();
  }
  function swap(node, offset) {
    const sibling = offset < 0 ? node.previousElementSibling : node.nextElementSibling;
    if (!sibling) return;
    if (offset < 0) node.parentNode.insertBefore(node, sibling);
    else node.parentNode.insertBefore(sibling, node);
  }
  async function openPreview() {
    const tab = window.open('about:blank', '_blank');
    if (!tab) { status('浏览器拦截了预览窗口，请允许弹出窗口后再试。', true); return; }
    tab.document.title = '正在启动本地预览…';
    tab.document.body.textContent = '正在启动预览服务器，请稍候…';
    try {
      const response = await fetch('/api/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'start' }) });
      if (!response.ok) await apiError(response);
      const started = await response.json();
      previewPort = started.port || previewPort;
      const origin = `${location.protocol}//${location.hostname}:${previewPort}`;
      tab.location.replace(`${origin}/yearbook/`);
    } catch (error) {
      tab.close(); status(error.message, true);
    }
  }
  function onChapterInput(event) {
    if (event.target.matches('[data-yb-exif]')) event.target.dataset.ybTouched = 'true';
    if (!event.target.matches('[data-yb-key="title"]')) return;
    const photo = event.target.closest('.yb-photo-editor');
    if (photo) {
      const section = photo.closest('.yb-chapter-editor');
      updatePhotoIndexes(section);
      return;
    }
    const section = event.target.closest('.yb-chapter-editor');
    $('summary', section).textContent = `${String($$('#yb-chapters > .yb-chapter-editor').indexOf(section) + 1).padStart(2, '0')} · ${event.target.value || '新章节'}`;
  }
  function addListeners() {
    $('#p-yearbook').addEventListener('click', async (event) => {
      const button = event.target.closest('button');
      if (!button || button.disabled) return;
      if (button.id === 'yb-save') { await save(); return; }
      if (button.id === 'yb-reload') { await load(); return; }
      if (button.id === 'yb-add-chapter') { appendChapter(); return; }
      if (button.id === 'yb-preview') { await openPreview(); return; }
      if (button.hasAttribute('data-yb-upload') || button.hasAttribute('data-yb-extract')) {
        metadataOnly = button.hasAttribute('data-yb-extract');
        uploadTarget = uploadTargets.get(button);
        $('#yb-image-file').value = '';
        $('#yb-image-file').click();
        return;
      }
      if (button.hasAttribute('data-yb-add-photo')) {
        const section = button.closest('.yb-chapter-editor');
        const entry = photoEditor({ title: '', src: '', thumb: '', alt: '', location: '', note: '' }, $$('.yb-photo-editor', section).length);
        $('.yb-photos', section).append(entry); entry.open = true; $('input', entry)?.focus(); refreshControls(); return;
      }
      if (button.hasAttribute('data-yb-remove-photo')) {
        const photo = button.closest('.yb-photo-editor');
        const chapter = photo.closest('.yb-chapter-editor');
        photo.remove(); updatePhotoIndexes(chapter); return;
      }
      if (button.hasAttribute('data-yb-up-photo') || button.hasAttribute('data-yb-down-photo')) {
        const chapter = button.closest('.yb-chapter-editor');
        swap(button.closest('.yb-photo-editor'), button.hasAttribute('data-yb-up-photo') ? -1 : 1);
        updatePhotoIndexes(chapter); return;
      }
      if (button.hasAttribute('data-yb-remove-chapter')) {
        const section = button.closest('.yb-chapter-editor');
        if (!window.confirm(`移除章节「${$('input[data-yb-key="title"]', section).value || '未命名'}」及其照片？需要点保存后才会写入文件。`)) return;
        section.remove();
        $$('.yb-chapter-editor').forEach((item, index) => { $('summary', item).textContent = `${String(index + 1).padStart(2, '0')} · ${$('input[data-yb-key="title"]', item).value || '新章节'}`; updatePhotoIndexes(item); });
        return;
      }
      if (button.hasAttribute('data-yb-up-chapter') || button.hasAttribute('data-yb-down-chapter')) {
        swap(button.closest('.yb-chapter-editor'), button.hasAttribute('data-yb-up-chapter') ? -1 : 1);
      }
    });
    $('#p-yearbook').addEventListener('input', onChapterInput);
    $('#yb-form').addEventListener('submit', (event) => { event.preventDefault(); save(); });
    $('#yb-image-file').addEventListener('change', uploadImage);
  }
  async function uploadImage(event) {
    const input = event.target;
    const file = input.files?.[0];
    if (!file || !uploadTarget) return;
    if (!file.type.startsWith('image/')) { status('请选择图片文件。', true); return; }
    if (file.size > 60 * 1024 * 1024) { status('单张图片不能超过 60 MB。', true); return; }
    busy = true; updateButtons(); status(metadataOnly ? '正在读取原片 EXIF…' : '正在读取原片并生成已清理元数据的图片…');
    try {
      const response = await fetch(metadataOnly ? '/api/photo-metadata' : '/api/upload?yearbook=1', { method: 'POST', body: file });
      if (!response.ok) await apiError(response);
      const result = await response.json();
      const target = uploadTarget;
      const isCover = target === $('#yb-cover') || $('#yb-cover').contains(target);
      const scope = isCover ? $('#yb-cover') : target;
      if (!scope?.isConnected) throw new Error('找不到对应的照片输入框。');
      if (!metadataOnly) {
        const src = isCover ? $('[data-yb-cover-key="src"]', scope) : $('[data-yb-key="src"]', scope);
        src.value = '/img/' + result.name;
        // A thumbnail of the previous image would mask the replacement in the timeline.
        const thumb = isCover ? $('[data-yb-cover-key="thumb"]', scope) : $('[data-yb-key="thumb"]', scope);
        if (thumb) thumb.value = '';
      }
      if (result.metadataStatus === 'read' || !metadataOnly) applyExif(scope, result.exif || {});
      const message = result.metadataStatus === 'read' ? '已读入拍摄参数；GPS 默认不公开。' : result.metadataStatus === 'none' ? '这张照片没有可读取的 EXIF，可手动填写。' : 'EXIF 不完整或格式暂不支持，可手动填写。';
      status(`${metadataOnly ? '原片已读取（未上传）' : '已上传清理后的照片'}：${file.name}。${message}记得保存年鉴。`);
    } catch (error) { status(error.message, true); }
    finally { uploadTarget = null; busy = false; refreshControls(); input.value = ''; }
  }
  async function init() {
    const settings = make('fieldset', 'yb-copy');
    const controls = make('div');
    controls.id = 'yb-display';
    settings.append(make('legend', '', '外观与动效'), controls,
      make('p', 'hint', '首帧和横幅取所选章节的第一张照片，新增章节保存后可选。亮暗和动效优先遵循访客已选偏好，系统减少动态效果时关闭动画。'));
    $('#yb-cover').closest('fieldset').before(settings);
    const picker = make('input');
    picker.type = 'file'; picker.accept = 'image/*'; picker.id = 'yb-image-file'; picker.hidden = true;
    $('#p-yearbook').append(picker);
    addListeners();
    refreshControls();
    await load({ preserve: true });
  }
  window.initYearbook = () => {
    if (!loading) loading = init();
    return loading;
  };
  window.whenYearbookReady = () => loading || init();
})();
