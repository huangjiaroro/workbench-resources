(() => {
  'use strict';
  const WIDTH = 820, COLUMNS = 2, ROW_HEIGHT = 164, BASE_Y = 180, WALL_H = 82, MIN_ROWS = 4;
  const AISLE_MID = 270, AISLE_MAIN = 534;
  const palette = ['#34d399', '#60a5fa', '#c084fc', '#fbbf24', '#fb7185', '#2dd4bf', '#a78bfa', '#f97316'];

  function box(ctx, x, y, w, h, radius, color) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.fillStyle = color;
    ctx.fill();
  }
  function strokeBox(ctx, x, y, w, h, radius, color, lineWidth = 1) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
  function oval(ctx, x, y, rx, ry, color) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }
  function text(ctx, value, x, y, color, size = 12, align = 'center') {
    ctx.font = `${size}px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Segoe UI", sans-serif`;
    ctx.textAlign = align;
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }
  function hash(value) {
    let h = 0;
    for (const ch of value) h = (Math.imul(h, 31) + ch.codePointAt(0)) >>> 0;
    return h;
  }

  function station(slot) {
    const col = slot % COLUMNS;
    const row = Math.floor(slot / COLUMNS);
    const x = col === 0 ? 142 : 396;
    const y = BASE_Y + row * ROW_HEIGHT;
    const corridorY = y + 42;
    const side = {x: x + 84, y: y + 6};
    const exit = col === 0
      ? [side, {x: AISLE_MID, y: corridorY}, {x: AISLE_MAIN, y: corridorY}]
      : [side, {x: AISLE_MAIN, y: corridorY}];
    const enter = [...exit].slice(0, -1).reverse();
    return {x, y, col, row, corridorY, side, seat: {x, y}, exit, enter};
  }

  function zones() {
    const cafeTop = 578;
    return {
      library: {
        top: 90,
        spots: [{x: 626, y: 230}, {x: 726, y: 230}],
        aisleY: 230,
      },
      lounge: {
        top: 254,
        table: {x: 678, y: 368},
        spots: [
          {x: 616, y: 382, side: 'left', cupX: 656, cupY: 356},
          {x: 740, y: 382, side: 'right', cupX: 700, cupY: 356},
        ],
        aisleY: 382,
      },
      restroom: {
        top: 422,
        door: {x: 682, y: 536, w: 54, h: 78},
        threshold: {x: 682, y: 550},
        inside: {x: 682, y: 514},
        aisleY: 550,
      },
      cafe: {
        top: cafeTop,
        spots: [{x: 628, y: cafeTop + 136}, {x: 722, y: cafeTop + 136}],
        aisleY: cafeTop + 136,
      },
      'window-view': {
        spots: [{x: 230, y: 108}, {x: 360, y: 108}],
        aisleY: 108,
      },
      watering: {
        spots: [{x: 568, y: 545}, {x: 568, y: 380}],
        aisleY: 545,
      },
      cleaning: {
        spots: [{x: 518, y: 320}, {x: 518, y: 490}],
        aisleY: 320,
      },
      exercise: {
        spots: [{x: 518, y: 210}, {x: 518, y: 620}],
        aisleY: 210,
      },
      'pet-cat': {
        spots: [{x: 620, y: 406}, {x: 742, y: 406}],
        aisleY: 406,
      },
    };
  }

  const office = {};
  const officeSource = window.PixelStudioOfficeArt || {};
  let artVersion = 0;
  const artListeners = new Set();
  for (const [name, src] of Object.entries(officeSource)) {
    const image = new Image(); image.onload = () => { artVersion++; for(const callback of artListeners)callback(); }; image.src = src; office[name] = image;
  }
  function artReady(name) { return !!office[name]?.naturalWidth; }
  function drawFurnishings(ctx, layer, name, top, height) {
    if (!artReady(name)) return false;
    const width = 236;
    layer.width = width * 2;
    layer.height = height * 2;
    const art = layer.getContext('2d');
    art.setTransform(2, 0, 0, 2, 0, 0);
    art.drawImage(office[name], 0, 0, width, height);

    // Blend the floor of each illustration into the shared plank floor.
    art.globalCompositeOperation = 'destination-in';
    const vertical = art.createLinearGradient(0, 0, 0, height);
    vertical.addColorStop(0, 'transparent');
    vertical.addColorStop(0.09, '#000');
    vertical.addColorStop(0.80, '#000');
    vertical.addColorStop(1, 'transparent');
    art.fillStyle = vertical;
    art.fillRect(0, 0, width, height);
    const horizontal = art.createLinearGradient(0, 0, width, 0);
    horizontal.addColorStop(0, 'transparent');
    horizontal.addColorStop(0.12, '#000');
    horizontal.addColorStop(0.93, '#000');
    horizontal.addColorStop(1, 'transparent');
    art.fillStyle = horizontal;
    art.fillRect(0, 0, width, height);
    ctx.drawImage(layer, 566, top, width, height);
    return true;
  }

  function zoneSign(ctx, label, top) {
    box(ctx, 573, top + 9, 4, 9, 1.5, '#c99964');
    text(ctx, label, 583, top + 17, '#f3e2cc', 11, 'left');
  }

  function drawWindow(ctx, x, y, w) {
    box(ctx, x, y, w, 56, 9, '#273448');
    box(ctx, x + 4, y + 4, w - 8, 48, 6, '#0f1c2e');
    oval(ctx, x + w * 0.24, y + 18, 6.5, 6.5, '#f6dfa0');
    oval(ctx, x + w * 0.24 + 2.5, y + 16.5, 5.5, 5.5, '#0f1c2e');
    for (const [sx, sy, r] of [[0.54, 16, 1.2], [0.74, 23, 1], [0.65, 36, 1.1], [0.38, 38, 0.9]]) {
      oval(ctx, x + w * sx, y + sy, r, r, '#cfe2ff');
    }
    box(ctx, x + 7, y + 36, 16, 16, 1, '#16273c');
    box(ctx, x + 25, y + 32, 20, 20, 1, '#1a2d45');
    box(ctx, x + w - 38, y + 34, 22, 18, 1, '#16273c');
    box(ctx, x + w / 2 - 1.5, y + 4, 3, 48, 1, '#273448');
    box(ctx, x + 4, y + 26, w - 8, 3, 1, '#273448');
    box(ctx, x - 3, y + 54, w + 6, 5, 2.5, '#34445c');
  }

  function plant(ctx, x, y, size = 1) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size, size);
    oval(ctx, 0, 2, 16, 4.5, 'rgba(0,0,0,0.35)');
    for (const [lx, ly, angle, c] of [[-8, -28, -0.58, '#2d7a5e'], [0, -33, 0.08, '#389672'], [9, -27, 0.56, '#2b6f56']]) {
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(angle);
      oval(ctx, 0, 0, 5, 12, c);
      ctx.restore();
    }
    box(ctx, -10, -20, 20, 20, 5, '#5c4033');
    box(ctx, -12, -22, 24, 5, 2.5, '#7b5544');
    ctx.restore();
  }

  function drawCup(ctx, x, y, size, color = '#ede2cf') {
    box(ctx, x + size * 0.25, y - size * 0.76, size * 0.68, size * 0.48, size * 0.18, '#b8a995');
    box(ctx, x + size * 0.35, y - size * 0.68, size * 0.42, size * 0.28, size * 0.1, '#1a222d');
    box(ctx, x - size * 0.58, y - size * 0.92, size * 1.16, size * 0.96, size * 0.28, color);
    oval(ctx, x, y - size * 0.85, size * 0.44, size * 0.12, '#5c3822');
  }

  function drawChairBack(ctx, x, y) {
    oval(ctx, x, y + 4, 24, 6, 'rgba(0,0,0,0.4)');
    box(ctx, x - 18, y - 39, 36, 26, 8, '#1e2636');
    strokeBox(ctx, x - 18, y - 39, 36, 26, 8, '#313d54', 1);
    box(ctx, x - 14, y - 35, 28, 16, 6, '#263044');
    box(ctx, x - 21, y - 20, 6, 12, 3, '#2a3549');
    box(ctx, x + 15, y - 20, 6, 12, 3, '#2a3549');
  }

  function drawDeskStatic(ctx, x, y) {
    const rug = ctx.createLinearGradient(0,y-58,0,y+34);rug.addColorStop(0,'rgba(87,77,65,.67)');rug.addColorStop(1,'rgba(27,34,43,.85)');
    box(ctx,x-78,y-58,156,92,12,rug);strokeBox(ctx,x-78,y-58,156,92,12,'#79634e',1);strokeBox(ctx,x-74,y-54,148,84,10,'rgba(207,171,119,.19)',1);
    drawChairBack(ctx, x, y);
  }

  function drawDeskForeground(ctx, x, y, running, time, animated) {
    oval(ctx, x, y + 10, 60, 6.5, 'rgba(0,0,0,0.36)');
    box(ctx,x-64,y-10,21,24,3,'#42362f');box(ctx,x+43,y-10,21,24,3,'#42362f');
    for(const lx of [x-62,x+45]){for(let i=0;i<3;i++){box(ctx,lx,y-7+i*6,17,5,1,'#62513f');box(ctx,lx+6,y-5+i*6,5,1,0.5,'#b4a18a');}}
    box(ctx,x-67,y-12,134,9,3.5,'#493b30');
    const tabletop=ctx.createLinearGradient(0,y-20,0,y-10);tabletop.addColorStop(0,'#c5a174');tabletop.addColorStop(.25,'#94724f');tabletop.addColorStop(1,'#523b2e');
    box(ctx,x-71,y-20,142,10,4,tabletop);
    box(ctx,x-67,y-20,134,1.6,1,'#e7bd83');
    for(let i=0;i<4;i++){box(ctx,x-67+i*33,y-16,29,.5,.2,'rgba(255,222,178,.13)');}
    // Desk mat centered in front of the employee
    box(ctx, x - 34, y - 18, 68, 6.5, 2, '#1d2533');

    // Notebook on left side of desk
    box(ctx, x - 59, y - 19, 17, 4.5, 1.5, '#334155');
    box(ctx, x - 57, y - 18, 13, 1.8, 1, '#64748b');

    // Centered laptop directly in front of the employee (top at y-28, below chin/head)
    if (running) {
      const pulse = animated ? 0.18 + 0.08 * Math.sin(time * 5) : 0.2;
      oval(ctx, x, y - 25, 24, 9, `rgba(52, 211, 153, ${pulse})`);
    }
    // Laptop lid back facing viewer
    box(ctx, x - 17, y - 28, 34, 12, 3.5, running ? '#334155' : '#263142');
    strokeBox(ctx, x - 17, y - 28, 34, 12, 3.5, running ? '#34d399' : '#435269', 1);
    oval(ctx, x, y - 22, 2.3, 2.3, running ? '#34d399' : '#52627a');
    if (running) {
      oval(ctx, x, y - 22, 4.5, 4.5, 'rgba(52, 211, 153, 0.22)');
    }
    // Laptop base / keyboard deck & mouse
    box(ctx, x - 20, y - 17, 40, 4, 1.8, running ? '#64748b' : '#475569');
    box(ctx, x - 13, y - 16, 26, 1.5, 0.8, '#1e293b');
    box(ctx, x + 25, y - 17, 6.5, 4, 2, '#7d8ca3');

    // Lamp & mug on right
    box(ctx, x + 47, y - 21, 10, 3, 1.5, '#475569');
    box(ctx, x + 51, y - 33, 2.5, 12, 1, '#586780');
    box(ctx, x + 43, y - 36, 12, 5, 2.5, '#8b6f47');
    {
      const lamp=ctx.createRadialGradient(x+47,y-30,2,x+47,y-30,24);lamp.addColorStop(0,'rgba(255,202,120,.26)');lamp.addColorStop(1,'rgba(255,202,120,0)');ctx.fillStyle=lamp;ctx.fillRect(x+23,y-54,48,48);
      oval(ctx, x + 47, y - 29, 11, 6, 'rgba(251, 191, 36, 0.14)');
      box(ctx, x + 46, y - 32, 6.5, 1.8, 1, '#fde68a');
    }
    drawCup(ctx, x + 37, y - 16, 4.5, '#cbd5e1');
  }

  function drawLibrary(ctx, z) {
    const top = z.top;
    box(ctx, 588, top + 25, 186, 68, 7, '#3d2c22');
    box(ctx, 594, top + 30, 174, 58, 4, '#191417');
    const spines = ['#5b8a82', '#6d6296', '#b3834c', '#547aa5', '#9e5d68', '#4f8669'];
    for (let r = 0; r < 2; r++) {
      const sy = top + 58 + r * 28;
      box(ctx, 594, sy, 174, 3.5, 1, '#5b4333');
      for (let i = 0; i < 16; i++) {
        const bh = 17 - ((i * 5 + r * 3) % 6);
        box(ctx, 599 + i * 10, sy - bh, 7, bh, 1.5, spines[(i + r * 2) % spines.length]);
      }
    }
    box(ctx, 774, top + 102, 3.5, 32, 1.5, '#5a667a');
    oval(ctx, 776, top + 134, 9, 3.5, '#364152');
    box(ctx, 768, top + 94, 16, 10, 3.5, '#b88b4a');
    oval(ctx, 770, top + 108, 18, 12, 'rgba(251, 191, 36, 0.08)');
    oval(ctx, 626, top + 134, 22, 8, '#2b354a');
    oval(ctx, 726, top + 134, 22, 8, '#2b354a');
  }

  function drawLounge(ctx, z) {
    const top = z.top;
    // Water dispenser
    box(ctx, 746, top + 24, 30, 48, 5, '#334155');
    box(ctx, 751, top + 28, 20, 13, 3, '#1e293b');
    oval(ctx, 757, top + 34.5, 2.2, 2.2, '#ef4444');
    oval(ctx, 765, top + 34.5, 2.2, 2.2, '#38bdf8');
    box(ctx, 753, top + 45, 16, 13, 2.5, '#0f172a');
    // Snack shelf
    box(ctx, 586, top + 28, 86, 32, 5, '#262f40');
    box(ctx, 592, top + 33, 21, 20, 3.5, '#c2543d');
    box(ctx, 618, top + 35, 21, 18, 3.5, '#d98a36');
    box(ctx, 644, top + 33, 21, 20, 3.5, '#47896a');
    // Round table & stools
    oval(ctx, 616, top + 123, 14, 6.5, '#344156');
    box(ctx, 613, top + 123, 6, 12, 2, '#1f2836');
    oval(ctx, 740, top + 123, 14, 6.5, '#344156');
    box(ctx, 737, top + 123, 6, 12, 2, '#1f2836');
    oval(ctx, z.table.x, z.table.y + 16, 32, 8, 'rgba(0,0,0,0.35)');
    box(ctx, z.table.x - 3.5, z.table.y - 6, 7, 22, 2.5, '#334155');
    oval(ctx, z.table.x, z.table.y - 10, 31, 13, '#523c31');
    oval(ctx, z.table.x, z.table.y - 12, 29, 11, '#6e5041');
  }

  function drawNoodleCup(ctx, x, y, time, animated) {
    box(ctx, x - 7, y - 9, 14, 11, 2.5, '#d95b43');
    box(ctx, x - 8, y - 11, 16, 3.5, 1.5, '#f5ebd6');
    oval(ctx, x, y - 10, 6, 2, '#f4c762');
    if (animated) {
      for (let i = 0; i < 2; i++) {
        const s = (time * 0.75 + i * 0.5) % 1;
        ctx.globalAlpha = 0.55 * (1 - s);
        oval(ctx, x + Math.sin(s * 5 + i) * 3, y - 14 - s * 12, 1.8 + s * 1.4, 2.6 + s * 1.8, '#e2e8f0');
      }
      ctx.globalAlpha = 1;
    }
  }

  function drawRestroomStatic(ctx, z) {
    const {x, y, w, h} = z.door;
    box(ctx, x - w / 2 - 4, y - h - 4, w + 8, h + 6, 5, '#313d52');
    box(ctx, x - w / 2, y - h, w, h, 3, '#090d14');
    box(ctx, x - 32, y + 4, 64, 15, 4, '#1e2838');
    plant(ctx, 602, y + 6, 0.68);
  }

  function drawRestroomDynamic(ctx, z, doorOpen, occupied) {
    const top = z.top;
    oval(ctx, 650, top + 13, 3, 3, occupied ? '#f87171' : '#34d399');
    if (occupied) oval(ctx, 650, top + 13, 6, 6, 'rgba(248, 113, 113, 0.25)');

    const {x, y, w, h} = z.door;
    const leafW = Math.max(7, w * (1 - doorOpen * 0.84));
    const leftX = x - w / 2;
    if(artReady('door')) {ctx.drawImage(office.door,leftX,y-h,leafW,h);return;}
    box(ctx, leftX, y - h, leafW, h, 3, '#2d394d');
    strokeBox(ctx, leftX, y - h, leafW, h, 3, '#44546e', 1);
    if (leafW > 18) {
      box(ctx, leftX + 4, y - h + 8, leafW - 8, 22, 2, '#222c3d');
      oval(ctx, leftX + leafW - 6, y - h / 2, 2.2, 2.2, '#cbd5e1');
    }
  }

  function drawCafe(ctx, z) {
    const top = z.top;
    box(ctx, 588, top + 56, 184, 32, 7, '#4a3529');
    box(ctx, 584, top + 49, 192, 10, 4.5, '#7c5944');
    // Espresso machine
    box(ctx, 604, top + 22, 52, 28, 6, '#343e4f');
    box(ctx, 610, top + 26, 40, 8, 2.5, '#4b586e');
    box(ctx, 616, top + 36, 28, 12, 2.5, '#11161f');
    oval(ctx, 638, top + 30, 2, 2, '#34d399');
    oval(ctx, 645, top + 30, 2, 2, '#fbbf24');
    drawCup(ctx, 630, top + 48, 5, '#f3e6cf');
    // Bean jar & cups
    box(ctx, 672, top + 32, 20, 17, 3.5, '#5a3f30');
    box(ctx, 675, top + 29, 14, 4, 2, '#9a7154');
    drawCup(ctx, 712, top + 49, 5.5, '#e2e8f0');
    // Rug & plant
    oval(ctx, 676, top + 134, 72, 14, '#292128');
    oval(ctx, 676, top + 134, 62, 10, '#352931');
    plant(ctx, 774, top + 136, 0.72);
  }

  function createScene(canvas) {
    const ctx = canvas.getContext('2d');
    const background = document.createElement('canvas');
    const furnishings = document.createElement('canvas');
    const bg = background.getContext('2d');
    let height = 0, scale = 1, lastArtVersion = -1, lastSlots = 0;

    function resize(slots) {
      lastSlots = slots;
      const rows = Math.max(MIN_ROWS, Math.ceil(slots / COLUMNS));
      const nextHeight = WALL_H + rows * ROW_HEIGHT + 18;
      const nextScale = Math.min(window.devicePixelRatio || 1, 2);
      if (height === nextHeight && scale === nextScale && lastArtVersion === artVersion) return false;
      lastArtVersion = artVersion;
      const layoutChanged = height !== nextHeight;
      height = nextHeight;
      scale = nextScale;
      canvas.width = background.width = Math.round(WIDTH * scale);
      canvas.height = background.height = Math.round(height * scale);
      bg.setTransform(scale, 0, 0, scale, 0, 0);

      const wall = bg.createLinearGradient(0, 0, 0, WALL_H);
      wall.addColorStop(0, '#141a24');
      wall.addColorStop(1, '#18202e');
      bg.fillStyle = wall;
      bg.fillRect(0, 0, WIDTH, WALL_H);
      bg.fillStyle = '#0e131b';
      bg.fillRect(0, WALL_H, WIDTH, height - WALL_H);

      for (let y = WALL_H; y < height; y += 32) {
        for (let x = 0; x < WIDTH; x += 32) {
          const even = (Math.floor(x / 32) + Math.floor((y - WALL_H) / 32)) % 2 === 0;
          bg.fillStyle = even ? '#111722' : '#141b28';
          bg.fillRect(x, y, 32, 32);
        }
      }
      bg.fillStyle = '#182131';
      bg.fillRect(AISLE_MID - 15, WALL_H, 30, height - WALL_H);
      bg.fillRect(AISLE_MAIN - 17, WALL_H, 34, height - WALL_H);

      if(artReady('floor')) {
        for(let y=WALL_H;y<height;y+=256){for(let x=0;x<WIDTH;x+=256)bg.drawImage(office.floor,x,y,256,256);}
        bg.fillStyle='rgba(17,24,37,.22)';bg.fillRect(0,WALL_H,WIDTH,height-WALL_H);
        for(const x of [AISLE_MID,AISLE_MAIN]){bg.fillStyle='rgba(20,32,48,.24)';bg.fillRect(x-15,WALL_H,30,height-WALL_H);}
      }
      bg.fillStyle = '#283449';
      bg.fillRect(0, WALL_H - 3, WIDTH, 3);
      if(artReady('wall')){bg.drawImage(office.wall,10,34,490,262,0,0,450,WALL_H-3);}
      else {drawWindow(bg,40,14,166);drawWindow(bg,246,14,166);}

      box(bg, 456, 18, 114, 38, 7, '#1d2738');
      strokeBox(bg, 456, 18, 114, 38, 7, '#32425c', 1);
      box(bg, 465, 27, 24, 20, 5, 'rgba(16, 185, 129, 0.16)');
      text(bg, '✦', 477, 42, '#34d399', 14);
      text(bg, 'PIXEL', 524, 36, '#e2e8f0', 10.5);
      text(bg, 'STUDIO', 524, 48, '#8a97ab', 8.5);

      oval(bg, 636, 38, 20, 20, '#283448');
      oval(bg, 636, 38, 16, 16, '#101620');
      text(bg, '共享休闲区', 675, 42, '#e4cba9', 13, 'left');
      plant(bg, 774, 78, 0.78);

      for (let slot = 0; slot < rows * COLUMNS; slot++) {
        const {x, y} = station(slot);
        drawDeskStatic(bg, x, y);
      }

      const z = zones();
      const leisureFloor = bg.createLinearGradient(AISLE_MAIN, 0, WIDTH, 0);
      leisureFloor.addColorStop(0, 'transparent');
      leisureFloor.addColorStop(0.34, 'rgba(128,81,45,.14)');
      leisureFloor.addColorStop(1, 'rgba(136,83,41,.29)');
      bg.fillStyle = leisureFloor;
      bg.fillRect(AISLE_MAIN, WALL_H, WIDTH - AISLE_MAIN, z.cafe.top + 162 - WALL_H);
      if (!drawFurnishings(bg, furnishings, 'library', z.library.top, 154)) drawLibrary(bg, z.library);
      if (!drawFurnishings(bg, furnishings, 'lounge', z.lounge.top, 158)) drawLounge(bg, z.lounge);
      if (!drawFurnishings(bg, furnishings, 'restroom', z.restroom.top, 146)) drawRestroomStatic(bg, z.restroom);
      else {
        const {x, y, w, h} = z.restroom.door;
        box(bg, x - w / 2 - 4, y - h - 4, w + 8, h + 6, 4, '#392d28');
        box(bg, x - w / 2, y - h, w, h, 3, '#0b1017');
      }
      if (!drawFurnishings(bg, furnishings, 'cafe', z.cafe.top, 162)) drawCafe(bg, z.cafe);
      zoneSign(bg, '图书角', z.library.top);
      zoneSign(bg, '茶歇区', z.lounge.top);
      zoneSign(bg, '洗手间', z.restroom.top);
      zoneSign(bg, '咖啡角', z.cafe.top);
      return layoutChanged;
    }

    function drawBase(time, animated, state) {
      if(lastArtVersion!==artVersion)resize(lastSlots);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(background, 0, 0);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.imageSmoothingQuality = 'high';

      const now = new Date();
      const minute = now.getMinutes();
      const hour = now.getHours();
      for (const [angle, len, color] of [
        [((hour % 12) + minute / 60) * Math.PI / 6, 8, '#cbd5e1'],
        [minute * Math.PI / 30, 11, '#34d399'],
      ]) {
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.8;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(636, 38);
        ctx.lineTo(636 + Math.sin(angle) * len, 38 - Math.cos(angle) * len);
        ctx.stroke();
      }

      const z = zones();
      if (animated) {
        for (let i = 0; i < 2; i++) {
          const s = (time * 0.55 + i * 0.5) % 1;
          ctx.globalAlpha = 0.35 * (1 - s);
          oval(ctx, 630 + Math.sin(s * 4 + i) * 3, z.cafe.top + 38 - s * 10, 1.8 + s * 1.8, 2.6 + s * 1.8, '#f1f5f9');
        }
        ctx.globalAlpha = 1;
      }

      if (state?.noodleSeats?.length) {
        for (const spot of state.noodleSeats) {
          drawNoodleCup(ctx, spot.cupX, spot.cupY, time, animated);
        }
      }
    }

    return {
      ctx,
      resize,
      drawBase,
      drawDeskForeground,
      drawRestroomDynamic,
      onArtReady: fn => artListeners.add(fn),
      zones,
      height: () => height,
    };
  }

  window.PixelStudio = Object.freeze({
    WIDTH,
    COLUMNS,
    ROW_HEIGHT,
    AISLE_MID,
    AISLE_MAIN,
    palette,
    box,
    strokeBox,
    oval,
    text,
    hash,
    station,
    zones,
    drawCup,
    createScene,
  });
})();
