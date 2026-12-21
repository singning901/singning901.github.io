(() => {
  'use strict';

  const byId = (id) => document.getElementById(id);
  const text = (value) => typeof value === 'string' ? value.trim() : '';
  function create(tag, className, content) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (content) element.textContent = content;
    return element;
  }

  const archive = window.YEARBOOK;
  const output = byId('chapters');
  if (!archive || !Array.isArray(archive.chapters)) {
    document.querySelector('.yb-empty-chapter__title').textContent = '暂时无法加载时间轴';
    byId('timeline-state').textContent = '请刷新后再试。';
    return;
  }

  const meta = archive.meta || {};
  const year = Number.isInteger(meta.year) && meta.year >= 1000 && meta.year <= 9999 ? meta.year : 2026;
  const displayTitle = text(meta.cn);
  const title = byId('yearbook-title');
  const suffix = String(year);
  if (displayTitle && title.textContent !== displayTitle) {
    const name = displayTitle.endsWith(suffix) ? displayTitle.slice(0, -suffix.length).trim() : '';
    if (name) title.replaceChildren(create('span', 'yb-title-text', name), ' ', create('span', 'yb-title-year', suffix));
    else title.textContent = displayTitle;
  }
  if (displayTitle) document.title = `${displayTitle} · Singning901`;
  if (text(meta.en)) document.querySelector('[data-yb-en]').textContent = meta.en;
  if (text(meta.subtitle)) document.querySelector('.yb-brand__cn').textContent = meta.subtitle;
  byId('timeline-range').textContent = `${year}.01 / ${year}.12`;
  for (const [id, month] of [['prologue-start', '01'], ['prologue-end', '12']]) {
    const time = byId(id);
    time.dateTime = `${year}-${month}`;
    time.textContent = `${year}.${month}`;
  }

  function dateKey(value) {
    const match = /^(?:(\d{4})[-.])?(\d{1,2})[.-](\d{1,2})$/.exec(text(value));
    if (!match) return '';
    const [, y = String(year), m, d] = match;
    const parsed = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
    if (parsed.getUTCFullYear() !== Number(y) || parsed.getUTCMonth() !== Number(m) - 1 || parsed.getUTCDate() !== Number(d)) return '';
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  // Use a chapter's stable id as its fragment. Deduplicate malformed or missing ids.
  const usedIds = new Set();
  function sectionId(chapter, index) {
    const slug = /^[a-z\d]+(?:-[a-z\d]+)*$/i.test(text(chapter.id)) ? text(chapter.id) : String(index + 1);
    const base = `chapter-${slug}`;
    let id = base;
    for (let i = 2; usedIds.has(id); i += 1) id = `${base}-${i}`;
    usedIds.add(id);
    return id;
  }

  const chapters = archive.chapters.filter((chapter) => chapter && typeof chapter === 'object')
    .map((chapter, index) => ({
      ...chapter,
      anchor: sectionId(chapter, index),
      dateKey: dateKey(chapter.date),
      photos: Array.isArray(chapter.photos) ? chapter.photos.filter((photo) => photo && typeof photo === 'object') : []
    }))
    .sort((a, b) => (a.dateKey || '\uffff').localeCompare(b.dateKey || '\uffff'));

  byId('chapter-count').textContent = chapters.length;
  byId('photo-count').textContent = chapters.reduce((total, chapter) => total + chapter.photos.filter((photo) => text(photo.src)).length, 0);
  const numbered = (number) => String(number).padStart(2, '0');

  function renderCover(cover) {
    const media = byId('cover-media');
    const caption = byId('cover-title');
    const detail = byId('cover-detail');
    detail.textContent = `COVER / ${year}`;
    if (!cover || !text(cover.src)) return;
    caption.textContent = text(cover.title) || '年度封面';
    detail.textContent = [text(cover.location), text(cover.captured)].filter(Boolean).join(' / ') || detail.textContent;
    detail.removeAttribute('lang');
    const picture = create('picture');
    const image = create('img');
    image.alt = text(cover.alt) || caption.textContent;
    image.decoding = 'async';
    image.fetchPriority = 'high';
    if (text(cover.mobileSrc)) {
      const source = create('source');
      source.media = '(max-width: 680px)';
      source.srcset = cover.mobileSrc;
      picture.append(source);
    }
    picture.append(image);
    image.addEventListener('load', () => { delete media.dataset.empty; }, { once: true });
    image.addEventListener('error', () => {
      if (picture.querySelector('source')) {
        picture.querySelector('source').remove();
        return;
      }
      picture.remove();
      media.dataset.empty = '封面暂不可读';
      caption.textContent = '年度封面暂不可读';
    });
    media.dataset.empty = '封面加载中';
    image.src = cover.src;
    media.append(picture);
  }
  renderCover(meta.cover);
  const metadata = window.YearbookMetadata;
  if (meta.cover && metadata) {
    const readout = metadata.render(meta.cover);
    if (readout) {
      const holder = create('details', 'yb-cover__metadata');
      holder.append(create('summary', '', '封面拍摄参数'), readout);
      document.querySelector('.yb-cover').append(holder);
    }
  }

  const dialog = byId('lightbox');
  const stage = byId('lightbox-stage');
  const previous = byId('lightbox-prev');
  const next = byId('lightbox-next');
  let currentSet = [];
  let activeIndex = 0;
  let returnFocus = null;

  function showPhoto() {
    const photo = currentSet[activeIndex];
    const image = create('img');
    const status = create('span', '', '照片加载中');
    status.setAttribute('role', 'status');
    stage.replaceChildren(status, image);
    image.hidden = true;
    image.alt = text(photo.alt) || photo.title;
    image.decoding = 'async';
    image.addEventListener('load', () => { status.remove(); image.hidden = false; }, { once: true });
    image.addEventListener('error', () => { image.remove(); status.textContent = '此照片暂不可读'; }, { once: true });
    image.src = photo.src;

    byId('lightbox-title').textContent = photo.title;
    byId('lightbox-location').textContent = text(photo.location);
    const tech = byId('lightbox-tech');
    tech.textContent = (Array.isArray(photo.specs) ? photo.specs : []).map(text).filter(Boolean).join(' · ');
    tech.hidden = !tech.textContent;
    byId('lightbox-metadata')?.remove();
    const readout = metadata?.render(photo);
    if (readout) {
      readout.id = 'lightbox-metadata';
      tech.after(readout);
    }
    byId('lightbox-note').textContent = text(photo.note);
    byId('lightbox-count').textContent = `${numbered(activeIndex + 1)} / ${numbered(currentSet.length)}`;
    previous.disabled = next.disabled = currentSet.length < 2;
    dialog.scrollTop = 0;
  }

  function stepPhoto(step) {
    if (!dialog.open || currentSet.length < 2) return;
    activeIndex = (activeIndex + step + currentSet.length) % currentSet.length;
    showPhoto();
  }

  previous.addEventListener('click', () => stepPhoto(-1));
  next.addEventListener('click', () => stepPhoto(1));
  dialog.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    stepPhoto(event.key === 'ArrowLeft' ? -1 : 1);
  });
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  });
  dialog.addEventListener('close', () => {
    stage.replaceChildren();
    returnFocus?.focus({ preventScroll: true });
    returnFocus = null;
  });

  function renderPhoto(photo, viewable, index, lead) {
    const figure = create('figure', lead ? 'yb-photo yb-photo--lead' : 'yb-photo');
    const hasSource = Boolean(text(photo.src));
    const media = create(hasSource ? 'button' : 'div', 'yb-photo__media yb-placeholder');
    if (hasSource) {
      const captionedName = `查看照片：${photo.title}`;
      media.classList.add('yb-photo__open');
      media.type = 'button';
      media.setAttribute('aria-label', captionedName);
      media.dataset.empty = '照片加载中';
      const image = create('img');
      const thumb = text(photo.thumb);
      image.alt = text(photo.alt) || photo.title;
      image.loading = 'lazy';
      image.decoding = 'async';
      image.addEventListener('load', () => { delete media.dataset.empty; }, { once: true });
      let tryingThumb = Boolean(thumb && thumb !== photo.src);
      image.addEventListener('error', () => {
        if (tryingThumb) {
          tryingThumb = false;
          image.src = photo.src;
        } else {
          image.remove();
          media.dataset.empty = '照片暂不可读';
        }
      });
      image.src = tryingThumb ? thumb : photo.src;
      media.append(image);
      media.addEventListener('click', () => {
        if (typeof dialog.showModal !== 'function') return;
        currentSet = viewable;
        activeIndex = viewable.indexOf(photo);
        returnFocus = media;
        showPhoto();
        dialog.showModal();
      });
    } else {
      media.dataset.empty = '待补照片';
      media.setAttribute('aria-hidden', 'true');
    }
    const caption = create('figcaption');
    const counter = create('span', 'yb-meta yb-photo__number', numbered(index + 1));
    counter.setAttribute('aria-hidden', 'true');
    caption.append(counter, create('strong', '', photo.title));
    if (text(photo.location)) caption.append(create('span', '', photo.location));
    if (!hasSource) caption.append(create('span', '', '尚未上传'));
    figure.append(media, caption);
    const readout = metadata?.render(photo, true);
    if (readout) figure.append(readout);
    const coordinates = metadata?.gps(photo);
    if (coordinates) {
      const row = create('div', 'yb-photo__gps');
      const link = create('a', 'yb-gps-link', coordinates.label + ' ↗');
      link.href = coordinates.href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.referrerPolicy = 'no-referrer';
      link.setAttribute('aria-label', '在 OpenStreetMap 中查看拍摄位置（新窗口）');
      row.append(link);
      figure.append(row);
    }
    return figure;
  }

  if (!chapters.length) return;

  const content = document.createDocumentFragment();
  const chapterIndex = create('ol');
  if (chapters.length > 1) {
    const navigation = create('nav', 'yb-chapter-nav');
    navigation.setAttribute('aria-label', '章节目录');
    const dropdown = create('details');
    dropdown.append(create('summary', '', '章节目录'), chapterIndex);
    navigation.append(dropdown);
    content.append(navigation);
  }

  chapters.forEach((chapter) => {
    const section = create('article', 'yb-chapter');
    const chapterTitle = text(chapter.title) || '未命名章节';
    section.id = chapter.anchor;
    section.tabIndex = -1;
    const date = create(chapter.dateKey ? 'time' : 'span', 'yb-chapter__date', text(chapter.date) || '待定');
    if (chapter.dateKey) date.dateTime = chapter.dateKey;
    const label = create('div', 'yb-chapter__rail');
    label.append(date);
    if (text(chapter.kicker)) label.append(create('p', 'yb-meta', chapter.kicker));
    const story = create('div', 'yb-chapter__body');
    const heading = create('h3', '', chapterTitle);
    heading.id = `heading-${chapter.anchor}`;
    section.setAttribute('aria-labelledby', heading.id);
    story.append(heading);
    if (text(chapter.archiveNote)) story.append(create('p', 'yb-meta', chapter.archiveNote));
    (Array.isArray(chapter.story) ? chapter.story : []).map(text).filter(Boolean).forEach((line) => story.append(create('p', '', line)));

    const photos = chapter.photos.map((photo, index) => ({ ...photo, src: text(photo.src), title: text(photo.title) || `照片 ${numbered(index + 1)}` }));
    if (photos.length) {
      const gallery = create('div', 'yb-chapter__gallery');
      const viewable = photos.filter((photo) => photo.src);
      // An odd-length gallery has one lead plate, then pairs without an orphan cell.
      photos.forEach((photo, index) => gallery.append(renderPhoto(photo, viewable, index, index === 0 && photos.length % 2 === 1)));
      story.append(gallery);
    } else {
      story.append(create('p', 'yb-note', '这一章尚未收录照片。'));
    }
    section.append(label, story);
    content.append(section);

    if (chapters.length > 1) {
      const item = create('li');
      const link = create('a');
      link.href = `#${chapter.anchor}`;
      link.append(create('span', 'yb-meta', date.textContent), create('span', '', chapterTitle));
      item.append(link);
      chapterIndex.append(item);
    }
  });
  output.replaceChildren(content);

  // A deferred script creates the chapter anchors; restore incoming deep links after rendering.
  if (location.hash.startsWith('#chapter-')) byId(location.hash.slice(1))?.scrollIntoView({ behavior: 'instant' });
})();
