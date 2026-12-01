(() => {
  'use strict';
  const assets = window.PixelStudioWebMAssets;
  const states = new Map();
  const leisure = new Set(['reading', 'coffee', 'noodles']);
  const seated = new Set(['typing', 'seated-idle', 'think', 'sleepy', 'stretch', 'yawn', 'nod']);
  let refresh;
  let tick = 0;

  function assetFor(member) {
    return assets[`character-${String(member.appearance + 1).padStart(2, '0')}`];
  }

  function duration(member, name) {
    return assetFor(member)?.actions[name]?.durationSeconds ?? 0;
  }

  function release(clip) {
    clip.released = true;
    clip.video.pause();
    clip.video.removeAttribute('src');
    clip.video.load();
    URL.revokeObjectURL(clip.url);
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
      state = {asset, clips: new Map(), current: null, pending: null, used: tick};
      states.set(id, state);
    }
    state.used = tick;
    return state;
  }

  function hasTransparentFrame(video) {
    try {
      const sample = document.createElement('canvas');
      sample.width = sample.height = 1;
      const context = sample.getContext('2d');
      context.drawImage(video, 0, 0, 1, 1, 0, 0, 1, 1);
      return context.getImageData(0, 0, 1, 1).data[3] < 24;
    } catch {
      return false;
    }
  }

  function get(state, name) {
    const existing = state.clips.get(name);
    if (existing) {
      existing.used = tick;
      return existing;
    }
    const data = state.asset?.actions[name];
    if (!data) return null;

    // The workspace sandbox allows Blob video sources. Decode only when a clip is selected or preloaded.
    const decoded = atob(data.src.slice(data.src.indexOf(',') + 1));
    const bytes = new Uint8Array(decoded.length);
    for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([bytes], {type: 'video/webm'}));
    const video = document.createElement('video');
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.loop = data.loop;
    const clip = {video, url, name, ready: false, failed: false, starting: false, released: false, used: tick};
    state.clips.set(name, clip);

    video.addEventListener('loadeddata', () => {
      if (clip.released) return;
      // A decoder can load VP9 while discarding its alpha channel.
      clip.ready = hasTransparentFrame(video);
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
    video.src = url;
    return clip;
  }

  function desired(member, time, options) {
    if (options.highFiveSide && member.employee.status !== 'running') return 'highfive';
    if (member.path.length) return 'walk';
    if (member.employee.status === 'idle' && member.reaction) return member.reaction.action;
    if (leisure.has(member.activity)) return member.activity;
    if (member.activity !== 'home') return 'idle';
    if (member.employee.status === 'running') return 'typing';
    if (member.employee.status !== 'idle') return 'seated-idle';
    const cycle = (time + (member.seed % 17) * 1.27) % 32;
    if (cycle < 20) return 'seated-idle';
    if (cycle < 24) return 'think';
    if (cycle < 26) return 'stretch';
    return cycle < 28 ? 'yawn' : 'sleepy';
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

  function drawFrame(ctx, state, clip, member, x, y, height, options) {
    if (!clip?.ready || clip.failed || clip.video.readyState < 2) return false;
    const [width, frameHeight] = state.asset.canvas;
    const [anchorX, anchorY] = state.asset.anchor;
    const scale = height / state.asset.characterHeight;
    const mirror = options.highFiveSide === -1 || clip.name === 'walk' && member.vx < -0.1;
    ctx.save();
    ctx.translate(x, y - (options.highFiveLift ?? 0) * 0.6);
    if (mirror) ctx.scale(-1, 1);
    ctx.drawImage(clip.video, -anchorX * scale, -anchorY * scale, width * scale, frameHeight * scale);
    ctx.restore();
    return true;
  }

  function draw(ctx, member, x, y, height, animated, options, time) {
    if (document.hidden) return false;
    const state = stateFor(member);
    if (!animated) {
      state.pending = null;
      const still = state.current ?? get(state, 'seated-idle');
      if (still?.ready) state.current = still;
      return drawFrame(ctx, state, still, member, x, y, height, options);
    }

    const target = desired(member, time, options);
    const reaction = member.reaction?.action === target;
    const urgent = member.employee.status !== 'idle' || target === 'highfive';
    let current = state.current;
    const finishing = current && !current.video.loop && !current.video.ended
      && !current.failed && state.target === target && !urgent && !reaction && !current.reaction;
    state.target = target;
    if (finishing) {
      play(current);
    } else {
      let name = reaction || current?.reaction ? target : next(current?.name, target);
      if (current?.name === name && current.video.ended && name !== target) name = target;
      if (current?.name === target && current.video.ended && (target === 'stretch' || target === 'yawn')) {
        name = 'seated-idle';
      }
      let wanted = get(state, name);
      if (name !== target && (!wanted || wanted.failed)) wanted = get(state, target);
      state.pending = wanted;
      if (wanted && !wanted.failed) {
        if (reaction) wanted.reaction = true;
        if (wanted !== current) {
          const firstAttempt = state.requested !== wanted;
          state.requested = wanted;
          play(wanted, firstAttempt || wanted.video.ended);
          if (wanted.ready && !wanted.video.paused && !wanted.starting && !wanted.video.seeking) {
            current?.video.pause();
            state.current = current = wanted;
            state.pending = null;
          }
        } else if (!wanted.video.ended) {
          play(wanted);
        }
      }
    }

    if (!current?.ready || current.failed) return false;
    if (!reaction && !current.reaction) {
      if (current.name !== target) get(state, target);
      else if (target === 'typing' || target === 'seated-idle') get(state, 'stand-up');
      else if (target === 'walk') {
        if (member.activity === 'home') get(state, 'sit-down');
        else if (leisure.has(member.activity)) get(state, member.activity + '-start');
        else if (member.activity === 'handoff') get(state, 'highfive');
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
      for (const clip of spare.sort((a, b) => b.used - a.used).slice(3)) {
        state.clips.delete(clip.name);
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
    duration, departureDelay, draw, end, pause, remove, stop,
  });
})();
