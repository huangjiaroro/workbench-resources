(() => {
  'use strict';
  const {box, strokeBox, oval} = window.PixelStudio;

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

  function drawCharacter(ctx, member, time, animated, highlighted, options = {}) {
    const {x, y, employee} = member;
    const atDesk = member.activity === 'home' && !member.path.length;
    const seatedNoodles = member.activity === 'noodles' && !member.path.length;
    if (member.activity === 'restroom' && member.restroomPhase === 'inside') {
      return {x: x - 24, y: y - 66, width: 48, height: 70, hidden: true};
    }

    const alpha = options.alpha ?? 1;
    const height = atDesk ? 68 : (seatedNoodles ? 74 : 76);
    ctx.save();
    ctx.globalAlpha = alpha;
    if (options.clipRect) {
      const c = options.clipRect;
      ctx.beginPath();
      ctx.rect(c.x, c.y, c.w, c.h);
      ctx.clip();
    }

    const drawY = atDesk ? y - 8 : y;
    const drawn = window.PixelStudioWebM.draw(ctx, member, x, drawY, height, animated, options, time);
    if (drawn && highlighted) {
      oval(ctx, x, y + 1.5, 19, 4.2, 'rgba(110, 231, 183, 0.45)');
    }
    if (drawn && atDesk && employee.status === 'queued') {
      for (let i = 0; i < 3; i++) {
        const jump = animated && i === Math.floor(time * 4) % 3 ? 2 : 0;
        oval(ctx, x + 20 + i * 4.5, y - 38 - jump, 1.8, 1.8, '#fbbf24');
      }
    } else if (drawn && atDesk && employee.status === 'waiting_children') {
      const pulse = animated ? 0.65 + 0.35 * Math.sin(time * 4) : 1;
      ctx.globalAlpha = alpha * pulse;
      oval(ctx, x + 22, y - 39, 3.4, 3.4, '#60a5fa');
    }
    ctx.restore();

    const lift = options.highFiveLift ?? 0;
    return {x: x - 28, y: y - height - 4 - lift, width: 56, height: height + 6};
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

  window.PixelStudioCharacters = Object.freeze({drawCharacter, drawHandoffEffect});
})();
