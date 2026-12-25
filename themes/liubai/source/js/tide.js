(() => {
  'use strict';
  const root = document.documentElement;
  const body = document.body;
  const data = body.dataset;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const gate = document.querySelector('.gateway');
  const greeting = document.getElementById('intro-greet');
  const labels = { dawn:'GOOD MORNING · 晨', day:'GOOD DAY · 昼', dusk:'GOOD EVENING · 暮', night:'GOOD NIGHT · 夜' };
  const moving = () => data.effects !== 'false' && !reduced.matches && !document.hidden && gate?.isConnected;
  let x = 0, y = 0, aimX = 0, aimY = 0, frame = 0;

  function update() {
    frame = 0;
    if (!moving()) return;
    x += (aimX - x) * .09;
    y += (aimY - y) * .09;
    const travel = Math.min(innerWidth * .03, 34) * (Number(data.depth) / 100);
    gate.style.setProperty('--x', (x * travel).toFixed(2) + 'px');
    gate.style.setProperty('--y', (Math.min(14, travel) * y).toFixed(2) + 'px');
    gate.style.setProperty('--turn', (x * travel * .07).toFixed(3) + 'deg');
    gate.style.setProperty('--pitch', (-y * travel * .05).toFixed(3) + 'deg');
    if (Math.abs(aimX - x) + Math.abs(aimY - y) > .002) request();
  }
  function request() {
    if (!frame && moving()) frame = requestAnimationFrame(update);
  }
  function refresh() {
    if (!gate?.isConnected) return;
    if (greeting) greeting.textContent = labels[root.dataset.daypart];
    gate.style.setProperty('--period', 100 / Math.max(10, Number(data.speed)));
    if (!moving()) {
      gate.style.removeProperty('--x');
      gate.style.removeProperty('--y');
      gate.style.removeProperty('--turn');
      gate.style.removeProperty('--pitch');
    }
    gate.classList.toggle('sleeping', document.hidden);
    request();
  }
  if (gate) {
    gate.addEventListener('pointermove', event => {
      if (!moving()) return;
      aimX = 1 - (event.clientX / innerWidth) * 2;
      aimY = 1 - (event.clientY / innerHeight) * 2;
      request();
    }, {passive:true});
    gate.addEventListener('pointerleave', () => { aimX = aimY = 0; request(); });
    gate.querySelector('[data-scene-mode]').addEventListener('click', () => {
      const mode = document.querySelector('#mode-toggle');
      mode.dataset.mode = root.dataset.daypart === 'night' ? 'auto' : 'day';
      mode.click();
    });
    const observer = new MutationObserver(() => {
      if (gate.isConnected) return refresh();
      observer.disconnect();
      document.removeEventListener('visibilitychange', refresh);
      reduced.removeEventListener('change', refresh);
    });
    observer.observe(root, {attributes:true, attributeFilter:['class','data-daypart']});
    document.addEventListener('visibilitychange', refresh);
    reduced.addEventListener('change', refresh);
    refresh();
  }

  // Only the local editor can send unsaved visual preferences into its preview frame.
  if (parent === window || !['localhost','127.0.0.1'].includes(location.hostname)) return;
  window.addEventListener('message', event => {
    if (event.source !== parent || !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(event.origin)) return;
    const settings = event.data?.tide;
    if (!settings) return;
    for (const key of ['depth','effects','birds','boat','accent','projects','shortcuts','tilt','transition','speed','mark','motion3d','rpm','shore']) data[key] = settings[key];
    body.style.setProperty('--sun', Number(settings.sun_size)/100);
    body.style.setProperty('--mark-scale', Number(settings.mark_size)/100);
    for (const model of document.querySelectorAll('.miniature')) {
      model.hidden = !settings.models || !settings['model_' + model.dataset.zone];
    }
    data.modelLines = settings.model_lines;
    data.modelMotion = settings.model_motion;
    data.modelFollow = settings.model_follow;
    data.modelOrbit = settings.model_orbit;
    body.style.setProperty('--model-scale', Number(settings.model_size)/100);
    body.style.setProperty('--model-alpha', Number(settings.model_opacity)/100);
    body.style.setProperty('--model-time', (100/Number(settings.model_speed))+'s');
    refresh();
    const target = settings.target === 'projects' ? 'archive' : settings.target;
    // scrollIntoView would also scroll the parent page and hide the editor controls.
    const section = target === 'shore' ? document.querySelector('.shore') : document.getElementById(target);
    if (section && ['archive','lab','links','journal','shore'].includes(target)) {
      const rect = section.getBoundingClientRect();
      const offset = target === 'shore' ? (innerHeight - rect.height) / 2 : parseFloat(getComputedStyle(section).scrollMarginTop) || 0;
      window.scrollTo({top:scrollY + rect.top - offset,behavior:'instant'});
    }
  });
})();
