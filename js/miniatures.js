(() => {
  'use strict';
  if (!window.WebGLRenderingContext || !window.IntersectionObserver || !window.ResizeObserver ||
      !window.DecompressionStream || navigator.connection?.saveData) return;

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const body = document.body;
  const data = body.dataset;
  const moving = () => data.motion3d === 'true' && data.modelMotion === 'true' && !reduced.matches;
  const rad = Math.PI / 180;
  const clamp = t => Math.min(1, Math.max(-1, t));

  // See tools/miniatures/bake.py for the orthographic camera, two-sided
  // vertex lighting and the ground shadow. They share one coordinate system.
  function renderer(node, canvas, buffer) {
    const gl = canvas.getContext('webgl', {alpha:true, antialias:true, powerPreference:'low-power'});
    if (!gl) throw Error('WebGL unavailable');
    const [azimuth, elevation, span, cx, cy, mx, my, mz, count] = new Float32Array(buffer, 0, 9);
    const shadow = new Uint8Array(buffer, 36, 256*256);
    const vertices = new Uint8Array(buffer, 36 + shadow.length);
    const trainCount = vertices.length / 8 - count;
    const program = gl.createProgram();
    function attach(type, source) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    attach(gl.VERTEX_SHADER, `
      attribute vec3 pos;
      attribute vec2 light;
      uniform vec3 right, up, offset;
      uniform vec4 view;
      uniform bool ground;
      varying vec2 uv;
      void main(){
        vec3 p = pos / 2048.;
        uv = ground ? p.xy + .5 : light;
        p = ground ? p * view.z : p + offset;
        vec2 xy = vec2(dot(p,right),dot(p,up)) - view.xy;
        float depth = -dot(p,cross(right,up))/view.z;
        gl_Position = vec4(2.*xy*vec2(1.,view.w)/view.z,depth,1.);
      }`);
    attach(gl.FRAGMENT_SHADER, `
      precision mediump float;
      varying vec2 uv;
      uniform sampler2D shade;
      uniform bool ground;
      void main(){
        if (ground) {
          float a = texture2D(shade,uv).r;
          gl_FragColor = vec4(vec3(.10,.11,.14)*a,a);
        } else {
          float t = gl_FrontFacing ? uv.x : uv.y;
          vec3 paper = mix(vec3(.015,.027,.059),vec3(1.,.984,.957),t);
          gl_FragColor = vec4((paper-.5)*1.12+.5,1.);
        }
      }`);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const uniform = key => gl.getUniformLocation(program,key);
    const right = uniform('right'), up = uniform('up'), view = uniform('view');
    const offset = uniform('offset'), ground = uniform('ground');
    gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D,0,gl.LUMINANCE,256,256,0,gl.LUMINANCE,gl.UNSIGNED_BYTE,shadow);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.generateMipmap(gl.TEXTURE_2D);

    const plane = new Int16Array([-1024,-1024,0,0, 1024,-1024,0,0, -1024,1024,0,0, 1024,1024,0,0]);
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, plane.byteLength + vertices.byteLength, gl.STATIC_DRAW);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, plane);
    gl.bufferSubData(gl.ARRAY_BUFFER, plane.byteLength, vertices);
    const pos = gl.getAttribLocation(program,'pos'), light = gl.getAttribLocation(program,'light');
    gl.enableVertexAttribArray(pos);
    gl.enableVertexAttribArray(light);
    gl.vertexAttribPointer(pos,3,gl.SHORT,false,8,0);
    gl.vertexAttribPointer(light,2,gl.UNSIGNED_BYTE,true,8,6);

    return (seconds, turn, pitch) => {
      const a = (azimuth + turn * (trainCount ? 15 : 24)) * rad;
      const b = (elevation + pitch * (trainCount ? 3 : 6)) * rad;
      const c = Math.cos(a), s = Math.sin(a), u = Math.sin(b), v = Math.cos(b);
      const width = span * (1 + Math.abs(turn)*.035);
      gl.viewport(0,0,canvas.width,canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform3f(right,c,-s,0);
      gl.uniform3f(up,s*u,c*u,v);
      gl.uniform4f(view,cx,cy,width,canvas.width/canvas.height);
      gl.disable(gl.DEPTH_TEST);
      gl.uniform1i(ground,1);
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
      gl.enable(gl.DEPTH_TEST);
      gl.uniform1i(ground,0);
      gl.uniform3f(offset,0,0,0);
      gl.drawArrays(gl.TRIANGLES,4,count);
      if (trainCount) {
        gl.uniform3f(offset, -6.48*Math.cos(seconds*Math.PI/10)-.15,-4,.55);
        gl.drawArrays(gl.TRIANGLES,4+count,trainCount);
      }
      // Project the actual position of the antenna or dial onto the HTML leader.
      const x = .5 + (mx*c - my*s - cx) / width;
      const y = .5 - ((mx*s+my*c)*u + mz*v - cy) / width * canvas.width / canvas.height * 1.24;
      node.style.setProperty('--pin-x',(x*100).toFixed(2)+'%');
      node.style.setProperty('--pin-y',(y*100).toFixed(2)+'%');
    };
  }

  async function mesh(url) {
    const res = await fetch(url,{priority:'low'});
    if (!res.ok) throw Error('HTTP ' + res.status);
    return new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  }

  function setup(node) {
    const canvas = node.querySelector('.mini-gl');
    const header = node.closest('.section-head');
    let draw, loading = false, failed = false, visible = false;
    let frame = 0, last = 0, seconds = 0, speed = 1;
    let follow = false, targetX = 0, targetY = 0, x = 0, y = 0, weight = 0;
    const phase = {lab:2.45, journal:3.1}[node.dataset.zone] || 0;
    const active = () => visible && !node.hidden && !document.hidden && moving() &&
      !document.documentElement.classList.contains('intro-active');
    function tick(now) {
      frame = 0;
      if (!draw || !active()) return;
      const dt = Math.min(80,now-last);
      if (dt >= 30 || !last) {
        last = now;
        seconds += dt * speed / 1000;
        const blend = 1 - Math.exp(-dt / 145);
        const tracking = follow && data.modelFollow === 'true';
        weight += (Number(tracking)-weight)*blend;
        x += (targetX-x)*blend;
        y += (targetY-y)*blend;
        const angle = seconds*.63 + phase;
        const amount = (1-weight)*Number(data.modelOrbit)/100;
        draw(seconds, Math.sin(angle)*amount + x*weight*1.5, Math.sin(angle*.71)*amount*.56 + y*weight);
        node.classList.add('is-live');
      }
      frame = requestAnimationFrame(tick);
    }
    function still() {
      cancelAnimationFrame(frame);
      frame = last = 0;
      node.classList.remove('is-live');
      node.style.removeProperty('--pin-x');
      node.style.removeProperty('--pin-y');
    }
    async function sync() {
      if (!active() || failed) { still(); return; }
      speed = 1 / (parseFloat(body.style.getPropertyValue('--model-time')) || 1);
      if (!draw && !loading) {
        loading = true;
        try {
          draw = renderer(node,canvas,await mesh(node.dataset.mesh));
        } catch (error) {
          failed = true;
          console.warn('白模使用静态图',error);
        } finally { loading = false; }
      }
      if (draw && active() && !frame) frame = requestAnimationFrame(tick);
    }
    header.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch' || !active() || data.modelFollow !== 'true') return;
      const r = node.getBoundingClientRect();
      const dx = (e.clientX-r.left)/r.width, dy = (e.clientY-r.top)/r.height;
      follow = dx >= -.08 && dx < 1.08;
      targetX = clamp((dx-.5)*2.5);
      targetY = clamp((.5-dy)*2);
    }, {passive:true});
    header.addEventListener('pointerleave', () => { follow = false; });
    canvas.addEventListener('webglcontextlost', e => {
      e.preventDefault();
      failed = true;
      draw = null;
      still();
    });
    canvas.addEventListener('webglcontextrestored', () => { failed = false; sync(); });
    new ResizeObserver(([entry]) => {
      const {width,height} = entry.contentRect;
      if (!width || !height) return;
      const ratio = Math.min(2.2, Math.max(1.65,devicePixelRatio), 1600/width);
      canvas.width = Math.round(width*ratio);
      canvas.height = Math.round(height*ratio);
    }).observe(canvas);
    new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; sync(); }).observe(node);
    new MutationObserver(sync).observe(body,{attributes:true,attributeFilter:['data-motion3d','data-model-motion','style']});
    new MutationObserver(sync).observe(node,{attributes:true,attributeFilter:['hidden']});
    new MutationObserver(sync).observe(document.documentElement,{attributes:true,attributeFilter:['class']});
    reduced.addEventListener('change',sync);
    document.addEventListener('visibilitychange',sync);
  }
  document.querySelectorAll('.miniature').forEach(setup);
})();
