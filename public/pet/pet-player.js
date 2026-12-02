(() => {
  'use strict';
  const base = new URL('.', document.currentScript.src);
  const atlasURL = file => new URL(file, base).href;
  const cfg = window.PeacePetActions;
  const ids = cfg.groups.flatMap(group => group.ids);
  const openEyes = new Set([0, 1, 14, 15]);
  const eyeSpecs = [
    { scx: 144.2, scy: 72.4, srx: 5.4, sry: 2.55, icx: 145.0, icy: 72.3, irx: 3.4, iry: 3.0, tilt: -.08 },
    { scx: 172.2, scy: 68.4, srx: 5.8, sry: 2.50, icx: 172.0, icy: 68.3, irx: 3.5, iry: 2.95, tilt: -.08 },
  ];
  function timeline(ms) {
    let sum = 0;
    const ends = ms.map(v => (sum += v));
    return { length: sum, start: i => i ? ends[i - 1] : 0, end: i => ends[i],
      frame: time => { const i = ends.findIndex(v => time < v); return i < 0 ? ends.length - 1 : i; } };
  }
  function mount(canvas, announce = () => {}) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('当前浏览器无法绘制动画。');
    const { width, height, columns } = cfg;
    canvas.width = width; canvas.height = height;
    const lines = Object.fromEntries(ids.map(id => [id, timeline(cfg[id].durations)]));
    const cache = new Map(), pending = new Map();
    let active = 'idle', wanted = null, held = false, dead = false, loadingGesture = false;
    let clockIdle = 0, clockAction = 0, previous = 0, raf = 0, paused = null, state = '';
    let lastFrame = -1, lastBlink = -1, lastX = 0, lastY = 0, x = 0, y = 0, tx = 0, ty = 0;
    const gripSpec = cfg.drag.grip;
    const skirtSpec = gripSpec && gripSpec.skirt;
    let grip = null, basis = null, hemAtlas = null, loadingBasis = null, workCanvas = null, work = null, irisCanvas = null, irisCtx = null;
    const clamp = n => Math.min(1, Math.max(0, n));
    function smooth(n) { n = clamp(n); return n * n * (3 - 2 * n); }
    function loadRigImage(file, expectedWidth, expectedHeight) {
      return new Promise((resolve, reject) => {
        const image = new Image();
        image.decoding = 'async';
        image.onerror = () => reject(Error('托起素材未载入'));
        image.onload = async () => {
          try {
            if (image.decode) await image.decode();
            if (image.naturalWidth !== expectedWidth || image.naturalHeight !== expectedHeight) throw Error('托起素材尺寸不符');
            resolve(image);
          } catch (err) { reject(err); }
        };
        image.src = atlasURL(file);
      });
    }
    function ensureBasis() {
      if (!gripSpec || basis) return Promise.resolve(basis);
      if (loadingBasis) return loadingBasis;
      const upper = loadRigImage(gripSpec.atlas, width*columns, height*Math.ceil(gripSpec.steps/columns));
      const skirt = skirtSpec && loadRigImage(skirtSpec.atlas, skirtSpec.rect[2]*skirtSpec.columns,
        skirtSpec.rect[3]*Math.ceil(skirtSpec.steps/skirtSpec.columns));
      loadingBasis = Promise.all([upper, skirt]).then(([poses, hem]) => {
        if (!dead) { basis = poses; hemAtlas = hem; }
        return poses;
      }).finally(() => { loadingBasis = null; });
      return loadingBasis;
    }
    function sampleLift(elapsed, duration, from, to, velocityAtStart) {
      const u = clamp(elapsed / duration), u2 = u * u, u3 = u2 * u;
      const q = clamp((2*u3 - 3*u2 + 1)*from + (-2*u3 + 3*u2)*to + (u3 - 2*u2 + u)*duration*velocityAtStart);
      const velocity = u === 1 || q <= 0 || q >= 1 ? 0 :
        ((6*u2 - 6*u)*(from - to) / duration + (3*u2 - 4*u + 1)*velocityAtStart);
      return { q, v: velocity, done: u === 1 };
    }
    function gripSample(now) {
      const g = grip, elapsed = Math.max(0, now - g.start);
      const body = sampleLift(elapsed, g.duration, g.from, g.to, g.v);
      const cloth = sampleLift(elapsed, g.clothDuration, g.clothFrom, g.to, g.clothV);
      return { q: body.q, v: body.v, cloth: cloth.q, clothV: cloth.v,
        phase: g.phase + elapsed / gripSpec.period, done: body.done && cloth.done };
    }
    function retarget(now, pose, to) {
      const full = to ? gripSpec.rise : gripSpec.fall;
      const duration = Math.max(75, full * Math.sqrt(Math.abs(to - pose.q)));
      const clothFrom = pose.cloth === undefined ? pose.q : pose.cloth;
      const clothFull = !to && skirtSpec ? skirtSpec.fall : full;
      grip = { start: now, from: pose.q, to, v: pose.v || 0, phase: pose.phase, duration,
        clothFrom, clothV: pose.clothV || 0, clothDuration: Math.max(75, clothFull * Math.sqrt(Math.abs(to-clothFrom))) };
      lastFrame = -1;
    }
    function initialGrip(now) {
      retarget(now, { q: 0, v: 0, phase: -gripSpec.rise / gripSpec.period }, 1);
    }
    function sampledPlayback(now) {
      const i = lines.drag.frame(Math.max(0, now - clockAction));
      const h = cfg.drag.hold, last = cfg.drag.durations.length - 1;
      if (i < h.from) {
        const u = i / (h.from - 1);
        const velocity = 6*u*(1-u)/gripSpec.rise;
        return { q: smooth(u), v: velocity, cloth: smooth(u), clothV: velocity, phase: (u - 1) * gripSpec.rise / gripSpec.period };
      }
      if (i <= h.through) return { q: 1, cloth: 1, phase: (i - h.from) / (h.through - h.from + 1) };
      const u = (i - h.through - 1) / (last - h.through - 1);
      const tail = skirtSpec ? skirtSpec.fall : gripSpec.fall;
      const body = clamp(u * tail / gripSpec.fall);
      return { q: 1-smooth(body), v: -6*body*(1-body)/gripSpec.fall,
        cloth: 1-smooth(u), clothV: -6*u*(1-u)/tail, phase: u * tail / gripSpec.period };
    }
    function gripFrame(state) {
      const h = cfg.drag.hold, count = h.through - h.from + 1;
      if (grip.to === 1 && state.q >= .9999) return h.from + Math.floor(((state.phase % 1 + 1) % 1) * count);
      if (grip.to === 1) return Math.round(state.q * (h.from - 1));
      const n = cfg.drag.durations.length;
      return h.through + 1 + Math.round((1-state.cloth) * (n - h.through - 2));
    }
    function paintHem(index, weight) {
      const [x,y,w,h] = skirtSpec.rect;
      work.globalAlpha = weight;
      work.drawImage(hemAtlas, (index%skirtSpec.columns)*w, Math.floor(index/skirtSpec.columns)*h, w,h, x,y,w,h);
    }
    function drawGrip(state) {
      if (!workCanvas) {
        workCanvas = document.createElement('canvas');
        workCanvas.width = width; workCanvas.height = height; work = workCanvas.getContext('2d');
      }
      const q = state.q, n = Math.round(q * (gripSpec.steps - 1));
      const sx = n % columns * width, sy = Math.floor(n / columns) * height;
      const phase = 2 * Math.PI * state.phase, env = smooth(q);
      const angle = gripSpec.degrees * Math.PI / 180 * Math.sin(phase) * env;
      work.clearRect(0, 0, width, height);
      if (hemAtlas) {
        const top = skirtSpec.rect[1], bottom = top+skirtSpec.rect[3];
        work.drawImage(basis, sx,sy,width,top, 0,0,width,top);
        work.drawImage(basis, sx,sy+bottom,width,height-bottom, 0,bottom,width,height-bottom);
        const sway = -state.cloth*Math.sin(phase-skirtSpec.delay);
        const place = clamp((sway+1)/2)*(skirtSpec.steps-1), left = Math.floor(place), mix = place-left;
        work.save();
        paintHem(left,1-mix);
        if (mix>0) {
          work.globalCompositeOperation = 'lighter';
          paintHem(left+1,mix);
        }
        work.restore();
      } else {
        const hem = gripSpec.hem, lag = gripSpec.lag * Math.sin(phase-gripSpec.delay) * env;
        work.drawImage(basis,sx,sy,width,hem, 0,0,width,hem);
        for (let y=hem; y<height; y+=4) {
          const h=Math.min(4,height-y), dx=lag*smooth((y+(h-1)/2-hem)/gripSpec.drape);
          work.drawImage(basis,sx,sy+y,width,h, dx,y,width,h);
        }
      }
      const [px, py] = gripSpec.pivot;
      ctx.clearRect(0, 0, width, height); ctx.save();
      ctx.translate(px, py - gripSpec.lift * q); ctx.rotate(angle); ctx.translate(-px, -py);
      ctx.drawImage(workCanvas, 0, 0); ctx.restore();
      const frame = gripFrame(state); lastFrame = frame;
      canvas.dataset.frame = String(frame); canvas.dataset.ready = 'true';
    }

    function signal(value) {
      canvas.dataset.action = active;
      const key = [value, active, wanted].join('/');
      if (state !== key && !dead) { state = key; announce(value, active, wanted); }
    }
    function prune() {
      for (const id of cache.keys()) {
        if (cache.size <= 5) break;
        if (id !== active && id !== wanted && id !== 'idle') cache.delete(id);
      }
    }
    function load(id) {
      if (cache.has(id)) {
        const cached = cache.get(id); cache.delete(id); cache.set(id, cached); return Promise.resolve(cached);
      }
      if (pending.has(id)) return pending.get(id);
      const promise = new Promise((resolve, reject) => {
        const img = new Image(); img.decoding = 'async';
        img.onerror = () => reject(new Error(cfg[id].atlas));
        img.onload = async () => {
          try {
            if (img.decode) await img.decode();
            if (img.naturalWidth !== width * columns || img.naturalHeight !== height * Math.ceil(cfg[id].durations.length / columns)) throw Error('图集尺寸不一致');
            if (id === 'drag' && gripSpec) await ensureBasis().catch(() => null);
            if (!dead) { cache.set(id, img); prune(); }
            resolve(img);
          } catch (e) { reject(e); }
        };
        img.src = atlasURL(cfg[id].atlas);
      }).finally(() => pending.delete(id));
      pending.set(id, promise);
      return promise;
    }
    function schedule() {
      if (!dead && !document.hidden && cache.has('idle') && !raf) raf = requestAnimationFrame(step);
    }
    async function loadWanted() {
      if (dead || loadingGesture) return;
      loadingGesture = true;
      try {
        while (!dead && wanted && !(wanted === 'drag' && held && basis) && !cache.has(wanted)) {
          const id = wanted;
          try { await load(id); }
          catch { if (wanted === id) { wanted = null; held = false; signal('error'); } }
        }
      } finally {
        loadingGesture = false;
        schedule();
      }
    }
    function play(id) {
      if (dead || !ids.includes(id)) return false;
      if (held) releaseDrag();
      if (id === 'idle') {
        wanted = null;
        if (active !== 'idle') {
          active = 'idle'; grip = null; lastFrame = -1;
          clockIdle = performance.now();
          signal('idle');
          schedule();
        }
        return true;
      }
      wanted = id;
      if (!clockIdle) boot();
      signal(!cache.has(wanted) ? 'waiting' : active);
      loadWanted(); schedule(); return true;
    }
    function holdDrag() {
      if (dead || held) return;
      held = true;
      if (active === 'drag') {
        wanted = null; const now = performance.now();
        if (basis) retarget(now, grip ? gripSample(now) : sampledPlayback(now), 1);
        schedule();
        return;
      }
      wanted = 'drag';
      if (!clockIdle) boot();
      if (gripSpec) {
        if (!basis) {
          signal('waiting');
          ensureBasis().then(() => { if (!dead) schedule(); }).catch(() => {
            if (held && wanted === 'drag') loadWanted();
          });
        }
        schedule();
      } else {
        signal(!cache.has('drag') ? 'waiting' : active);
        loadWanted(); schedule();
      }
    }
    function releaseDrag() {
      if (!held) return;
      held = false;
      if (active === 'drag' && grip) {
        const now = performance.now(); retarget(now, gripSample(now), 0); schedule();
      } else if (wanted === 'drag') {
        wanted = null; signal(active);
      }
    }
    function draw(frame, blink, eyes) {
      const sx = frame % columns * width, sy = Math.floor(frame / columns) * height;
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(cache.get(active), sx, sy, width, height, 0, 0, width, height);
      if (eyes) {
        const bx = blink % columns * width, by = Math.floor(blink / columns) * height;
        if (active === 'wave' && !openEyes.has(blink)) {
          ctx.clearRect(132, 60, 53, 21);
          ctx.drawImage(cache.get('idle'), bx + 132, by + 60, 53, 21, 132, 60, 53, 21);
        }
        const gazeDist = Math.hypot(x, y);
        if (openEyes.has(blink) && gazeDist > .06) {
          if (!irisCanvas) {
            irisCanvas = document.createElement('canvas');
            irisCanvas.width = 16; irisCanvas.height = 16;
            irisCtx = irisCanvas.getContext('2d');
          }
          const blend = Math.min(1, gazeDist / .45);
          for (const e of eyeSpecs) {
            irisCtx.clearRect(0, 0, 16, 16);
            irisCtx.save();
            irisCtx.beginPath();
            irisCtx.ellipse(8, 8, e.irx, e.iry, 0, 0, Math.PI * 2);
            irisCtx.clip();
            irisCtx.drawImage(cache.get('idle'), bx + e.icx - 8, by + e.icy - 8, 16, 16, 0, 0, 16, 16);
            irisCtx.restore();

            ctx.save();
            ctx.globalAlpha = blend;
            ctx.beginPath();
            ctx.ellipse(e.scx, e.scy, e.srx, e.sry, e.tilt, 0, Math.PI * 2);
            ctx.clip();

            const sclera = ctx.createLinearGradient(0, e.scy - e.sry, 0, e.scy + e.sry);
            sclera.addColorStop(0, '#cdc1b8');
            sclera.addColorStop(.45, '#e8dfd7');
            sclera.addColorStop(1, '#f2eae2');
            ctx.fillStyle = sclera;
            ctx.fillRect(e.scx - e.srx - 2, e.scy - e.sry - 2, e.srx * 2 + 4, e.sry * 2 + 4);

            ctx.drawImage(irisCanvas, e.icx - 8 + x, e.icy - 8 + y);

            const lid = ctx.createLinearGradient(0, e.scy - e.sry, 0, e.scy - e.sry + e.sry * .85);
            lid.addColorStop(0, 'rgba(42, 28, 24, 0.42)');
            lid.addColorStop(1, 'rgba(42, 28, 24, 0)');
            ctx.fillStyle = lid;
            ctx.fillRect(e.scx - e.srx - 2, e.scy - e.sry - 1, e.srx * 2 + 4, e.sry * .95 + 1);
            ctx.restore();
          }
        }
      }
      lastFrame = frame; lastBlink = blink; lastX = x; lastY = y;
      canvas.dataset.frame = String(frame); canvas.dataset.ready = 'true';
    }
    function step(now) {
      raf = 0; if (dead || document.hidden) return;
      const dt = Math.max(0, Math.min(90, now - (previous || now))); previous = now;
      const ease = 1 - Math.exp(-dt / 45);
      x += (tx - x) * ease; y += (ty - y) * ease;
      if (Math.abs(x) < .03 && Math.abs(tx) < .03) x = 0;
      if (Math.abs(y) < .03 && Math.abs(ty) < .03) y = 0;
      let time = Math.max(0, now - clockAction);
      let moving = active === 'drag' && grip ? gripSample(now) : null;
      if (moving) time = grip.to === 0 && moving.done ? lines.drag.length : 0;
      if (active === 'drag' && held && !moving) {
        const tl = lines.drag, h = cfg.drag.hold, from = tl.start(h.from), end = tl.end(h.through);
        if (time >= end) { time = from + (time - end) % (end - from); clockAction = now - time; }
      }
      if (active !== 'idle' && time >= lines[active].length) {
        if (active !== 'wave') clockIdle = now;
        active = 'idle'; grip = null; moving = null; lastFrame = -1; signal(wanted && !cache.has(wanted) ? 'waiting' : 'idle');
      }
      const readyToSwitch = wanted && (wanted === 'drag' && held && basis ? true : cache.has(wanted));
      if (readyToSwitch) {
        if (wanted === 'wave' && active !== 'idle' && active !== 'wave') clockIdle = now;
        active = wanted; wanted = null; time = 0; clockAction = now; grip = null; moving = null; lastFrame = -1;
        if (active === 'drag' && held && basis) { initialGrip(now); moving = gripSample(now); }
        signal(active);
      }
      const blink = lines.idle.frame(Math.max(0, now - clockIdle) % lines.idle.length);
      if (moving) { drawGrip(moving); schedule(); return; }
      const enabled = active === 'idle' || active === 'wave';
      const frame = active === 'idle' ? blink : lines[active].frame(time);
      if (lastFrame !== frame || (enabled && (lastBlink !== blink || (openEyes.has(blink) && (Math.abs(x - lastX) > .02 || Math.abs(y - lastY) > .02))))) draw(frame, blink, enabled);
      schedule();
    }
    function eyesMove(e) {
      if (e.pointerType === 'touch') return;
      const box = canvas.getBoundingClientRect();
      const dx = e.clientX - box.left - box.width * 158 / width;
      const dy = e.clientY - box.top - box.height * 70 / height;
      const dist = Math.hypot(dx, dy);
      if (dist < 4) { tx = 0; ty = 0; return; }
      const strength = Math.min(1, dist / 150);
      const nx = (dx / dist) * strength;
      const ny = (dy / dist) * strength;
      tx = nx < 0 ? nx * 3.3 : nx * 2.4;
      ty = ny < 0 ? ny * 1.0 : ny * .95;
    }
    function center() { tx = 0; ty = 0; }
    function visibility() {
      const now = performance.now();
      if (document.hidden) {
        if (paused === null) paused = now; cancelAnimationFrame(raf); raf = 0;
      } else if (paused !== null) {
        const gap = now - paused; if (clockIdle) clockIdle += gap;
        if (active !== 'idle') clockAction += gap;
        if (grip) grip.start += gap;
        paused = null; previous = now; schedule();
      }
    }
    function boot() {
      load('idle').then(() => {
        if (dead || clockIdle) return;
        clockIdle = performance.now(); if (document.hidden) paused = clockIdle;
        signal(wanted && !cache.has(wanted) ? 'waiting' : 'idle'); schedule();
        const warm = () => {
          if (dead || wanted || loadingGesture) return;
          load('wave').catch(() => {}).finally(() => {
            if (!dead && gripSpec && !basis) ensureBasis().catch(() => {});
          });
        };
        if ('requestIdleCallback' in window) window.requestIdleCallback(warm, { timeout: 750 });
        else setTimeout(warm, 250);
      }).catch(() => signal('error'));
    }
    window.addEventListener('pointermove', eyesMove, { passive: true });
    window.addEventListener('blur', center);
    document.documentElement.addEventListener('pointerleave', center);
    document.addEventListener('visibilitychange', visibility); boot();
    return { play, wave: () => play('wave'), holdDrag, releaseDrag,
      destroy() {
        dead = true; cancelAnimationFrame(raf); cache.clear();
        window.removeEventListener('pointermove', eyesMove);
        window.removeEventListener('blur', center);
        document.documentElement.removeEventListener('pointerleave', center);
        document.removeEventListener('visibilitychange', visibility);
      }
    };
  }
  window.PeacePet = { mount };
})();
