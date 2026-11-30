(() => {
  'use strict';
  const {box, strokeBox, oval, text, drawCup} = window.PixelStudio;
  const sources = window.PixelStudioAtlases;
  const art = {};

  function load(refresh) {
    window.PixelStudioWebM?.load(refresh);
    if (!sources?.team) return;
    const image = new Image();
    image.addEventListener('load', refresh);
    art.team = image;
    image.src = sources.team.src;
  }

  function sprite(ctx, frame, x, y, height, shift = 0, angle = 0) {
    const image = art.team;
    if (!image?.naturalWidth) return false;
    const [left, top, w, h] = sources.team.frames[frame % sources.team.frames.length];
    const width = height * w / h;
    ctx.save();
    ctx.translate(x + shift, y);
    ctx.rotate(angle);
    ctx.drawImage(image, left, top, w, h, -width / 2, -height, width, height);
    ctx.restore();
    return true;
  }

  function sparkle(ctx, x, y, size, color) {
    ctx.beginPath();
    ctx.moveTo(x, y - size);
    ctx.quadraticCurveTo(x + 1, y - 1, x + size, y);
    ctx.quadraticCurveTo(x + 1, y + 1, x, y + size);
    ctx.quadraticCurveTo(x - 1, y + 1, x - size, y);
    ctx.quadraticCurveTo(x - 1, y - 1, x, y - size);
    ctx.fillStyle = color;
    ctx.fill();
  }

  function drawOpenBook(ctx, x, y, phase, animated) {
    const flip = animated ? Math.sin(phase * 3.4) : 0;
    box(ctx, x - 11, y - 24, 22, 11, 2.5, '#334e73');
    box(ctx, x - 9.5, y - 23, 8.5, 9, 1.5, '#f5ebd6');
    box(ctx, x + 1, y - 23, 8.5, 9, 1.5, '#ede0c7');
    box(ctx, x - 0.8, y - 23, 1.6, 9, 0.8, '#b8a88e');
    for (let r = 0; r < 3; r++) {
      box(ctx, x - 8, y - 21 + r * 2.5, 5, 1, 0.4, '#94a3b8');
      box(ctx, x + 3, y - 21 + r * 2.5, 5, 1, 0.4, '#94a3b8');
    }
    if (animated && flip > 0.55) {
      box(ctx, x + 1, y - 23, 5.5 * (1 - (flip - 0.55) / 0.45), 9, 0.8, '#fff8ea');
    }
  }

  function drawChopsticks(ctx, x, y, phase, animated, side) {
    const slurp = animated ? Math.max(0, Math.sin(phase * 4.2)) : 0.4;
    const handX = side === 'left' ? x + 9 : x - 9;
    const handY = y - 20 - slurp * 5;
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(handX, handY + 1.5);
    ctx.lineTo(handX + (side === 'left' ? 3 : -3), handY + 8);
    ctx.stroke();

    ctx.strokeStyle = '#d6b27c';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(handX - 2, handY - 3);
    ctx.lineTo(handX + (side === 'left' ? 6.5 : -6.5), handY + 3.5);
    ctx.moveTo(handX - 0.8, handY - 4);
    ctx.lineTo(handX + (side === 'left' ? 7 : -7), handY + 2);
    ctx.stroke();

    oval(ctx, handX, handY - 1.5, 2.8, 2.5, '#f6d5be');
  }

  function drawCoffeeHold(ctx, x, y, phase, animated) {
    const sip = animated ? Math.pow((Math.sin(phase * 2.1) + 1) / 2, 1.5) : 0.35;
    const cupX = x + 8;
    const cupY = y - 19 - sip * 9;
    drawCup(ctx, cupX, cupY, 7.5, '#f3e6cf');
    if (animated) {
      for (let i = 0; i < 2; i++) {
        const steam = (phase * 0.75 + i * 0.5) % 1;
        ctx.globalAlpha = 0.52 * (1 - steam);
        oval(ctx, cupX + Math.sin(steam * 4 + i) * 2.5, cupY - 7 - steam * 9, 1.4 + steam * 1.4, 2 + steam * 1.8, '#f1f5f9');
      }
      ctx.globalAlpha = 1;
    }
  }

  function drawTypingHands(ctx, x, y, time, animated) {
    const phase = animated ? time * 16 : 0;
    const leftTap = animated ? Math.max(0, Math.sin(phase)) * 2.2 : 0;
    const rightTap = animated ? Math.max(0, -Math.sin(phase)) * 2.2 : 0;
    oval(ctx, x - 16, y - 18 - leftTap, 2.8, 2.4, '#f6d5be');
    oval(ctx, x + 16, y - 18 - rightTap, 2.8, 2.4, '#f6d5be');
    if (animated && Math.sin(phase * 2) > 0.82) {
      sparkle(ctx, x + (Math.sin(phase) > 0 ? -14 : 14), y - 23, 1.8, '#6ee7b7');
    }
  }

  function seatedMood(member, time, animated) {
    if (!animated) return {kind: 'rest', progress: 0};
    const t = time + (member.seed % 19) * 1.7;
    const cycle = t / 7.5;
    const slot = Math.floor(cycle) % 4;
    const p = cycle - Math.floor(cycle);
    if (p < 0.25 || p > 0.72) return {kind: 'rest', progress: 0};
    const progress = Math.sin(((p - 0.25) / 0.47) * Math.PI);
    const kinds = ['sip', 'stretch', 'notes', 'mouse'];
    return {kind: kinds[slot], progress};
  }

  function drawDeskIdleAction(ctx, x, y, mood, animated) {
    if (!animated || mood.kind === 'rest' || mood.progress <= 0.05) return;
    if (mood.kind === 'sip') {
      const p = mood.progress;
      const cupX = x + 37 - p * 23;
      const cupY = y - 16 - p * 12;
      drawCup(ctx, cupX, cupY, 5, '#cbd5e1');
      if (p > 0.65) {
        ctx.globalAlpha = 0.45 * p;
        oval(ctx, cupX + 1, cupY - 8, 1.5, 2.2, '#f1f5f9');
        ctx.globalAlpha = 1;
      }
    } else if (mood.kind === 'stretch') {
      const p = mood.progress;
      if (p > 0.45) {
        ctx.globalAlpha = 0.75 * p;
        sparkle(ctx, x + 20, y - 62 - p * 4, 3.2, '#fde68a');
        ctx.globalAlpha = 1;
      }
    } else if (mood.kind === 'notes') {
      const p = mood.progress;
      if (p > 0.35) {
        ctx.globalAlpha = 0.65 * p;
        oval(ctx, x - 21, y - 55, 1.6, 1.6, '#94a3b8');
        oval(ctx, x - 25, y - 59, 2.1, 2.1, '#94a3b8');
        ctx.globalAlpha = 1;
      }
    } else if (mood.kind === 'mouse') {
      const tap = Math.max(0, Math.sin(mood.progress * Math.PI * 5)) * 1.6;
      oval(ctx, x + 28, y - 18 - tap, 2.5, 2.1, '#f6d5be');
    }
  }

  function drawCharacter(ctx, member, time, animated, highlighted, options = {}) {
    const {x, y, color, appearance, employee} = member;
    const walking = member.path.length > 0;
    const atDesk = member.activity === 'home' && !walking;
    const working = employee.status === 'running' && atDesk;
    const seatedNoodles = member.activity === 'noodles' && !walking;
    const reading = member.activity === 'reading' && !walking;
    const drinking = member.activity === 'coffee' && !walking;
    const phase = animated ? time + (member.seed % 31) / 9 : 0;

    if (member.activity === 'restroom' && member.restroomPhase === 'inside') {
      return {x: x - 24, y: y - 66, width: 48, height: 70, hidden: true};
    }

    // Smooth, natural walking cadence without detached limbs or jittery squash
    const walkCycle = phase * 7.6;
    const stride = Math.sin(walkCycle);
    const walkLift = walking && animated ? Math.abs(stride) * 2.2 : 0;
    const mood = atDesk && employee.status === 'idle' ? seatedMood(member, time, animated) : {kind: 'rest', progress: 0};
    const stretchLift = mood.kind === 'stretch' ? mood.progress * 2.2 : 0;
    const idleBob = animated && !walking && !working ? Math.sin(phase * 2.4) * 0.8 + stretchLift : 0;
    const bob = walking ? walkLift : idleBob;

    let tilt = 0;
    if (animated) {
      if (walking) tilt = stride * 0.026 + (member.vx ?? 0) * 0.02;
      else if (working) tilt = Math.sin(phase * 10) * 0.015;
      else if (drinking) tilt = -0.022 * Math.max(0, Math.sin(phase * 2.1));
      else if (reading) tilt = 0.016 * Math.sin(phase * 1.8);
      else if (seatedNoodles) tilt = 0.022 * Math.max(0, Math.sin(phase * 4.2));
      else if (mood.kind === 'notes') tilt = -0.032 * mood.progress;
      else if (mood.kind === 'stretch') tilt = -0.022 * mood.progress;
      else if (mood.kind === 'sip') tilt = 0.018 * mood.progress;
    }

    const alpha = options.alpha ?? 1;
    ctx.save();
    ctx.globalAlpha = alpha;
    if (options.clipRect) {
      const c = options.clipRect;
      ctx.beginPath();
      ctx.rect(c.x, c.y, c.w, c.h);
      ctx.clip();
    }

    if (!atDesk && !seatedNoodles) {
      const shadowRx = Math.max(13, 18 - walkLift * 0.6);
      oval(ctx, x, y + 1.5, shadowRx, 4.2, highlighted ? 'rgba(16, 185, 129, 0.42)' : 'rgba(0, 0, 0, 0.36)');
      if (highlighted) oval(ctx, x, y + 1.5, 15, 3.2, 'rgba(110, 231, 183, 0.35)');
    } else if (highlighted) {
      oval(ctx, x, y + 1.5, 19, 4.2, 'rgba(110, 231, 183, 0.45)');
    }

    const bounce = options.highFiveLift ?? 0;
    const height = atDesk || seatedNoodles ? 78 : 76;
    const shift = walking && animated ? stride * 0.7 : 0;
    const webm = window.PixelStudioWebM?.draw(ctx, member, x, y, height, animated, options, time) || false;
    member.webmActive = webm;
    const drawn = webm || sprite(ctx, appearance, x, y - bob - bounce, height, shift, tilt);
    if (!drawn) {
      oval(ctx, x, y - 25 - bob - bounce, 16, 18, color);
      text(ctx, Array.from(employee.name)[0] ?? '•', x, y - 20 - bob - bounce, '#fff', 14);
    }

    if (!webm && reading) drawOpenBook(ctx, x, y - bob, phase, animated);
    if (!webm && seatedNoodles) drawChopsticks(ctx, x, y - bob, phase, animated, member.loungeSide ?? 'left');
    if (!webm && drinking) drawCoffeeHold(ctx, x, y - bob, phase, animated);

    if (atDesk && employee.status === 'queued') {
      for (let i = 0; i < 3; i++) {
        const jump = animated && i === Math.floor(phase * 4) % 3 ? 2 : 0;
        oval(ctx, x + 20 + i * 4.5, y - 38 - jump, 1.8, 1.8, '#fbbf24');
      }
    } else if (atDesk && employee.status === 'waiting_children') {
      const pulse = animated ? 0.65 + 0.35 * Math.sin(phase * 4) : 1;
      ctx.globalAlpha = alpha * pulse;
      oval(ctx, x + 22, y - 39, 3, 3, '#60a5fa');
      ctx.globalAlpha = alpha;
    }

    if (!webm && options.highFiveSide) {
      oval(ctx, x + options.highFiveSide * 15, y - 35 - bounce, 3.4, 3.4, '#f6d5be');
    }

    ctx.restore();
    return {x: x - 28, y: y - height - 4 - bounce, width: 56, height: height + 6};
  }

  function drawHandoffEffect(ctx, x, y, progress) {
    const burst = Math.sin(Math.min(1, progress) * Math.PI);
    const spread = 1 + progress * 0.85;
    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - Math.abs(progress - 0.5) * 1.4);
    sparkle(ctx, x, y - 42 - burst * 12, 6, '#fbbf24');
    sparkle(ctx, x - 13 * spread, y - 50 - burst * 10, 4.2, '#34d399');
    sparkle(ctx, x + 13 * spread, y - 48 - burst * 11, 4.5, '#60a5fa');
    const ey = y - 60 - progress * 20;
    box(ctx, x - 9, ey, 18, 12, 3, '#1e293b');
    strokeBox(ctx, x - 9, ey, 18, 12, 3, '#34d399', 1.2);
    box(ctx, x - 6, ey + 3.5, 12, 1.8, 0.8, '#6ee7b7');
    box(ctx, x - 6, ey + 7, 8, 1.8, 0.8, '#94a3b8');
    ctx.restore();
  }

  window.PixelStudioCharacters = Object.freeze({
    load,
    drawCharacter,
    drawTypingHands,
    drawHandoffEffect,
    seatedMood,
    drawDeskIdleAction,
  });
})();
