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

  const root = document.documentElement;
  const display = window.YEARBOOK?.meta?.display || {};
  const toneToggle = byId('tone-toggle');
  const toneKey = 'liubai-yearbook-tone';
  function storedTone() {
    let value = display.tone;
    try { value = localStorage.getItem(toneKey) ?? value; } catch {}
    return value === 'light' ? 'light' : 'dark';
  }
  let tone = storedTone();
  function syncTone() {
    root.dataset.ybTone = tone;
    if (!toneToggle) return;
    const light = tone === 'light';
    toneToggle.hidden = false;
    toneToggle.setAttribute('aria-pressed', String(light));
    const state = toneToggle.querySelector('.yb-tone__state');
    if (state) state.textContent = light ? '亮' : '暗';
    toneToggle.title = light ? '当前亮色背景，点击切换到暗色' : '当前暗色背景，点击切换到亮色';
    toneToggle.setAttribute('aria-label', light ? '背景亮暗：亮，点击切换到暗色' : '背景亮暗：暗，点击切换到亮色');
  }
  toneToggle?.addEventListener('click', () => {
    tone = tone === 'light' ? 'dark' : 'light';
    try { localStorage.setItem(toneKey, tone); } catch {}
    syncTone();
  });
  addEventListener('storage', (event) => {
    if (event.key !== toneKey && event.key !== null) return;
    tone = storedTone();
    syncTone();
  });
  syncTone();

  const archive = window.YEARBOOK;
  const output = byId('chapters');
  if (!archive || !Array.isArray(archive.chapters)) {
    const emptyTitle = document.querySelector('.yb-empty-chapter__title');
    if (emptyTitle) emptyTitle.textContent = '暂时无法加载时间轴';
    const emptyState = byId('timeline-state');
    if (emptyState) emptyState.textContent = '请刷新后再试。';
    return;
  }

  const meta = archive.meta || {};
  const year = Number.isInteger(meta.year) && meta.year >= 1000 && meta.year <= 9999 ? meta.year : 2026;
  const suffix = String(year);
  const displayTitle = text(meta.cn);
  const title = byId('yearbook-title');
  if (displayTitle) {
    const name = displayTitle.endsWith(suffix) ? displayTitle.slice(0, -suffix.length).trim() : '';
    if (name) title.replaceChildren(create('span', 'yb-title-text', name), ' ', create('span', 'yb-title-year', suffix));
    else title.replaceChildren(create('span', 'yb-title-text', displayTitle));
  } else {
    title.replaceChildren(create('span', 'yb-title-text', '摄影年鉴'), ' ', create('span', 'yb-title-year', suffix));
  }
  document.title = `${displayTitle || `摄影年鉴 ${suffix}`} · Singning901`;

  // Everything below is a direct projection of the editable archive data.
  // Empty optional fields remove their element instead of falling back to an old value.
  const englishTitle = text(meta.en);
  document.querySelectorAll('[data-yb-en]').forEach((element) => {
    element.textContent = englishTitle;
    element.hidden = !englishTitle;
  });

  const subtitle = text(meta.subtitle);
  const brandSubtitle = byId('brand-subtitle');
  const brandDot = document.querySelector('.yb-brand__dot');
  if (brandSubtitle) {
    brandSubtitle.textContent = subtitle;
    brandSubtitle.hidden = !subtitle;
  }
  if (brandDot) brandDot.hidden = !subtitle;

  const artYear = byId('cover-art-year');
  if (artYear) artYear.textContent = suffix;
  for (const [id, month] of [['prologue-start', '01'], ['prologue-end', '12']]) {
    const time = byId(id);
    if (!time) continue;
    time.dateTime = `${year}-${month}`;
    time.textContent = `${year}.${month}`;
  }

  function copyParagraphs(value) {
    if (Array.isArray(value)) return value.map((line) => text(line)).filter(Boolean);
    if (typeof value === 'string') return value.split(/\r?\n\s*\r?\n/).map((line) => line.trim()).filter(Boolean);
    return null;
  }
  function balanceCopy(container) {
    if (!container) return;
    const paragraphs = [...container.querySelectorAll('p')];
    if (!paragraphs.length) return;
    if (paragraphs.length === 1 || window.innerWidth <= 900) {
      container.classList.remove('yb-copy-columns');
      container.style.removeProperty('--yb-copy-left');
      container.style.removeProperty('--yb-copy-right');
      container.style.removeProperty('--yb-copy-rule');
      container.replaceChildren(...paragraphs);
      return;
    }
    container.classList.add('yb-copy-columns');
    const columns = [...container.querySelectorAll(':scope > .yb-copy-col')];
    if (columns.length !== 2) {
      columns.splice(0, columns.length,
        Object.assign(document.createElement('div'), { className: 'yb-copy-col' }),
        Object.assign(document.createElement('div'), { className: 'yb-copy-col' }));
      container.replaceChildren(...columns);
    }
    let best = { ratio: 0.5, index: Math.ceil(paragraphs.length / 2), difference: Infinity };
    const measure = (element) => {
      const style = getComputedStyle(element);
      return {
        height: element.getBoundingClientRect().height,
        marginTop: parseFloat(style.marginTop) || 0
      };
    };
    for (let ratio = 0.4; ratio <= 0.6001; ratio += 0.02) {
      container.style.setProperty('--yb-copy-left', `${ratio.toFixed(2)}fr`);
      container.style.setProperty('--yb-copy-right', `${(1 - ratio).toFixed(2)}fr`);
      columns[0].replaceChildren(...paragraphs);
      columns[1].replaceChildren();
      const leftItems = paragraphs.map(measure);
      columns[0].replaceChildren();
      columns[1].replaceChildren(...paragraphs);
      const rightItems = paragraphs.map(measure);
      for (let index = 1; index < paragraphs.length; index += 1) {
        let left = 0;
        let right = 0;
        for (let itemIndex = 0; itemIndex < index; itemIndex += 1) {
          left += leftItems[itemIndex].height + (itemIndex === 0 ? 0 : leftItems[itemIndex].marginTop);
        }
        for (let itemIndex = index; itemIndex < paragraphs.length; itemIndex += 1) {
          right += rightItems[itemIndex].height + (itemIndex === index ? 0 : rightItems[itemIndex].marginTop);
        }
        const difference = Math.abs(left - right);
        if (difference < best.difference) {
          best = { ratio: Math.round(ratio * 100) / 100, index, difference };
        }
      }
    }
    container.style.setProperty('--yb-copy-left', `${best.ratio.toFixed(2)}fr`);
    container.style.setProperty('--yb-copy-right', `${(1 - best.ratio).toFixed(2)}fr`);
    columns[0].replaceChildren(...paragraphs.slice(0, best.index));
    columns[1].replaceChildren(...paragraphs.slice(best.index));
    const boxRect = container.getBoundingClientRect();
    const leftRect = columns[0].getBoundingClientRect();
    const rightRect = columns[1].getBoundingClientRect();
    container.style.setProperty('--yb-copy-rule', `${Math.round((leftRect.right + rightRect.left) / 2 - boxRect.left)}px`);
  }
  function balanceAllCopy() {
    balanceCopy(document.querySelector('.yb-prologue__copy'));
    balanceCopy(document.querySelector('.yb-colophon__story'));
  }
  function renderPrologueCopy(value) {
    const paragraphs = copyParagraphs(value);
    const copy = document.querySelector('.yb-prologue__copy');
    if (paragraphs === null || !copy) return;
    copy.replaceChildren(...paragraphs.map((line) => create('p', 'yb-prologue__lede', line)));
    balanceCopy(copy);
  }
  function renderColophonCopy(value) {
    const paragraphs = copyParagraphs(value);
    const story = document.querySelector('.yb-colophon__story');
    if (paragraphs === null || !story) return;
    story.querySelectorAll(':scope > p, :scope > .yb-copy-col').forEach((element) => element.remove());
    story.classList.remove('yb-copy-columns');
    for (const line of paragraphs) {
      story.append(create('p', '', line));
    }
    balanceCopy(story);
  }
  renderPrologueCopy(meta.prologue);
  renderColophonCopy(meta.colophon);
  let balanceFrame = 0;
  addEventListener('resize', () => {
    cancelAnimationFrame(balanceFrame);
    balanceFrame = requestAnimationFrame(balanceAllCopy);
  }, { passive: true });
  document.fonts?.ready.then(balanceAllCopy);

  const metadata = window.YearbookMetadata;
  const ambient = document.querySelector('.yb-ambient');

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
      storyLines: (Array.isArray(chapter.story) ? chapter.story : []).map(text).filter(Boolean),
      photos: Array.isArray(chapter.photos) ? chapter.photos.filter((photo) => photo && typeof photo === 'object') : []
    }))
    .sort((a, b) => (a.dateKey || '\uffff').localeCompare(b.dateKey || '\uffff'));

  const photoTotal = chapters.reduce((total, chapter) => total + chapter.photos.filter((photo) => text(photo.src)).length, 0);
  const storyTotal = chapters.filter((chapter) => chapter.storyLines.length > 0).length;
  byId('chapter-count').textContent = chapters.length;
  byId('photo-count').textContent = photoTotal;
  const storyCount = byId('story-count');
  if (storyCount) storyCount.textContent = storyTotal;
  byId('timeline-range').textContent = `${year}.01 — ${year}.12 · ${chapters.length} 章 / ${photoTotal} 帧`;

  const colophonCopy = byId('colophon-copy');
  if (colophonCopy) colophonCopy.textContent = `© ${year} Singning901`;

  const numbered = (number) => String(number).padStart(2, '0');
  const compact = matchMedia('(max-width: 600px)').matches || navigator.connection?.saveData;
  function previewUrl(src, width = 400) {
    return /^\/img\/yearbook-[a-f0-9-]+\.webp$/i.test(src)
      ? '/previews/' + width + '/' + src.slice(5) : src;
  }
  function smallImage(image, src, width) {
    const url = previewUrl(src, width);
    image.addEventListener('error', () => {
      if (image.getAttribute('src') !== src) image.src = src;
      else image.remove();
    });
    image.src = url;
  }

  // Decorative crops follow the chosen chapters when the album is edited.
  document.querySelectorAll('[data-plate]').forEach(plate => {
    const selected = plate.classList.contains('yb-prologue__mast') ? display.intro : display.end;
    const chapter = chapters.find(c => c.anchor === 'chapter-' + (selected ?? plate.dataset.plate));
    const photo = chapter?.photos.find(p => text(p.src)) || meta.cover;
    if (!text(photo?.src)) return;
    const image = create('img', 'yb-plate__image');
    image.alt = '';
    image.loading = 'lazy';
    image.decoding = 'async';
    smallImage(image, photo.src, 840);
    plate.prepend(image);
  });

  function renderCover(cover) {
    const media = byId('cover-media');
    const caption = byId('cover-title');
    const detail = byId('cover-detail');
    const coverGps = byId('cover-gps');
    const coverGear = byId('cover-gear');
    media.querySelector('picture')?.remove();
    coverGear?.replaceChildren();
    if (coverGear) coverGear.hidden = true;
    coverGps?.replaceChildren();
    if (coverGps) coverGps.hidden = true;

    const source = cover && text(cover.src);
    caption.textContent = text(cover?.title) || (source ? '年度封面' : '年度封面待选');
    detail.textContent = `COVER / ${year}`;
    if (ambient) {
      if (source) ambient.style.setProperty('--yb-ambient-image', `url("${previewUrl(source, 400)}")`);
      else ambient.style.removeProperty('--yb-ambient-image');
    }
    if (!source) {
      media.dataset.empty = '封面待选';
      return;
    }

    const coverDate = text(cover.captured) || text(cover.exif?.captured);
    const detailText = [text(cover.location), coverDate].filter(Boolean).join(' / ');
    detail.textContent = detailText || `COVER / ${year}`;

    const coordinates = metadata?.gps(cover);
    if (coordinates && coverGps) {
      const link = create('a', 'yb-gps-link', `GPS ${coordinates.label} ↗`);
      link.href = coordinates.href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.referrerPolicy = 'no-referrer';
      link.setAttribute('aria-label', `${coordinates.label}，在 OpenStreetMap 中查看封面拍摄位置（新窗口）`);
      coverGps.append(link);
      coverGps.hidden = false;
    }

    if (coverGear) {
      const coverInfo = metadata?.entries(cover, true) || [];
      for (const item of coverInfo) {
        if (!['camera', 'lens', 'focal', 'aperture', 'shutter', 'iso'].includes(item.key)) continue;
        const row = create('div', 'yb-cover__gear-item');
        row.append(create('dt', '', item.label), create('dd', '', item.value));
        coverGear.append(row);
      }
      coverGear.hidden = !coverGear.children.length;
    }

    const picture = create('picture');
    const image = create('img');
    image.alt = text(cover.alt) || caption.textContent;
    image.decoding = 'async';
    image.fetchPriority = 'high';
    if (text(cover.mobileSrc)) {
      const mobile = create('source');
      mobile.media = '(max-width: 680px)';
      mobile.srcset = cover.mobileSrc;
      picture.append(mobile);
    }
    picture.append(image);
    const miniature = create('img', 'yb-cover__mini');
    miniature.alt = '';
    smallImage(miniature, text(cover.thumb) || source);
    // Reuse the small cover already requested by the ambient background.
    if (previewUrl(source) !== source) {
      const art = media.querySelector('.yb-cover__art');
      if (art) {
        art.style.background = 'center / cover url("' + previewUrl(source) + '")';
        art.style.filter = 'blur(8px)';
      }
    }
    caption.closest('.yb-cover__caption').prepend(miniature);
    image.dataset.original = source;
    const coverPreview = previewUrl(source, 1400);
    if (coverPreview !== source) {
      image.sizes = '(max-width: 1400px) 100vw, 1400px';
      image.srcset = previewUrl(source,840) + ' 840w' +
        (compact ? '' : ', ' + coverPreview + ' 1400w, ' + previewUrl(source,2000) + ' 2000w');
    }
    image.addEventListener('load', () => { delete media.dataset.empty; }, { once: true });
    image.addEventListener('error', () => {
      const mobile = picture.querySelector('source');
      if (mobile && image.currentSrc === new URL(cover.mobileSrc, document.baseURI).href) {
        mobile.remove();
        return;
      }
      if (image.srcset) {
        const smaller = previewUrl(source,840);
        const triedSmall = image.currentSrc === new URL(smaller, document.baseURI).href;
        image.removeAttribute('srcset');
        image.removeAttribute('sizes');
        image.src = triedSmall ? source : smaller;
        return;
      }
      if (image.getAttribute('src') !== image.dataset.original) {
        image.src = image.dataset.original;
        return;
      }
      picture.remove();
      media.dataset.empty = '封面暂不可读';
      caption.textContent = '年度封面暂不可读';
    });
    media.dataset.empty = '封面加载中';
    image.src = coverPreview !== source ? coverPreview : source;
    media.append(picture);
  }
  renderCover(meta.cover);

  const dialog = byId('lightbox');
  const stage = byId('lightbox-stage');
  const previous = byId('lightbox-prev');
  const next = byId('lightbox-next');
  const thumbnails = create('div', 'yb-lightbox__strip');
  previous.before(thumbnails);
  let currentSet = [];
  let activeIndex = 0;
  let returnFocus = null;

  function syncThumbnails() {
    if (display.strip === 'off') return;
    if (!thumbnails.children.length && currentSet.length > 1) {
      currentSet.forEach((photo, index) => {
        const item = create('button');
        item.type = 'button';
        const preview = create('img');
        preview.alt = photo.title;
        preview.decoding = 'async';
        smallImage(preview, text(photo.thumb) || photo.src);
        item.append(preview);
        item.addEventListener('click', () => stepPhoto(index - activeIndex));
        thumbnails.append(item);
      });
    }
    if (thumbnails.children.length) {
      thumbnails.querySelector('[aria-current]')?.removeAttribute('aria-current');
      const selected = thumbnails.children[activeIndex];
      selected.setAttribute('aria-current', 'true');
      thumbnails.scrollLeft = selected.offsetLeft - (thumbnails.clientWidth - selected.offsetWidth) / 2;
    }
  }

  function showPhoto(step = 0) {
    const photo = currentSet[activeIndex];
    const outgoing = step && document.body.dataset.ybMotion === 'on'
      ? stage.querySelector(':scope > img:not([hidden], .is-leaving)') : null;
    const image = create('img');
    image.draggable = false;
    image.dataset.ybSlide = step < 0 ? 'prev' : step > 0 ? 'next' : 'first';
    const status = create('span', '', '照片加载中');
    status.setAttribute('role', 'status');
    // Keep the already decoded gallery image visible until the larger file arrives.
    const print = !step && returnFocus?.querySelector('img');
    if (print?.naturalWidth && print.currentSrc) {
      const copy = create('img');
      copy.alt = '';
      copy.src = print.currentSrc;
      status.setAttribute('aria-label', status.textContent);
      status.replaceChildren(copy);
      status.style.cssText = 'width:100%;height:100%;display:grid;place-items:center;min-height:0';
      copy.style.cssText = 'width:100%;height:100%;min-height:0;object-fit:contain;animation:none;box-shadow:none';
    }
    if (outgoing) {
      outgoing.setAttribute('aria-hidden', 'true');
      outgoing.dataset.ybSlide = image.dataset.ybSlide;
      outgoing.classList.add('is-leaving');
      outgoing.addEventListener('animationend', () => outgoing.remove(), { once: true });
      stage.replaceChildren(outgoing, status, image);
    } else {
      stage.replaceChildren(status, image);
    }
    image.hidden = true;
    image.alt = text(photo.alt) || photo.title;
    image.decoding = 'async';
    image.fetchPriority = 'high';
    image.dataset.original = photo.src;
    const lightboxPreview = previewUrl(photo.src, 1400);
    if (lightboxPreview !== photo.src) {
      image.sizes = '(max-width: 1100px) 100vw, 1100px';
      image.srcset = previewUrl(photo.src,840) + ' 840w, ' + lightboxPreview + ' 1400w, ' + previewUrl(photo.src, 2000) + ' 2000w';
    }
    image.addEventListener('load', () => {
      status.remove();
      image.hidden = false;
      if (!dialog.open || !image.isConnected || step || !returnFocus ||
          document.body.dataset.ybMotion !== 'on' || display.lift === 'off') return;
      // Start from the centre of the actual print, including portrait layouts.
      const from = returnFocus.getBoundingClientRect();
      const to = image.getBoundingClientRect();
      if (!to.width || !to.height) return;
      const dx = from.left + from.width / 2 - to.left - to.width / 2;
      const dy = from.top + from.height / 2 - to.top - to.height / 2;
      image.style.setProperty('--print-x', dx + 'px');
      image.style.setProperty('--print-y', dy + 'px');
      image.style.setProperty('--print-size', Math.min(1, from.width/to.width, from.height/to.height));
      image.style.setProperty('--print-turn', (dx > 0 ? -19 : 19) + 'deg');
      image.classList.add('is-lifting');
    }, { once: true });
    image.addEventListener('error', () => {
      if (image.srcset) {
        image.removeAttribute('srcset');
        image.removeAttribute('sizes');
        image.src = image.dataset.original;
        return;
      }
      image.remove();
      status.textContent = '此照片暂不可读';
    });
    image.src = lightboxPreview !== photo.src ? lightboxPreview : photo.src;

    byId('lightbox-title').textContent = photo.title;
    byId('lightbox-location').textContent = text(photo.location);
    const tech = byId('lightbox-tech');
    tech.textContent = (Array.isArray(photo.specs) ? photo.specs : []).map(text).filter(Boolean).join(' · ');
    tech.hidden = !tech.textContent;
    byId('lightbox-metadata')?.remove();
    const readout = metadata?.render(photo);
    if (readout) {
      const holder = create('details', 'yb-lightbox__metadata');
      holder.id = 'lightbox-metadata';
      holder.append(create('summary', '', '拍摄档案'), readout);
      tech.after(holder);
    }
    byId('lightbox-note').textContent = text(photo.note);
    byId('lightbox-count').textContent = `${numbered(activeIndex + 1)} / ${numbered(currentSet.length)}`;
    previous.disabled = next.disabled = currentSet.length < 2;
    dialog.scrollTop = 0;
  }

  function stepPhoto(step) {
    if (!step || !dialog.open || currentSet.length < 2) return;
    activeIndex = (activeIndex + step + currentSet.length) % currentSet.length;
    showPhoto(step);
    syncThumbnails();
  }

  previous.addEventListener('click', () => stepPhoto(-1));
  next.addEventListener('click', () => stepPhoto(1));
  let swipe = null;
  stage.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || currentSet.length < 2) return;
    stage.setPointerCapture(event.pointerId);
    swipe = { x: event.clientX, y: event.clientY };
  });
  stage.addEventListener('lostpointercapture', () => { swipe = null; });
  stage.addEventListener('pointerup', event => {
    if (!swipe || !event.isPrimary) return;
    const dx = event.clientX - swipe.x;
    if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(event.clientY - swipe.y) * 1.5) {
      stepPhoto(dx < 0 ? 1 : -1);
    }
    swipe = null;
  });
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
    if (dialog.open) return;
    stage.replaceChildren();
    thumbnails.replaceChildren();
    returnFocus?.focus({ preventScroll: true });
    returnFocus = null;
  });

  function isPortrait(photo) {
    const exif = photo.exif && typeof photo.exif === 'object' ? photo.exif : {};
    return Number(exif.width) > 0 && Number(exif.height) > 0 && Number(exif.height) > Number(exif.width);
  }

  function renderPhoto(photo, viewable, index, layout) {
    const figure = create('figure', 'yb-photo');
    const portrait = isPortrait(photo);
    if (portrait) figure.classList.add('yb-photo--portrait');
    if (layout.lead) figure.classList.add('yb-photo--lead');
    if (layout.solo) figure.classList.add('yb-photo--solo');
    if (layout.share) figure.style.setProperty('--share', layout.share);

    const hasSource = Boolean(text(photo.src));
    const media = create(hasSource ? 'button' : 'div', 'yb-photo__media yb-placeholder');
    if (hasSource) {
      media.classList.add('yb-photo__open');
      media.type = 'button';
      media.setAttribute('aria-label', `查看照片：${photo.title}`);
      media.setAttribute('aria-haspopup', 'dialog');
      media.dataset.empty = '照片加载中';
      const image = create('img');
      const thumb = text(photo.thumb) || previewUrl(photo.src,840);
      const film = text(photo.thumb) || previewUrl(photo.src);
      image.dataset.film = film;
      image.dataset.original = photo.src;
      image.loading = 'lazy';
      image.decoding = 'async';
      image.fetchPriority = 'low';
      if (!text(photo.thumb) && thumb !== photo.src) {
        const wide = Boolean(layout.lead || (layout.solo && !portrait));
        image.sizes = wide
          ? 'auto, (max-width: 960px) 92vw, 1260px'
          : 'auto, (max-width: 960px) 92vw, (max-width: 1320px) 46vw, 620px';
        // Keep 2000px downloads for the viewer, even on high-DPI displays.
        image.srcset = film + ' 400w, ' + thumb + ' 840w' +
          (compact ? '' : ', ' + previewUrl(photo.src,1400) + ' 1400w');
      }
      if (photo.exif?.width > 0 && photo.exif?.height > 0) {
        media.style.aspectRatio = `${photo.exif.width} / ${photo.exif.height}`;
      }
      image.alt = text(photo.alt) || photo.title;
      image.addEventListener('load', () => { delete media.dataset.empty; }, { once: true });
      let tryingThumb = Boolean(thumb && thumb !== photo.src);
      image.addEventListener('error', () => {
        if (tryingThumb) {
          tryingThumb = false;
          image.removeAttribute('srcset');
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
        thumbnails.replaceChildren();
        showPhoto();
        dialog.showModal();
        syncThumbnails();
      });
    } else {
      media.dataset.empty = '待补照片';
      media.setAttribute('aria-hidden', 'true');
    }

    const info = create('div', 'yb-photo__info');

    const caption = create('figcaption', 'yb-photo__caption');
    const counter = create('span', 'yb-photo__number', numbered(index + 1));
    counter.setAttribute('aria-hidden', 'true');
    const heading = create('div', 'yb-photo__heading');
    heading.append(create('strong', '', photo.title));
    if (text(photo.location)) heading.append(create('span', 'yb-photo__place', photo.location));
    if (!hasSource) heading.append(create('span', 'yb-photo__place', '尚未上传'));
    caption.append(counter, heading);
    info.append(caption);

    const values = metadata?.entries(photo, true) || [];
    const value = (key) => values.find((item) => item.key === key);
    const gear = ['camera', 'lens'].map(value).filter(Boolean);
    const specs = ['focal', 'aperture', 'shutter', 'iso'].map(value).filter(Boolean);
    if (gear.length || specs.length) {
      const block = create('div', 'yb-photo__meta');
      if (gear.length) {
        const list = create('dl', 'yb-photo__gear');
        for (const item of gear) {
          const row = create('div', 'yb-photo__gear-row');
          row.append(create('dt', 'yb-photo__label', item.label), create('dd', '', item.value));
          list.append(row);
        }
        block.append(list);
      }
      if (specs.length) {
        const list = create('dl', 'yb-photo__specs');
        for (const item of specs) {
          const cell = create('div', 'yb-photo__spec');
          cell.append(create('dt', 'yb-photo__label', item.label), create('dd', '', item.value));
          list.append(cell);
        }
        block.append(list);
      }
      info.append(block);
    }

    if (text(photo.note)) info.append(create('p', 'yb-photo__note', text(photo.note)));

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
      info.append(row);
    }

    figure.append(media, info);
    return figure;
  }

  if (!chapters.length) return;

  function photoAspect({ exif }) {
    return exif?.width > 0 && exif?.height > 0 ? exif.width / exif.height : 1.5;
  }

  const content = document.createDocumentFragment();
  const totalLabel = numbered(chapters.length);
  let spreadCount = 0;

  chapters.forEach((chapter, chapterIndex) => {
    const section = create('article', 'yb-chapter');
    const storyLength = chapter.storyLines.join('').length;
    if (display.layout !== 'stack' && chapter.photos.length === 1 && storyLength <= 340) {
      section.classList.add('yb-chapter--spread');
      if (spreadCount++ % 2) section.classList.add('yb-chapter--reverse');
      if (isPortrait(chapter.photos[0])) section.classList.add('yb-chapter--upright');
    } else if (storyLength > 420) {
      section.classList.add('yb-chapter--essay');
    }
    const chapterTitle = text(chapter.title) || '未命名章节';
    section.id = chapter.anchor;
    section.tabIndex = -1;
    if ([...chapterTitle].length >= 10) section.classList.add('yb-chapter--long-title');

    const header = create('header', 'yb-chapter__head');
    const label = create('div', 'yb-chapter__rail');
    const date = create(chapter.dateKey ? 'time' : 'span', 'yb-chapter__date', text(chapter.date) || '待定');
    if (chapter.dateKey) date.dateTime = chapter.dateKey;
    label.append(date);
    if (text(chapter.kicker)) label.append(create('p', 'yb-chapter__kicker', text(chapter.kicker)));
    label.append(create('p', 'yb-chapter__count', `${numbered(chapterIndex + 1)} / ${totalLabel}`));

    const intro = create('div', 'yb-chapter__intro');
    const titleWrap = create('div', 'yb-chapter__title');
    const heading = create('h3', '', chapterTitle);
    heading.id = `heading-${chapter.anchor}`;
    section.setAttribute('aria-labelledby', heading.id);
    if (text(chapter.archiveNote)) titleWrap.append(create('p', 'yb-chapter__archive', text(chapter.archiveNote)));
    titleWrap.append(heading);
    intro.append(titleWrap);
    if (chapter.storyLines.length) {
      const prose = create('div', 'yb-chapter__prose');
      for (const line of chapter.storyLines) prose.append(create('p', 'yb-chapter__story', line));
      intro.append(prose);
    }
    header.append(label, intro);
    section.append(header);

    const photos = chapter.photos.map((photo, index) => ({ ...photo, src: text(photo.src), title: text(photo.title) || `照片 ${numbered(index + 1)}` }));
    if (photos.length) {
      const solo = photos.length === 1;
      const lead = photos.length > 2 && photos.length % 2 === 1;
      const gallery = create('div', 'yb-chapter__gallery' + (solo ? ' yb-chapter__gallery--solo' : lead ? ' yb-chapter__gallery--feature' : ' yb-chapter__gallery--pair'));
      const viewable = photos.filter((photo) => photo.src);
      photos.forEach((photo, index) => {
        // Give adjacent portrait and landscape prints the same displayed height.
        const first = lead && index === 0;
        let share;
        if (!solo && !first) {
          const pairIndex = index - (lead ? 1 : 0);
          const partner = photos[index + (pairIndex % 2 ? -1 : 1)];
          const aspect = photoAspect(photo);
          share = Math.min(.73, Math.max(.27, aspect / (aspect + photoAspect(partner))));
        }
        gallery.append(renderPhoto(photo, viewable, index, { lead: first, solo, share }));
      });
      section.append(gallery);
    } else {
      section.append(create('p', 'yb-note yb-chapter__empty', '这一章尚未收录照片。'));
    }
    content.append(section);
  });
  output.replaceChildren(content);

  // A quiet chapter index on the right; it disappears on narrow screens.
  if (display.pager !== 'off' && chapters.length > 1) {
    const pager = create('nav', 'yb-pager');
    pager.style.setProperty('--chapter-count', chapters.length);
    pager.setAttribute('aria-label', '章节快速导航');
    const pagerLinks = chapters.map((chapter) => {
      const link = create('a');
      link.href = `#${chapter.anchor}`;
      link.setAttribute('aria-label', `${text(chapter.date)} ${text(chapter.title) || '未命名章节'}`.trim());
      const label = create('span', '', text(chapter.date));
      const first = chapter.photos.find(p => text(p.src));
      if (first) {
        // Do not pull the full archive into a navigation-only preview.
        const preview = create('img');
        preview.alt = '';
        preview.decoding = 'async';
        const load = () => {
          if (!preview.hasAttribute('src')) smallImage(preview, text(first.thumb) || first.src);
        };
        link.addEventListener('pointerenter', load, { once: true });
        link.addEventListener('focus', load, { once: true });
        label.prepend(preview);
      }
      link.append(label);
      pager.append(link);
      return link;
    });
    document.body.append(pager);
    if ('IntersectionObserver' in window) {
      const activeObserver = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const active = chapters.findIndex((chapter) => chapter.anchor === entry.target.id);
          pagerLinks.forEach((link, index) => {
            const on = index === active;
            link.classList.toggle('is-active', on);
            if (on) link.setAttribute('aria-current', 'location');
            else link.removeAttribute('aria-current');
          });
        }
      }, { rootMargin: '-35% 0px -55% 0px', threshold: 0 });
      chapters.forEach((chapter) => {
        const section = byId(chapter.anchor);
        if (section) activeObserver.observe(section);
      });
    }
  }

  // A deferred script creates the chapter anchors; restore incoming deep links after rendering.
  if (location.hash.startsWith('#chapter-')) byId(location.hash.slice(1))?.scrollIntoView({ behavior: 'instant' });
})();
