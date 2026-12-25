(() => {
  'use strict';
  const pad = n => String(n).padStart(2, '0');
  const clock = document.querySelector('.home-dial time');
  function tick() {
    const now = new Date();
    clock.dateTime = now.toISOString();
    clock.textContent = now.getFullYear()+'.'+pad(now.getMonth()+1)+'.'+pad(now.getDate())+'  '+pad(now.getHours())+':'+pad(now.getMinutes());
    setTimeout(tick, 60050 - Date.now() % 60000);
  }
  if (clock) tick();

  const stack = document.querySelector('.print-deck');
  if (stack) {
    const photos = [...stack.querySelectorAll('figure')];
    const count = stack.querySelector('.print-count');
    let index = 0;
    let inView = false;
    function sharpen() {
      if (!inView || document.documentElement.classList.contains('intro-active') ||
          navigator.connection?.saveData) return;
      const photo = photos[index]?.querySelector('img[data-detail]');
      if (!photo || photo.clientWidth * devicePixelRatio <= 400) return;
      const detail = new Image();
      detail.fetchPriority = 'low';
      detail.onload = () => { photo.src = detail.src; };
      detail.src = photo.dataset.detail;
      delete photo.dataset.detail;
    }
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(([entry]) => {
        inView = entry.isIntersecting;
        sharpen();
      }).observe(stack);
      new MutationObserver(sharpen).observe(document.documentElement,{attributes:true,attributeFilter:['class']});
      window.addEventListener('resize',sharpen,{passive:true});
    }
    function advance(step) {
      index = (index + step + photos.length) % photos.length;
      photos.forEach((photo, i) => {
        const place = (i - index + photos.length) % photos.length;
        photo.dataset.place = place > 1 && place === photos.length - 1 ? -1 : place;
        const image = photo.querySelector('img[data-print]');
        if (image && (place <= 1 || place === photos.length - 1)) {
          image.src = image.dataset.print;
          delete image.dataset.print;
        }
      });
      stack.querySelector('.print-title').textContent = photos[index].dataset.caption;
      sharpen();
      count.textContent = pad(index + 1) + ' / ' + pad(photos.length);
    }
    for (const button of stack.querySelectorAll('[data-step]')) {
      button.addEventListener('click', () => advance(Number(button.dataset.step)));
      button.addEventListener('keydown', e => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          advance(e.key === 'ArrowLeft' ? -1 : 1);
        }
      });
    }
    // A tap still follows the card link. A horizontal swipe changes just the print.
    const album = stack.closest('.proj');
    let touch = null, suppressTap = false;
    album.addEventListener('pointerdown', event => {
      suppressTap = false;
      touch = null;
      if (!count || !event.isPrimary || event.pointerType === 'mouse' || event.target.closest('button')) return;
      const rect = stack.getBoundingClientRect();
      if (event.clientY < rect.bottom && event.clientY > rect.top) touch = event;
    });
    album.addEventListener('pointercancel', () => { touch = null; });
    album.addEventListener('pointerup', event => {
      if (event.pointerId !== touch?.pointerId) return;
      const dx = event.clientX - touch.clientX, dy = event.clientY - touch.clientY;
      touch = null;
      if (Math.abs(dx) < Math.max(34, Math.abs(dy) * 1.5)) return;
      suppressTap = true;
      advance(dx < 0 ? 1 : -1);
    });
    album.addEventListener('click', event => {
      if (suppressTap && event.detail) event.preventDefault();
      suppressTap = false;
    }, true);
  }

  // The panorama is dormant outside the viewport and shares the entrance settings.
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const shore = document.querySelector('.shore');
  if (shore && window.IntersectionObserver) {
    let inView = false, pending = 0, horizontal = 0;
    function updateShore() {
      pending = 0;
      const bounds = shore.getBoundingClientRect();
      const position = (innerHeight - bounds.top) / (innerHeight + bounds.height) - .5;
      const depth = Number(document.body.dataset.depth) / 100;
      shore.style.setProperty('--y', (position * 60 * depth).toFixed(2)+'px');
      shore.style.setProperty('--x', (horizontal * depth * 24).toFixed(2)+'px');
    }
    function request() {
      if (!pending && !shore.classList.contains('sleeping')) pending = requestAnimationFrame(updateShore);
    }
    function refresh() {
      const data = document.body.dataset;
      const moving = inView && !document.hidden && !reduced.matches && data.motion3d !== 'false' && data.effects !== 'false';
      shore.classList.toggle('sleeping', !moving);
      shore.style.setProperty('--period', 100 / Number(data.speed || 90));
      if (!moving) {
        cancelAnimationFrame(pending);
        pending = 0;
        shore.style.removeProperty('--x');
        shore.style.removeProperty('--y');
      }
      request();
    }
    new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      refresh();
    }).observe(shore);
    new MutationObserver(refresh).observe(document.body, {attributes:true,
      attributeFilter:['data-effects','data-motion3d','data-depth','data-speed','data-shore']});
    shore.addEventListener('pointermove', e => {
      horizontal = 1 - 2 * e.clientX / innerWidth;
      request();
    }, {passive:true});
    shore.addEventListener('pointerleave', () => { horizontal = 0; request(); });
    document.addEventListener('visibilitychange', refresh);
    reduced.addEventListener('change', refresh);
    window.addEventListener('scroll', request, {passive:true});
    window.addEventListener('resize', request);
  }

  // A small, illustrative turbine rotor. Axial coordinates run along X.
  // Build one interleaved mesh and turn it as a rigid body in the vertex shader.
  function rotorMesh() {
    const vertices = [];
    let station = null;
    const tau = Math.PI * 2;
    const polar = (x,r,a) => [x,r*Math.cos(a),r*Math.sin(a)];
    const normal = (a,b,c) => {
      const [x,y,z] = b.map((v,i)=>v-a[i]);
      const [u,v,w] = c.map((v,i)=>v-a[i]);
      const n=[y*w-z*v,z*u-x*w,x*v-y*u];
      const m=Math.hypot(...n)||1;
      return n.map(value=>value/m);
    };
    function face(a,b,c,d,finish) {
      const n=normal(a,b,c);
      // Blades, hubs and collars stay rigid. Stretch only the central shaft.
      for (const p of [a,b,c,a,c,d]) vertices.push(...p,...n,finish,station ?? Math.sign(p[0]) * 2.1);
    }
    function lathe(profile, segments=72) {
      for (let i=1; i<profile.length; i++) {
        const [x0,r0]=profile[i-1], [x,r,finish=0]=profile[i];
        for (let j=0; j<segments; j++) {
          const a=j*tau/segments, b=(j+1)*tau/segments;
          face(polar(x0,r0,a),polar(x,r,a),polar(x,r,b),polar(x0,r0,b),finish);
        }
      }
    }
    function collar(x,len,r,finish=0) {
      const e=Math.min(len*.2,.026);
      lathe([[x,.12],[x,r-e,finish],[x+e,r,finish],[x+len-e,r,finish],[x+len,r-e,finish],[x+len,.12,finish]]);
    }
    lathe([[-2.98,.001],[-2.98,.16],[-2.96,.19],[-2.68,.19],[-2.64,.24],[-2.42,.24],
      [-2.35,.32],[2.28,.32],[2.42,.21],[2.93,.21],[2.99,.17],[2.99,.001]]);
    for (const sign of [-1,1]) {
      const edge=sign===1?2.32:-2.5;
      collar(edge,.18,.4,2);
      collar(edge+.035,.105,.409,1);
      collar(sign===1?2.68:-2.78,.09,.28,1);
      for (let i=0;i<7;i++) collar(sign===1?2.51+i*.018:-2.66+i*.018,.009,.248,2);
    }
    for(let i=0;i<12;i++) {
      const a=i*tau/12;
      for(let j=0;j<6;j++) {
        const bolt=(x,k)=>[x,.31*Math.cos(a)+.028*Math.cos(k*tau/6),.31*Math.sin(a)+.028*Math.sin(k*tau/6)];
        face(bolt(-2.5,j),bolt(-2.523,j),bolt(-2.523,j+1),bolt(-2.5,j+1),0);
        face(bolt(-2.523,j),bolt(-2.523,j+1),[-2.523,.31*Math.cos(a),.31*Math.sin(a)],bolt(-2.523,j),1);
      }
    }
    // Tapered stages, with camber and increasing twist toward each blade tip.
    const radii=[1.17,1.035,.92,.82,.74,.68,.64,.61];
    radii.forEach((tip,i)=>{
      station = (i - 3.5) * .52;
      const x=-1.96+i*.54, hub=.525-i*.013, count=36+i*2;
      collar(x-.155,.31,hub);
      collar(x-.174,.05,hub-.012,1);
      collar(x+.16,.11,hub-.074,2);
      collar(x+.2,.035,hub-.06,1);
      for(let blade=0;blade<count;blade++) {
        const base=blade*tau/count;
        function point(t,f,back=0) {
          const r=hub-.018+t*(tip-hub+.018);
          const angle=base+.206*t*t+(f-.5)*(.12+.065*t)+.042*Math.sin(f*Math.PI)+back*.016;
          return polar(x+(f-.5)*(.30-.12*t)+.078*t, r,angle);
        }
        for (let k=0;k<4;k++) {
          const a=k/4,b=(k+1)/4;
          for (let j=0;j<3;j++) {
            const u=j/3,v=(j+1)/3;
            face(point(a,u),point(a,v),point(b,v),point(b,u),0);
            face(point(a,u,1),point(b,u,1),point(b,v,1),point(a,v,1),0);
          }
          for (const f of [0,1]) face(point(a,f),point(b,f),point(b,f,1),point(a,f,1),3);
          face(point(1,a),point(1,b),point(1,b,1),point(1,a,1),i===0?1:3);
        }
      }
    });
    return new Float32Array(vertices);
  }

  function renderer(canvas) {
    const gl=canvas.getContext('webgl',{alpha:true,antialias:true,powerPreference:'low-power'});
    if (!gl) return;
    const program=gl.createProgram();
    function shader(type,source) {
      const s=gl.createShader(type);
      gl.shaderSource(s,source);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s,gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(program,s);
      gl.deleteShader(s);
    }
    shader(gl.VERTEX_SHADER,`
      attribute vec3 pos, norm;
      attribute float metal, station;
      uniform float spread;
      uniform vec4 view;
      varying vec3 n, point;
      varying float material;
      mat2 turn(float a) {return mat2(cos(a),sin(a),-sin(a),cos(a));}
      vec3 orient(vec3 p) {
        p.yz=turn(view.x)*p.yz;
        p.xz=turn(view.y)*p.xz;
        p.xy=turn(view.z)*p.xy;
        return p;
      }
      void main(){
        point=orient(pos+vec3(station*spread,0.,0.)); n=orient(norm); material=metal;
        float depth=1.-point.z*mix(.082,.04,spread);
        float size=min(.313/(1.+.82*spread),.81/(view.w*1.32));
        vec2 coord=point.xy*vec2(size,size*view.w)+vec2(mix(.112,.035,spread),.125);
        gl_Position=vec4(coord,-point.z*.18,depth);
      }`);
    shader(gl.FRAGMENT_SHADER,`
      precision highp float;
      varying vec3 n, point;
      varying float material;
      void main(){
        vec3 N=normalize(n);
        vec3 V=normalize(vec3(0.,0.,12.)-point);
        if(dot(N,V)<0.)N=-N;
        vec3 R=reflect(-V,N);
        float key=max(0.,dot(N,normalize(vec3(-.45,.86,.38))));
        float strip=pow(max(0.,1.-abs(R.y-.63)),9.)+.48*pow(max(0.,1.-abs(R.y+.54)),16.);
        float band=pow(max(0.,1.-abs(R.x+.48)),24.);
        float rim=pow(max(0.,1.-abs(dot(V,N))),3.);
        vec3 tint=vec3(.65,.77,.87);
        if(material>.5) tint=vec3(1.,.57,.21);
        if(material>1.5) tint=vec3(.26,.34,.43);
        if(material>2.5) tint=vec3(.98,.99,1.);
        vec3 c=tint*(.19+key*.66+strip*1.28+band*.65)+rim*vec3(.29,.51,.58);
        c+=vec3(.3,.18,.08)*max(0.,-R.y-.5);
        c*=.91+.09*smoothstep(-.7,.55,point.y);
        gl_FragColor=vec4(c,1.);
      }`);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const vertices=rotorMesh();
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER,vertices,gl.STATIC_DRAW);
    for(const [name,size,offset] of [['pos',3,0],['norm',3,12],['metal',1,24],['station',1,28]]) {
      const location=gl.getAttribLocation(program,name);
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location,size,gl.FLOAT,false,32,offset);
    }
    gl.enable(gl.DEPTH_TEST);
    const view=gl.getUniformLocation(program,'view');
    const separation=gl.getUniformLocation(program,'spread');
    return function draw(rotation,yaw,pitch,spread) {
      gl.viewport(0,0,canvas.width,canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      gl.uniform4f(view,rotation,yaw,pitch,canvas.width/canvas.height);
      gl.uniform1f(separation,spread);
      gl.drawArrays(gl.TRIANGLES,0,vertices.length/8);
    };
  }

  const stage = document.querySelector('.machine');
  if (!stage || !window.ResizeObserver || !window.IntersectionObserver) return;
  const canvas = stage.querySelector('canvas');
  const poster = stage.querySelector('img');
  const controls = stage.querySelector('.media-actions');
  const toggle = controls.querySelector('.machine-view');
  const play = controls.querySelector('.machine-play');
  const split = controls.querySelector('.machine-split');
  let opened = false, spread = 0, from = 0, began = 0;
  let draw, broken = false, visible = false, paused = false, full = false;
  let frame = 0, previous = 0, rotation = 0, pitch = 0, yaw = 0, x = 0, y = 0;
  const enabled = () => !broken && !reduced.matches && document.body.dataset.motion3d !== 'false';

  function paint() {
    const scale = Math.min(1.75, Math.max(1.25, window.devicePixelRatio || 1));
    const w = Math.round(stage.clientWidth * scale), h = Math.round(stage.clientHeight * scale);
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    draw(rotation, -.56 + yaw * (1 - .65 * spread) + .34 * spread, .165 + pitch - .1 * spread, spread);
  }

  function animate(now) {
    frame = 0;
    if (!paused || spread !== Number(opened)) frame = requestAnimationFrame(animate);
    if (now - previous < 1000/30 - 1) return;
    const progress = Math.max(0,Math.min(1,(now - began) / 300));
    spread = progress === 1 ? Number(opened) : from + (Number(opened) - from) * progress * progress * (3 - 2 * progress);
    const rpm = Number(document.body.dataset.rpm || 3);
    if (!paused) rotation += Math.min(65, now - previous) * rpm * Math.PI / 30000;
    previous = now;
    if (!paused) {
      yaw += (x - yaw) * .15;
      pitch += (y - pitch) * .15;
    }
    paint();
  }

  function sync() {
    cancelAnimationFrame(frame);
    frame = 0;
    const onScreen = visible && !document.hidden && !document.documentElement.classList.contains('intro-active');
    if (enabled() && onScreen && !draw) {
      try { draw = renderer(canvas); }
      catch (error) { console.warn('Rotor preview', error); }
      broken = !draw;
    }
    const available = enabled() && !!draw;
    const model = available && !full;
    controls.hidden = !available;
    canvas.hidden = play.hidden = split.hidden = !model;
    split.textContent = opened ? '合拢' : '展开';
    split.setAttribute('aria-label', opened ? '合拢转子各级' : '展开转子各级');
    split.setAttribute('aria-pressed', String(opened));
    poster.hidden = model;
    toggle.textContent = full ? '查看转子' : '查看整机';
    play.setAttribute('aria-label', paused ? '继续旋转' : '暂停旋转');
    play.querySelector('path').setAttribute('d', paused ? 'M7 4l12 8-12 8Z' : 'M9 6v12M15 6v12');
    if (!model || !onScreen) return;
    paint();
    previous = performance.now();
    if (!paused || spread !== Number(opened)) frame = requestAnimationFrame(animate);
  }

  const card = stage.closest('.proj');
  card.addEventListener('pointermove', e => {
    if (!frame || e.pointerType === 'touch') return;
    const rect = card.getBoundingClientRect();
    x = ((e.clientX - rect.left) / rect.width - .5) * .43;
    y = (.5 - (e.clientY - rect.top) / rect.height) * .18;
  }, {passive:true});
  card.addEventListener('pointerleave', () => { x = y = 0; });
  toggle.addEventListener('click', () => { full = !full; sync(); });
  play.addEventListener('click', () => { paused = !paused; sync(); });
  split.addEventListener('click', () => {
    opened = !opened;
    from = spread;
    began = performance.now();
    sync();
  });
  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault();
    broken = true;
    draw = null;
    sync();
  });
  canvas.addEventListener('webglcontextrestored', () => { broken = false; sync(); });
  reduced.addEventListener('change', sync);
  document.addEventListener('visibilitychange', sync);
  const preferences = new MutationObserver(sync);
  preferences.observe(document.body, {attributes:true, attributeFilter:['data-motion3d']});
  preferences.observe(document.documentElement, {attributes:true, attributeFilter:['class']});
  new ResizeObserver(sync).observe(stage);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    sync();
  }).observe(stage);
})();
