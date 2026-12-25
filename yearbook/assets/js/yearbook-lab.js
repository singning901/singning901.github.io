(() => {
  'use strict';

  // Shared motion preferences and visibility for the cover, reel and prints.
  const body = document.querySelector('body.yb');
  const cover = document.getElementById('cover-media');
  const scene = cover?.querySelector('picture');
  const toggle = document.getElementById('motion-toggle');
  if (!body || !toggle) return;
  const display = window.YEARBOOK?.meta?.display || {};
  body.dataset.ybDevelop = display.develop === 'off' ? 'off' : 'on';
  body.dataset.ybLift = display.lift === 'off' ? 'off' : 'on';

  const head = document.querySelector('.yb-head');
  function syncHeader() { head?.classList.toggle('is-scrolled', scrollY > 48); }
  addEventListener('scroll', syncHeader, { passive: true });
  addEventListener('resize', syncHeader, { passive: true });
  addEventListener('pageshow', syncHeader);
  syncHeader();

  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const fine = matchMedia('(hover: hover) and (pointer: fine)');
  const key = 'liubai-yearbook-motion';
  function motionPreference() {
    const fallback = window.YEARBOOK?.meta?.display?.motion;
    try { return (localStorage.getItem(key) ?? fallback) !== 'off'; } catch { return fallback !== 'off'; }
  }
  let requested = motionPreference();
  const canObserve = 'IntersectionObserver' in window;
  let coverVisible = !canObserve;
  let frame = 0;
  let pending = null;
  const tilted = new Set();
  const revealing = new Set();
  let coverExposed = false;
  let coverWatcher;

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
    if (!event.pseudoElement) finishReveal(event.target);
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
      element.style.removeProperty('--lab-glare-x');
    }
    tilted.clear();
  }
  function sync() {
    const on = enabled();
    body.dataset.ybMotion = on ? 'on' : 'off';
    body.dataset.ybVisible = String(!document.hidden);
    body.dataset.ybRunning = String(on && !document.hidden && coverVisible);
    body.classList.toggle('is-on-cover', canObserve && coverVisible);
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
    requested = motionPreference();
    sync();
  });
  document.addEventListener('visibilitychange', sync);
  addEventListener('pageshow', sync);
  reduce.addEventListener('change', sync);
  fine.addEventListener('change', sync);

  if (cover && canObserve) {
    const observer = new IntersectionObserver(([entry]) => {
      coverVisible = entry.isIntersecting;
      sync();
    });
    observer.observe(cover);
  }

  function bindTilt(element, isCover = false) {
    const target = isCover ? scene : element;
    if (!target) return;
    const xKey = isCover ? '--lab-tilt-x' : '--lab-photo-x';
    const yKey = isCover ? '--lab-tilt-y' : '--lab-photo-y';
    const scale = isCover ? .85 : element.closest('.yb-photo--lead, .yb-photo--solo') ? 1.75 : 3.5;
    element.addEventListener('pointermove', (event) => {
      if (!enabled() || document.hidden || !fine.matches || event.pointerType === 'touch') return;
      const rect = element.getBoundingClientRect();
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
        if (point.target !== scene) point.target.style.setProperty('--lab-glare-x', `${(point.y * 9).toFixed(1)}%`);
        pending = null;
      });
    }, { passive: true });
    element.addEventListener('pointerleave', () => {
      if (pending?.target === target) pending = null;
      target.style.removeProperty(xKey);
      target.style.removeProperty(yKey);
      target.style.removeProperty('--lab-glare-x');
      tilted.delete(target);
    });
  }
  if (cover) bindTilt(cover.parentElement, true);
  document.querySelectorAll('.yb-photo__open').forEach(element => bindTilt(element));
  // The archive renders synchronously before this deferred script. Nothing is hidden
  // while waiting for the observer, including when following a chapter deep link.
  if (canObserve) {
    const entrance = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entrance.unobserve(entry.target);
        reveal(entry.target);
      }
    }, { rootMargin: '-60px 0px -8% 0px', threshold: 0.05 });
    document.querySelectorAll('.yb-chapter__head, .yb-photo, .yb-stats, .yb-colophon__mast').forEach(element => entrance.observe(element));
  }
  if (cover?.hasAttribute('data-empty')) {
    coverWatcher = new MutationObserver(developCover);
    coverWatcher.observe(cover, { attributes: true, attributeFilter: ['data-empty'] });
  }
  sync();
  if (!location.hash) document.querySelectorAll('.yb-cover__mast > *').forEach(reveal);
})();
