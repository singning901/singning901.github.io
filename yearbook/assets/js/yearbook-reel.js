(() => {
  'use strict';

  const reel = document.querySelector('.yb-reel');
  if (!reel) return;
  // Reuse the archive's ordering, resolved anchors and thumbnail fallback.
  const entries = [...document.querySelectorAll('.yb-chapter')].flatMap(section => {
    const image = section.querySelector('.yb-photo__open img');
    if (!image) return [];
    return [{
      id: section.id, image,
      date: section.querySelector('.yb-chapter__date').textContent,
      title: section.querySelector('h3').textContent
    }];
  });
  if (entries.length < 2) return;

  const stage = reel.querySelector('.yb-reel__strip');
  const canvas = stage.querySelector('canvas');
  const still = stage.querySelector('img');
  const link = reel.querySelector('a');
  const [prev, next] = reel.querySelectorAll('button');
  const cover = reel.closest('.yb-cover');
  const body = document.body;
  const count = entries.length;
  const scale = reel.querySelector('.yb-reel__scale');
  for (let i = 0; i < count; i++) scale.append(document.createElement('i'));
  const wrap = n => (n % count + count) % count;
  const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
  const year = document.querySelector('#prologue-start').dateTime.slice(0, 4);

  // One pitch is one 35 mm frame. The rear of the strip curls behind the
  // foreground. Sample by arc length so every perforation stays equally spaced.
  function ribbon() {
    const knots = [
      [4.6, -.86, -3.1], [3, -1.08, -2.8], [1.5, -1.17, -2.36],
      [.18, -1.03, -1.95], [-.88, -.62, -1.48], [-1.32, -.02, -.82],
      [-1.09, .23, -.28], [-.58, .18, -.04], [0, 0, 0],
      [.58, -.19, -.13], [1.15, -.28, -.53], [1.79, -.18, -.92],
      [2.64, .29, -1.12], [4, .58, -1.24]
    ];
    const points = [];
    let length = 0, origin = 0;
    for (let i = 1; i < knots.length - 2; i++) {
      const [a, b, c, d] = knots.slice(i - 1, i + 3);
      for (let k = 0; k < 40; k++) {
        const t = k / 40;
        const point = b.map((v, j) => {
          const start = (c[j] - a[j]) / 2, end = (d[j] - v) / 2;
          return v + t * (1 - t) * ((1 - t) * start - t * end) + t * t * (3 - 2 * t) * (c[j] - v);
        });
        if (points.length) length += Math.hypot(...point.map((v, j) => v - points.at(-1).p[j]));
        if (b[0] === 0 && k === 0) origin = length;
        points.push({ p: point, s: length });
      }
    }
    const vertices = [], distances = [];
    for (let i = 1; i < points.length - 1; i++) {
      const { p, s } = points[i];
      const tangent = points[i + 1].p.map((v, j) => v - points[i - 1].p[j]);
      const [x, y, z] = tangent.map(v => v / Math.hypot(...tangent));
      const h = Math.hypot(x, z);
      const tilt = y * (.52 + .48 * Math.abs(x));
      const across = [-tilt * x / h, Math.sqrt(1 - tilt * tilt), -tilt * z / h];
      distances.push(s - origin);
      for (const edge of [-1, 1]) {
        vertices.push(...p.map((v, j) => v + edge * .444 * across[j]), s - origin, edge, -z / h, x / h);
      }
    }
    return { vertices: new Float32Array(vertices), distances };
  }

  // The negative and markings share one texture, including transparent teeth.
  function filmStock() {
    const stock = document.createElement('canvas');
    stock.width = stock.height = stage.clientWidth * devicePixelRatio > 1350 ? 1024 : 512;
    const ctx = stock.getContext('2d');
    ctx.scale(stock.width / 1024, stock.height / 1024);
    ctx.imageSmoothingQuality = 'high';
    const ink = '#f2bc72';
    return (entry, number, photo) => {
      ctx.fillStyle = '#171619';
      ctx.fillRect(0, 0, 1024, 1024);
      for (const y of [0, 1021, 109, 913]) {
        ctx.fillStyle = y === 0 || y === 1021 ? '#907b60' : '#563d29';
        ctx.fillRect(0, y, 1024, 2);
      }
      ctx.save();
      ctx.beginPath();
      for (const y of [38, 928]) {
        for (let x = 40; x < 1024; x += 128) ctx.roundRect(x, y, 48, 58, 8);
      }
      ctx.strokeStyle = '#584d44';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.clip();
      ctx.clearRect(0, 0, 1024, 1024);
      ctx.restore();
      ctx.fillStyle = ink;
      ctx.font = 'bold 24px monospace';
      const n = String(number + 1).padStart(2, '0');
      ctx.fillText('S I N G N I N G   •   ' + year, 156, 27);
      ctx.fillText(n + ' A', 690, 28);
      ctx.fillText('▶  ' + n, 112, 1009);
      ctx.fillText(entry.date, 550, 1009);
      ctx.fillText('35 mm', 890, 1009);
      for (let x = 276; x < 464; x += 8) ctx.fillRect(x, 989, 2 + (x % 7) / 2, 20);
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(27, 144, 970, 736, 9);
      ctx.clip();
      if (photo) {
        const w = photo.naturalWidth, h = photo.naturalHeight;
        const zoom = Math.max(970 / w, 654 / h);
        const sw = 970 / zoom, sh = 654 / zoom;
        ctx.drawImage(photo, (w - sw) / 2, (h - sh) / 2, sw, sh, 27, 144, 970, 736);
      } else {
        ctx.fillStyle = '#223041';
        ctx.fillRect(27, 144, 970, 736);
        ctx.fillStyle = ink;
        ctx.font = '52px Georgia';
        ctx.fillText(entry.date, 60, 820);
      }
      ctx.restore();
      return stock;
    };
  }

  function createRenderer(gl, redraw) {
    const program = gl.createProgram();
    function shader(type, source) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, source);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(sh));
      gl.attachShader(program, sh);
      gl.deleteShader(sh);
    }
    shader(gl.VERTEX_SHADER, `
      attribute vec3 pos;
      attribute vec2 uv, normal;
      uniform vec2 scale, turn;
      uniform float time, shift, retreat, tension;
      varying vec2 st;
      varying vec3 surface;
      void main() {
        float s = uv.x;
        vec3 p = pos;
        // Tension travels along the film as the sprocket advances a frame.
        float wave = tension * cos(s * 1.6 + time * 1.8);
        p.z += wave * (.25 + .12 * uv.y);
        p.y -= .085 * wave;
        float enter = pow(max(0., 1. - time / 1.3), 3.);
        float yaw = turn.x * .155 + sin(time * .62) * .05 + enter * .38;
        float pitch = turn.y * .095 + sin(time * .84) * .035 - retreat * .42 + enter * .33;
        float roll = sin(time * .71 + s * .59) * .052 + turn.x * .04 - enter * .23 + wave * .12;
        p.xz = mat2(cos(yaw), -sin(yaw), sin(yaw), cos(yaw)) * p.xz;
        p.yz = mat2(cos(pitch), sin(pitch), -sin(pitch), cos(pitch)) * p.yz;
        p.xy = mat2(cos(roll), sin(roll), -sin(roll), cos(roll)) * p.xy;
        p.y += sin(time * .93 + .4 * s) * .05 + retreat * .24;
        p.x += enter * 1.15;
        p.z -= retreat * 1.8 + enter * 1.6;
        float w = 1. - p.z * .24;
        vec2 origin = vec2(.09, -.19);
        gl_Position = vec4(p.xy * scale + origin * w, 0., w);
        st = vec2(s - shift + .5, uv.y * .5 + .5);
        surface = vec3(s, p.z, normal.x * cos(yaw) + normal.y * sin(yaw));
      }`);
    shader(gl.FRAGMENT_SHADER, `
      precision highp float;
      uniform sampler2D film;
      uniform float time, pick, tension;
      varying vec2 st;
      varying vec3 surface;
      void main() {
        if (st.x < 0. || st.x >= 1.) discard;
        vec4 texel = texture2D(film, st);
        if (texel.a < .02) discard;
        float s = surface.x, z = surface.y, nx = surface.z;
        float fade = smoothstep(-5.48, -4.25, s) * (1. - smoothstep(2.06, 2.49, s));
        if (pick > 0.) {
          if (fade < .24) discard;
          gl_FragColor = vec4(pick, 0., 0., 1.);
          return;
        }
        float front = smoothstep(-1.9, -.1, z);
        float light = (.43 + .57 * front) * (1. - .32 * smoothstep(.65, 1., abs(nx)));
        float reflection = nx + sin(time * .8) * .14 + st.y * .18;
        float glint = exp(-90. * pow(abs(reflection + .36), 2.));
        float sheen = exp(-12. * pow(abs(reflection - .82), 2.));
        vec3 rgb = texel.rgb * light + vec3(.86, .92, 1.) * (glint * .24 + sheen * .15);
        float sweep = s + st.y * .28 - time * 3.4 + 2.65;
        rgb += vec3(1., .90, .74) * .19 * exp(-12. * sweep * sweep);
        float gleam = s + st.y * .52 + sin(time*1.8);
        rgb += vec3(1., .86, .66) * tension * .26 * exp(-9. * gleam * gleam);
        rgb += vec3(.075, .112, .16) * (1. - front);
        gl_FragColor = vec4(rgb, texel.a * fade);
      }`);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const mesh = ribbon();
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
    for (const [name, size, offset] of [['pos', 3, 0], ['uv', 2, 3], ['normal', 2, 5]]) {
      const index = gl.getAttribLocation(program, name);
      gl.enableVertexAttribArray(index);
      gl.vertexAttribPointer(index, size, gl.FLOAT, false, 28, 4 * offset);
    }
    const uniform = name => gl.getUniformLocation(program, name);
    const scale = uniform('scale'), turn = uniform('turn'), time = uniform('time');
    const shift = uniform('shift'), retreat = uniform('retreat'), pick = uniform('pick');
    const tension = uniform('tension');
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    const paint = filmStock();
    const cache = new Map();
    function texture(index) {
      if (cache.has(index)) return cache.get(index);
      const entry = entries[index];
      const tex = gl.createTexture();
      cache.set(index, tex);
      function upload(photo) {
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, paint(entry, index, photo));
        gl.generateMipmap(gl.TEXTURE_2D);
      }
      upload(null);
      // Keep cross-origin images in the normal gallery, never taint the atlas.
      if (new URL(entry.image.src).origin === location.origin) {
        const photo = new Image();
        photo.decoding = 'async';
        photo.fetchPriority = index === wrap(target) ? 'auto' : 'low';
        photo.onload = () => {
          if (cache.get(index) !== tex || gl.isContextLost()) return;
          upload(photo);
          redraw();
        };
        photo.onerror = () => {
          photo.onerror = null;
          const fallback = new URL(entry.image.dataset.original, location.href);
          if (fallback.origin === location.origin && fallback.href !== photo.src) photo.src = fallback.href;
        };
        photo.src = entry.image.dataset.film || entry.image.src;
      }
      return tex;
    }
    function render(position, seconds, x, y, scroll, size, flex, picking = false) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(scale, 2 * size / canvas.width, -2 * size / canvas.height);
      gl.uniform2f(turn, x, y);
      gl.uniform1f(time, seconds);
      gl.uniform1f(retreat, scroll);
      gl.uniform1f(tension, flex);
      // Draw back to front. Keep GPU memory bounded even for a long archive.
      const used = new Set();
      const { distances } = mesh;
      for (let i = Math.round(position - 5.48); i <= Math.round(position + 2.49); i++) {
        const offset = i - position;
        const start = Math.max(0, distances.findIndex(s => s >= offset - .5) - 1);
        const end = distances.findIndex(s => s > offset + .5);
        const index = wrap(i);
        used.add(index);
        gl.bindTexture(gl.TEXTURE_2D, texture(index));
        gl.uniform1f(pick, picking ? (i - Math.round(position) + 8) / 255 : 0);
        gl.uniform1f(shift, offset);
        gl.drawArrays(gl.TRIANGLE_STRIP, 2 * start, 2 * ((end === -1 ? distances.length : end + 1) - start));
      }
      for (const [index, tex] of cache) {
        if (used.has(index)) continue;
        gl.deleteTexture(tex);
        cache.delete(index);
      }
    }
    // On a tap, render frame IDs into just the touched pixel. The same mesh
    // handles occlusion, curled edges and transparent holes, even mid-turn.
    render.hit = (event, args) => {
      const bounds = canvas.getBoundingClientRect();
      const px = Math.floor((event.clientX - bounds.left) * canvas.width / bounds.width);
      const py = Math.floor((bounds.bottom - event.clientY) * canvas.height / bounds.height);
      const pixel = new Uint8Array(4);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(px, py, 1, 1);
      render(...args, true);
      gl.readPixels(px, py, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      gl.disable(gl.SCISSOR_TEST);
      render(...args);
      return pixel[0] ? Math.round(args[0]) + pixel[0] - 8 : null;
    };
    return render;
  }

  const display = window.YEARBOOK?.meta?.display || {};
  const speed = display.speed === 'slow' ? .6 : display.speed === 'fast' ? 1.5 : 1;
  const interval = display.advance === 'slow' ? 12000 : 7000;
  let automatic = display.advance !== 'off';
  let idle = 0, duration = 285;
  // Keep a visitor's chosen chapter in place once they use the controls.
  function manual() {
    automatic = false;
    link.setAttribute('aria-live', 'polite');
  }
  reel.addEventListener('focusin', manual);
  reel.addEventListener('pointerdown', manual);
  let target = Math.max(0, entries.findIndex(e => e.id === 'chapter-' + (display.start ?? reel.dataset.start)));
  let position = target, start = target, started = 0;
  let draw, size = 0, ratio = 1, frame = 0, last = 0;
  let seconds = !location.hash && body.dataset.ybMotion === 'on' ? 0 : 2;
  let aimX = 0, aimY = 0, x = 0, y = 0;
  let drag = null, pose;
  let visible = false;
  const active = () => visible && body.dataset.ybRunning === 'true';
  function request() {
    if (!frame && visible && draw && !document.hidden) frame = requestAnimationFrame(tick);
  }
  function tick(now) {
    frame = 0;
    if (!visible) return;
    const moving = active();
    const dt = Math.min(64, Math.max(0, now - last));
    const follow = 1 - Math.exp(-dt / 75);
    const turning = Math.abs(aimX - x) + Math.abs(aimY - y) > .005;
    if (moving && !drag && !turning && position === target && dt < 30) {
      request();
      return;
    }
    last = now;
    if (moving) seconds += dt * speed / 1000;
    else seconds = Math.max(seconds, 2);
    x = moving ? x + (aimX - x) * follow : 0;
    y = moving ? y + (aimY - y) * follow : 0;
    const scroll = moving ? clamp(scrollY / cover.offsetHeight, 0, 1) : 0;
    if (moving && automatic && !drag && scroll < .3 && !reel.matches(':hover, :focus-within')) {
      idle += dt;
      if (idle >= interval) {
        idle = 0;
        select(target + 1, true);
      }
    } else idle = 0;
    let flex = 0;
    if (!drag) {
      const t = moving ? clamp((now - started) / duration, 0, 1) : 1;
      const mix = duration > 300 ? t*t*(3-2*t) : 1-(1-t)**3;
      position = start + (target - start) * mix;
      flex = Math.sin(Math.PI*t) * Math.min(1,Math.abs(target-start));
    }
    pose = [position, seconds, x, y, scroll, size * ratio, flex];
    draw(...pose);
    if (moving) request();
  }

  function describe() {
    const entry = entries[wrap(target)];
    scale.querySelector('.is-current')?.classList.remove('is-current');
    scale.children[wrap(target)].classList.add('is-current');
    link.href = '#' + entry.id;
    link.querySelector('.yb-reel__date').textContent = entry.date;
    link.querySelector('.yb-reel__title').textContent = entry.title;
    if (!draw) {
      still.onerror = () => { still.onerror = null; still.src = entry.image.dataset.original; };
      still.src = entry.image.currentSrc || entry.image.src;
    }
  }
  function select(value, auto = false) {
    if (!auto) manual();
    else link.setAttribute('aria-live','off');
    duration = auto ? 970 : 285;
    start = position;
    target = value;
    started = performance.now();
    if (!active()) position = target;
    describe();
    request();
  }
  function resize() {
    const width = stage.clientWidth, height = stage.clientHeight;
    ratio = Math.min(2, Math.max(1.35, window.devicePixelRatio), 1800 / width);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    size = Math.min(width * .367, height * .504);
    request();
  }
  function init() {
    try {
      const gl = display.reel !== 'flat' && !navigator.connection?.saveData && canvas.getContext('webgl', {
        alpha: true, depth: false, antialias: true, powerPreference: 'low-power'
      });
      if (gl && CanvasRenderingContext2D.prototype.roundRect) draw = createRenderer(gl, request);
    } catch (error) {
      console.warn('胶片使用静态模式', error);
    }
    reel.classList.toggle('is-3d', Boolean(draw));
    describe();
    resize();
  }
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    cancelAnimationFrame(frame);
    frame = 0;
    draw = null;
    reel.classList.remove('is-3d');
    describe();
  });
  canvas.addEventListener('webglcontextrestored', init);
  prev.addEventListener('click', () => select(target - 1));
  next.addEventListener('click', () => select(target + 1));
  // Close the iris over the native fragment jump instead of smooth-scrolling
  // past (and loading) every photograph on the way to a late chapter.
  link.addEventListener('click', event => {
    if (!active() || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    if (document.querySelector('.yb-iris')) return;
    const destination = link.hash;
    const iris = document.createElement('div');
    iris.className = 'yb-iris';
    iris.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 8; i++) {
      const blade = document.createElement('i');
      blade.style.setProperty('--blade', i);
      iris.append(blade);
    }
    body.append(iris);
    // Also finish the navigation if the animation is cancelled or unavailable.
    function jump() {
      clearTimeout(fallback);
      iris.firstChild.removeEventListener('animationiteration', jump);
      location.hash = destination;
      setTimeout(() => iris.remove(), 165);
    }
    const fallback = setTimeout(jump, 200);
    iris.firstChild.addEventListener('animationiteration', jump);
  });
  reel.addEventListener('keydown', event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    select(target + (event.key === 'ArrowLeft' ? -1 : 1));
  });
  cover.addEventListener('pointermove', event => {
    if (event.pointerType === 'touch' || !active()) return;
    const rect = cover.getBoundingClientRect();
    aimX = (event.clientX - rect.left) * 2 / rect.width - 1;
    aimY = (event.clientY - rect.top) * 2 / rect.height - 1;
  }, { passive: true });
  cover.addEventListener('pointerleave', () => { aimX = aimY = 0; });

  stage.addEventListener('pointerdown', event => {
    if (drag || event.button !== 0 || !event.isPrimary) return;
    stage.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, from: position, x: event.clientX, moved: false };
  });
  stage.addEventListener('pointermove', event => {
    if (event.pointerId !== drag?.id) return;
    const dx = drag.x - event.clientX;
    if (Math.abs(dx) > 6) drag.moved = true;
    if (!drag.moved || !active() || !draw) return;
    position = drag.from + dx / size;
    request();
  });
  function release(event) {
    if (event.pointerId !== drag?.id) return;
    const { moved, from, x } = drag;
    drag = null;
    if (event.type !== 'pointerup') { select(target); return; }
    if (!moved) {
      const hit = draw && pose ? draw.hit(event, pose) : target;
      if (hit !== null) { select(hit); link.click(); }
      return;
    }
    const delta = (x - event.clientX) / size;
    select(Math.abs(delta) < .12 ? target : Math.round(from) + Math.sign(delta) * Math.max(1, Math.round(Math.abs(delta))));
  }
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) stage.addEventListener(name, release);
  new MutationObserver(request).observe(body, { attributes: true, attributeFilter: ['data-yb-running', 'data-yb-motion'] });
  if ('ResizeObserver' in window) new ResizeObserver(resize).observe(stage);
  else addEventListener('resize', resize);
  reel.hidden = false;
  if ('IntersectionObserver' in window) {
    let initialized = false;
    const watcher = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (!visible) return;
      if (!initialized) { initialized = true; init(); }
      else request();
    });
    watcher.observe(reel);
  } else {
    visible = true;
    init();
  }
})();
