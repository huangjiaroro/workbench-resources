(() => {
  'use strict';
  const assets = window.PixelStudioWebMAssets;
  const states = new Map();
  const leisure = new Set(['reading', 'coffee', 'noodles']);
  const studioActivities = new Set(['watering', 'window-view', 'cleaning', 'exercise', 'pet-cat']);
  const seated = new Set(['typing', 'seated-idle', 'think', 'sleepy', 'stretch', 'yawn', 'nod']);
  const targetHues = [null, 28, 198, 276, 148, 355];
  let refresh;
  let compositor;
  let bfsVisited;
  let bfsQueue;
  let tick = 0;

  function assetKeyFor(member) {
    return `character-${String((member?.appearance ?? 0) + 1).padStart(2, '0')}`;
  }

  function assetFor(member) {
    return assets[assetKeyFor(member)] ?? Object.values(assets)[0];
  }

  function targetHueFor(member) {
    if (assets[assetKeyFor(member)]) return null;
    const idx = Math.abs(member?.appearance ?? 0) % targetHues.length;
    return targetHues[idx] ?? null;
  }

  function variantsFor(asset, name) {
    const raw = asset?.actions?.[name];
    if (!raw) return [];
    return Array.isArray(raw) ? raw : [raw];
  }

  function hasAction(member, name) {
    return variantsFor(assetFor(member), name).length > 0;
  }

  function duration(member, name) {
    const list = variantsFor(assetFor(member), name);
    return list[0]?.durationSeconds ?? 0;
  }

  function release(clip) {
    clip.released = true;
    clip.video.pause();
    clip.video.removeAttribute('src');
    clip.video.load();
  }

  function remove(id) {
    const state = states.get(id);
    if (!state) return;
    states.delete(id);
    for (const clip of state.clips.values()) release(clip);
  }

  function stateFor(member) {
    const id = member.employee.id;
    const asset = assetFor(member);
    let state = states.get(id);
    if (state && state.asset !== asset) {
      remove(id);
      state = null;
    }
    if (!state) {
      state = {
        asset,
        clips: new Map(),
        variantBySlot: new Map(),
        current: null,
        pending: null,
        used: tick,
        preloaded: false,
      };
      states.set(id, state);
    }
    state.used = tick;
    return state;
  }

  function pickEntry(state, name, advance = false) {
    const list = variantsFor(state.asset, name);
    if (!list.length) return null;
    if (list.length === 1) return list[0];
    let idx = state.variantBySlot.get(name);
    if (idx === undefined) {
      idx = Math.floor(Math.random() * list.length);
    } else if (advance) {
      idx = (idx + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length;
    }
    state.variantBySlot.set(name, idx);
    return list[idx];
  }

  function get(state, name, advance = false, preferReady = false) {
    const list = variantsFor(state.asset, name);
    if (!list.length) return null;
    if (preferReady && list.length > 1) {
      for (const candidate of list) {
        const key = candidate.id ? `${name}:${candidate.id}` : name;
        const cached = state.clips.get(key);
        if (cached?.ready && !cached.failed) {
          cached.used = tick;
          return cached;
        }
      }
    }
    const entry = pickEntry(state, name, advance);
    if (!entry) return null;
    const clipKey = entry.id ? `${name}:${entry.id}` : name;
    const existing = state.clips.get(clipKey);
    if (existing) {
      existing.used = tick;
      return existing;
    }

    const video = document.createElement('video');
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.loop = !!entry.loop;
    const isNativeAlpha = state.asset?.format === 2 || state.asset?.alpha === 'vp9';
    const clip = {
      video,
      name,
      clipKey,
      entry,
      isNativeAlpha,
      ready: false,
      failed: false,
      starting: false,
      released: false,
      used: tick,
    };
    state.clips.set(clipKey, clip);

    video.addEventListener('loadeddata', () => {
      if (clip.released) return;
      if (isNativeAlpha) {
        clip.ready = video.videoWidth > 0 && video.videoHeight > 0;
      } else {
        const [width, height] = state.asset.canvas;
        clip.ready = video.videoWidth === width * 2 && video.videoHeight === height;
      }
      clip.failed = !clip.ready;
      refresh?.();
    }, {once: true});
    video.addEventListener('error', () => {
      if (clip.released) return;
      clip.failed = true;
      clip.ready = false;
      video.pause();
      refresh?.();
    }, {once: true});
    video.src = entry.src;
    return clip;
  }

  function desired(member, time, options) {
    if (options.highFiveSide && member.employee.status !== 'running') {
      return hasAction(member, 'highfive') ? 'highfive' : 'celebrate';
    }
    if (member.path.length) return 'walk';
    if (member.employee.status === 'idle' && member.reaction) return member.reaction.action;
    if (leisure.has(member.activity) || studioActivities.has(member.activity)) return member.activity;
    if (member.activity !== 'home') return 'idle';
    if (member.employee.status === 'waiting_children' && hasAction(member, 'waiting-decision')) {
      return 'waiting-decision';
    }
    if (member.employee.status === 'running') {
      if (!hasAction(member, 'think')) return 'typing';
      const workCycle = (time + (member.seed % 19) * 1.73) % 14;
      return workCycle < 10.5 ? 'typing' : 'think';
    }
    if (member.employee.status !== 'idle') return 'seated-idle';
    const cycle = (time + (member.seed % 17) * 1.27) % 24;
    if (cycle < 12) return 'seated-idle';
    if (cycle < 18) return 'think';
    if (hasAction(member, 'stretch') && cycle < 20) return 'stretch';
    if (hasAction(member, 'yawn') && cycle < 22) return 'yawn';
    return hasAction(member, 'sleepy') ? 'sleepy' : 'seated-idle';
  }

  function next(current, target) {
    if (!current || current === target || /-start$|-end$/.test(current)
      || current === 'stand-up' || current === 'sit-down') return target;
    if (leisure.has(current)) return current + '-end';
    if (leisure.has(target)) return target + '-start';
    if (seated.has(current) && target === 'walk') return 'stand-up';
    if (current === 'walk' && seated.has(target)) return 'sit-down';
    return target;
  }

  function play(clip, restart = false) {
    const {video} = clip;
    if (!clip.ready || clip.failed || clip.starting || !video.paused) return;
    if (restart) video.currentTime = 0;
    clip.starting = true;
    video.play().catch(error => {
      if (error.name !== 'AbortError') clip.failed = true;
    }).finally(() => { clip.starting = false; });
  }

  function ensureCompositor(w, h) {
    if (!compositor) {
      const canvas = document.createElement('canvas');
      compositor = canvas.getContext('2d', {willReadFrequently: true});
    }
    const buffer = compositor.canvas;
    if (buffer.width !== w || buffer.height !== h) {
      buffer.width = w;
      buffer.height = h;
    }
    return buffer;
  }

  function stripBlackBackground(data, w, h) {
    const corners = [0, w - 1, (h - 1) * w, h * w - 1];
    let opaqueDarkCorners = 0;
    for (const c of corners) {
      const p = c * 4;
      if (data[p + 3] >= 250 && data[p] <= 16 && data[p + 1] <= 16 && data[p + 2] <= 16) opaqueDarkCorners++;
    }
    if (opaqueDarkCorners < 3) return false;

    const total = w * h;
    if (!bfsVisited || bfsVisited.length < total) {
      bfsVisited = new Uint8Array(total);
      bfsQueue = new Int32Array(total);
    } else {
      bfsVisited.fill(0, 0, total);
    }

    let head = 0;
    let tail = 0;
    const pushIfBg = (idx) => {
      if (bfsVisited[idx]) return;
      const p = idx * 4;
      if (data[p] <= 16 && data[p + 1] <= 16 && data[p + 2] <= 16) {
        bfsVisited[idx] = 1;
        bfsQueue[tail++] = idx;
      }
    };

    for (let x = 0; x < w; x++) {
      pushIfBg(x);
      pushIfBg((h - 1) * w + x);
    }
    for (let y = 1; y < h - 1; y++) {
      pushIfBg(y * w);
      pushIfBg(y * w + (w - 1));
    }

    while (head < tail) {
      const idx = bfsQueue[head++];
      data[idx * 4 + 3] = 0;
      const x = idx % w;
      const y = (idx - x) / w;
      if (x > 0) pushIfBg(idx - 1);
      if (x + 1 < w) pushIfBg(idx + 1);
      if (y > 0) pushIfBg(idx - w);
      if (y + 1 < h) pushIfBg(idx + w);
    }
    return true;
  }

  function recolorPink(data, targetHue) {
    const shift = targetHue - 340;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 0) continue;
      const r = data[i] / 255;
      const g = data[i + 1] / 255;
      const b = data[i + 2] / 255;
      const max = r > g ? (r > b ? r : b) : (g > b ? g : b);
      const min = r < g ? (r < b ? r : b) : (g < b ? g : b);
      const d = max - min;
      if (d < 0.08) continue;
      const l = (max + min) * 0.5;
      if (l <= 0.1 || l >= 0.94) continue;
      const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (s < 0.18) continue;

      let h;
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
      else if (max === g) h = ((b - r) / d + 2) * 60;
      else h = ((r - g) / d + 4) * 60;

      if (h < 292 && h > 14) continue;
      let nh = (h + shift) % 360;
      if (nh < 0) nh += 360;
      const c = (1 - Math.abs(2 * l - 1)) * s;
      const hp = nh / 60;
      const x = c * (1 - Math.abs((hp % 2) - 1));
      const m = l - c * 0.5;
      let nr = 0, ng = 0, nb = 0;
      if (hp < 1) { nr = c; ng = x; }
      else if (hp < 2) { nr = x; ng = c; }
      else if (hp < 3) { ng = c; nb = x; }
      else if (hp < 4) { ng = x; nb = c; }
      else if (hp < 5) { nr = x; nb = c; }
      else { nr = c; nb = x; }
      data[i] = Math.round((nr + m) * 255);
      data[i + 1] = Math.round((ng + m) * 255);
      data[i + 2] = Math.round((nb + m) * 255);
    }
  }

  function drawFrame(ctx, state, clip, member, x, y, height, options) {
    if (!clip?.ready || clip.failed || clip.video.readyState < 2) return false;
    const mirror = options.highFiveSide === -1 || clip.name === 'walk' && member.vx < -0.1;

    if (clip.isNativeAlpha) {
      const vw = clip.video.videoWidth;
      const vh = clip.video.videoHeight;
      if (!vw || !vh) return false;
      const anchor = clip.entry.anchor ?? state.asset.anchor ?? [0.5, 0.94];
      const ax = anchor[0] <= 1 ? anchor[0] * vw : anchor[0];
      const ay = anchor[1] <= 1 ? anchor[1] * vh : anchor[1];
      const refH = Math.max(vh, state.asset.referenceHeight ?? 352);
      const charH = clip.entry.characterHeight ?? (refH * (clip.entry.characterHeightRatio ?? 0.88));
      const scale = height / charH;
      const targetHue = targetHueFor(member);

      let source = clip.video;
      if (targetHue !== null || clip.strippedAlpha !== false) {
        const buffer = ensureCompositor(vw, vh);
        compositor.clearRect(0, 0, vw, vh);
        compositor.drawImage(clip.video, 0, 0, vw, vh);
        const frame = compositor.getImageData(0, 0, vw, vh);
        const stripped = stripBlackBackground(frame.data, vw, vh);
        clip.strippedAlpha = stripped;
        if (targetHue !== null) recolorPink(frame.data, targetHue);
        if (stripped || targetHue !== null) {
          compositor.putImageData(frame, 0, 0);
          source = buffer;
        }
      }

      ctx.save();
      ctx.translate(x, y - (options.highFiveLift ?? 0) * 0.6);
      if (mirror) ctx.scale(-1, 1);
      ctx.drawImage(source, 0, 0, vw, vh, -ax * scale, -ay * scale, vw * scale, vh * scale);
      ctx.restore();
      return true;
    }

    const [width, frameHeight] = state.asset.canvas;
    if (!compositor) {
      const canvas = document.createElement('canvas');
      compositor = canvas.getContext('2d', {willReadFrequently: true});
    }
    const buffer = compositor.canvas;
    if (buffer.width !== width * 2 || buffer.height !== frameHeight) {
      buffer.width = width * 2;
      buffer.height = frameHeight;
    }

    compositor.drawImage(clip.video, 0, 0);
    const color = compositor.getImageData(0, 0, width, frameHeight);
    const mask = compositor.getImageData(width, 0, width, frameHeight).data;
    for (let i = 0; i < color.data.length; i += 4) color.data[i + 3] = mask[i];
    compositor.putImageData(color, 0, 0);

    const [anchorX, anchorY] = state.asset.anchor;
    const scale = height / state.asset.characterHeight;
    ctx.save();
    ctx.translate(x, y - (options.highFiveLift ?? 0) * 0.6);
    if (mirror) ctx.scale(-1, 1);
    ctx.drawImage(buffer, 0, 0, width, frameHeight, -anchorX * scale, -anchorY * scale, width * scale, frameHeight * scale);
    ctx.restore();
    return true;
  }

  function draw(ctx, member, x, y, height, animated, options, time) {
    if (document.hidden) return false;
    const state = stateFor(member);
    if (state.asset?.format === 2 && !state.preloaded) {
      state.preloaded = true;
      for (const warm of ['seated-idle', 'typing', 'think', 'walk', 'idle']) {
        const list = variantsFor(state.asset, warm);
        const count = Math.min(2, list.length);
        for (let i = 0; i < count; i++) {
          state.variantBySlot.set(warm, i);
          get(state, warm, false, false);
        }
        state.variantBySlot.set(warm, 0);
      }
    }
    if (!animated) {
      state.pending = null;
      const still = state.current ?? get(state, 'seated-idle');
      if (still?.ready) state.current = still;
      return drawFrame(ctx, state, still, member, x, y, height, options);
    }

    const target = desired(member, time, options);
    const moving = Math.hypot(member.vx || 0, member.vy || 0) > 0.01;
    const reaction = member.reaction?.action === target;
    const urgent = member.employee.status !== 'idle' || target === 'highfive' || target === 'celebrate' || moving;
    let current = state.current;
    const finishing = current && !current.video.loop && !current.video.ended
      && !current.failed && state.target === target && !urgent && !reaction && !current.reaction;
    state.target = target;
    if (finishing) {
      play(current);
    } else {
      let name = reaction || current?.reaction ? target
        : (moving && target === 'walk') ? 'walk'
        : next(current?.name, target);
      const slotChanged = current && current.name !== name;
      if (current?.name === name && current.video.ended && name !== target) name = target;
      if (current?.name === target && current.video.ended && (target === 'stretch' || target === 'yawn')) {
        name = 'seated-idle';
      }
      const advanceVariant = slotChanged || (current?.name === target && current.video.ended && !current.video.loop);
      let wanted = get(state, name, advanceVariant, moving);
      if (name !== target && (!wanted || wanted.failed)) wanted = get(state, target, slotChanged, moving);
      state.pending = wanted;
      if (wanted && !wanted.failed) {
        if (reaction) wanted.reaction = true;
        if (wanted !== current) {
          const firstAttempt = state.requested !== wanted;
          state.requested = wanted;
          play(wanted, firstAttempt || wanted.video.ended);
          if (wanted.ready && (moving || (!wanted.video.paused && !wanted.starting && !wanted.video.seeking))) {
            current?.video.pause();
            state.current = current = wanted;
            state.pending = null;
          }
        } else if (!wanted.video.ended) {
          play(wanted);
        }
      }
    }

    if (moving && current?.name === 'stand-up') {
      const readyWalk = get(state, 'walk', false, true) || get(state, 'idle', false, true);
      if (readyWalk?.ready) {
        current.video.pause();
        state.current = current = readyWalk;
        play(current);
      }
    }

    if (!current?.ready || current.failed) return false;
    if (!reaction && !current.reaction) {
      if (current.name !== target) get(state, target);
      else if (target === 'typing' || target === 'seated-idle') get(state, 'stand-up');
      else if (target === 'walk') {
        if (member.activity === 'home') get(state, 'sit-down');
        else if (leisure.has(member.activity)) get(state, member.activity + '-start');
        else if (member.activity === 'handoff') get(state, hasAction(member, 'highfive') ? 'highfive' : 'celebrate');
      } else if (leisure.has(target)) get(state, target + '-end');
    }
    if (urgent && current.reaction) {
      current.video.pause();
      return false;
    }
    return drawFrame(ctx, state, current, member, x, y, height, options);
  }

  function end() {
    for (const [id, state] of states) {
      if (tick - state.used > 90) {
        remove(id);
        continue;
      }
      const spare = [];
      for (const clip of state.clips.values()) {
        const selected = clip === state.current || clip === state.pending;
        if (state.used === tick && selected) continue;
        if (!clip.video.paused) clip.video.pause();
        if (!selected) spare.push(clip);
      }
      const keepSpare = state.asset?.format === 2 ? 16 : 4;
      for (const clip of spare.sort((a, b) => b.used - a.used).slice(keepSpare)) {
        state.clips.delete(clip.clipKey);
        release(clip);
      }
    }
  }

  function pause() {
    for (const state of states.values()) {
      for (const clip of state.clips.values()) clip.video.pause();
    }
  }

  function stop() {
    for (const id of states.keys()) remove(id);
  }

  function departureDelay(member) {
    const state = states.get(member.employee.id);
    const current = state?.current;
    if (!current) return 0;
    const transition = leisure.has(current.name) ? current.name + '-end'
      : seated.has(current.name) ? 'stand-up' : null;
    const clip = transition && get(state, transition);
    return clip && !clip.failed ? duration(member, transition) : 0;
  }

  window.PixelStudioWebM = Object.freeze({
    load: onReady => { refresh = onReady; },
    begin: () => { tick++; },
    hasAction, duration, departureDelay, draw, end, pause, remove, stop,
  });
})();
