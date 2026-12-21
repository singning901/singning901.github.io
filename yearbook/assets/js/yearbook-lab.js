(() => {
  'use strict';

  // A small native-CSS3D island; the archive and photographs work without it.
  const body = document.querySelector('body.yb');
  const cover = document.getElementById('cover-media');
  const scene = cover?.querySelector('.yb-lab-scene');
  const toggle = document.getElementById('motion-toggle');
  if (!body || !toggle) return;

  const head = document.querySelector('.yb-head');
  function syncHeader() { head?.classList.toggle('is-scrolled', scrollY > 48); }
  addEventListener('scroll', syncHeader, { passive: true });
  addEventListener('resize', syncHeader, { passive: true });
  addEventListener('pageshow', syncHeader);
  syncHeader();

  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const fine = matchMedia('(hover: hover) and (pointer: fine)');
  const key = 'liubai-yearbook-motion';
  let requested = true;
  let coverVisible = !('IntersectionObserver' in window);
  let frame = 0;
  let pending = null;
  const tilted = new Set();
  const bound = new WeakSet();
  const visible = new WeakMap();
  const revealing = new Set();
  let coverExposed = false;
  let coverWatcher;
  try { requested = localStorage.getItem(key) !== 'off'; } catch {}

  function enabled() { return requested && !reduce.matches; }
  function reveal(element) {
    if (!element || !enabled() || document.hidden) return;
    revealing.add(element);
    element.setAttribute('data-yb-reveal', '');
  }
  function finishReveal(element) {
    if (revealing.delete(element)) element.removeAttribute('data-yb-reveal');
  }
  body.addEventListener('animationend', (event) => {
    if (!event.pseudoElement || event.animationName === 'lab-calibrate') finishReveal(event.target);
  });
  function developCover() {
    if (!cover || !coverVisible || coverExposed || cover.hasAttribute('data-empty')) return;
    coverExposed = true;
    coverWatcher?.disconnect();
    reveal(cover.querySelector('picture'));
  }
  function resetTilts() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    pending = null;
    scene?.style.removeProperty('--lab-tilt-x');
    scene?.style.removeProperty('--lab-tilt-y');
    for (const element of tilted) {
      element.style.removeProperty('--lab-photo-x');
      element.style.removeProperty('--lab-photo-y');
    }
    tilted.clear();
  }
  function sync() {
    const on = enabled();
    body.dataset.ybMotion = on ? 'on' : 'off';
    body.dataset.ybVisible = String(!document.hidden);
    body.dataset.ybRunning = String(on && !document.hidden && coverVisible);
    toggle.setAttribute('aria-pressed', String(on));
    toggle.querySelector('.yb-motion__state').textContent = on ? '开' : '关';
    toggle.disabled = reduce.matches;
    toggle.title = reduce.matches ? '系统已开启减少动态效果，页面保持静止' : on ? '关闭动态效果' : '开启动效';
    toggle.setAttribute('aria-label', reduce.matches ? '动态效果（系统已开启减少动态效果）' : on ? '关闭动态效果' : '开启动效');
    if (!on || document.hidden) revealing.forEach(finishReveal);
    if (!on || document.hidden || !fine.matches) resetTilts();
    if (on && !document.hidden) developCover();
  }
  toggle.hidden = false;
  toggle.addEventListener('click', () => {
    requested = !requested;
    try { localStorage.setItem(key, requested ? 'on' : 'off'); } catch {}
    sync();
  });
  addEventListener('storage', (event) => {
    if (event.key !== key && event.key !== null) return;
    try { requested = localStorage.getItem(key) !== 'off'; } catch {}
    sync();
  });
  document.addEventListener('visibilitychange', sync);
  addEventListener('pageshow', sync);
  reduce.addEventListener('change', sync);
  fine.addEventListener('change', sync);

  const observer = 'IntersectionObserver' in window ? new IntersectionObserver((entries) => {
    for (const entry of entries) {
      visible.set(entry.target, entry.isIntersecting);
      if (entry.target === cover) {
        coverVisible = entry.isIntersecting;
        if (!coverVisible) {
          scene?.style.removeProperty('--lab-tilt-x');
          scene?.style.removeProperty('--lab-tilt-y');
        }
        sync();
      }
    }
  }, { threshold: 0.05 }) : null;

  function bindTilt(element, isCover = false) {
    if (bound.has(element)) return;
    bound.add(element);
    visible.set(element, true);
    observer?.observe(element);
    const target = isCover ? scene : element;
    if (!target) return;
    const xKey = isCover ? '--lab-tilt-x' : '--lab-photo-x';
    const yKey = isCover ? '--lab-tilt-y' : '--lab-photo-y';
    element.addEventListener('pointermove', (event) => {
      if (!enabled() || document.hidden || !fine.matches || event.pointerType === 'touch' || !visible.get(element)) return;
      const rect = element.getBoundingClientRect();
      const scale = isCover ? 9 : 0.8;
      pending = {
        target, xKey, yKey,
        x: Math.max(-1, Math.min(1, (event.clientY - rect.top) / rect.height * 2 - 1)) * -scale,
        y: Math.max(-1, Math.min(1, (event.clientX - rect.left) / rect.width * 2 - 1)) * scale
      };
      tilted.add(target);
      if (!frame) frame = requestAnimationFrame(() => {
        frame = 0;
        if (!pending || !enabled() || document.hidden) return;
        const point = pending;
        point.target.style.setProperty(point.xKey, `${point.x.toFixed(2)}deg`);
        point.target.style.setProperty(point.yKey, `${point.y.toFixed(2)}deg`);
        pending = null;
      });
    }, { passive: true });
    element.addEventListener('pointerleave', () => {
      if (pending?.target === target) pending = null;
      target.style.removeProperty(xKey);
      target.style.removeProperty(yKey);
      tilted.delete(target);
    });
  }
  if (cover) bindTilt(cover, true);
  function bindPhotos() {
    document.querySelectorAll('.yb-photo__open').forEach((element) => bindTilt(element));
  }
  bindPhotos();
  // The archive renders synchronously before this deferred script. Nothing is hidden
  // while waiting for the observer, including when following a chapter deep link.
  if ('IntersectionObserver' in window) {
    const entrance = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entrance.unobserve(entry.target);
        reveal(entry.target);
      }
    }, { rootMargin: '-60px 0px -8% 0px', threshold: 0.05 });
    document.querySelectorAll('.yb-chapter__head, .yb-photo').forEach((element) => entrance.observe(element));
  }
  if (cover?.hasAttribute('data-empty')) {
    coverWatcher = new MutationObserver(developCover);
    coverWatcher.observe(cover, { attributes: true, attributeFilter: ['data-empty'] });
  }
  sync();
  if (!location.hash) document.querySelectorAll('.yb-cover__mast > *').forEach(reveal);
})();
