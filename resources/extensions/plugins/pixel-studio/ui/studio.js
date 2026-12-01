(() => {
  'use strict';
  const {
    WIDTH, COLUMNS, AISLE_MAIN, palette, box, strokeBox, oval, text, hash, station, createScene,
  } = window.PixelStudio;
  const {drawCharacter, drawHandoffEffect} = window.PixelStudioCharacters;
  const webm = window.PixelStudioWebM;
  const canvas = document.getElementById('room');
  const scene = createScene(canvas);
  const ctx = scene.ctx;
  const memberLayer = document.getElementById('members');
  const world = document.getElementById('room-world');
  const roomScroll = document.querySelector('.room-scroll');
  const animationButton = document.getElementById('animation-toggle');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  const MAX_RESTING = 3;
  const labels = {
    running: '执行中',
    queued: '排队中',
    waiting_children: '等待协作',
    cancelling: '停止中',
    idle: '空闲',
    unknown: '状态未授权',
  };
  const phases = {
    initializing: '正在连接引擎与工具',
    preparing: '正在准备本轮任务',
    generating: '模型处理中',
  };
  const toolLabels = {
    list_project_files: ['查看作品文件', '已查看作品文件'],
    read_project_file: ['读取作品文件', '已读取作品文件'],
    list_organization_members: ['查看组织成员', '已查看组织成员'],
    list_workbench_views: ['查看工作页面', '已查看工作页面'],
    get_workbench_activity: ['读取团队活动', '已读取团队活动'],
    open_workbench_view: ['请求打开工作页面', '已请求打开工作页面'],
    get_workbench_view_request: ['读取页面显示状态', '已读取页面显示状态'],
    delegate_employee: ['委派员工', '已委派员工'],
    yield_to_tasks: ['等待团队协作', '已请求等待团队协作'],
    get_employee_task_result: ['读取员工结果', '已读取员工结果'],
  };
  const waiting = new Set(['queued', 'waiting_children', 'cancelling']);
  const activeWorking = new Set(['running', 'queued', 'cancelling']);
  const members = new Map();
  const controls = new Map();
  const handoffQueue = [];

  let signature = '';
  let zoom = 1;
  let elapsed = 0;
  let lastPaint = 0;
  let frameId = 0;
  let animationOverride = null;
  let hoveredId = null;
  let focusedId = null;
  let pointer = null;
  let initialized = false;
  let doorOpen = 0;
  let handoff = null;
  let encounter = null;
  let nextDepartureAt = 6;
  let fullChoiceReaction = 'confused';

  const animated = () => animationOverride ?? !reducedMotion.matches;
  const active = () => initialized && members.size > 0 && animated() && !document.hidden;
  const maxSlot = () => Math.max(0, ...[...members.values()].map(m => m.slot + 1));

  function rollBreakDelay(initial = false) {
    return initial ? 4 + Math.random() * 14 : 10 + Math.random() * 18;
  }

  function restingCount() {
    let count = 0;
    for (const m of members.values()) {
      if (m.activity !== 'handoff' && (m.activity !== 'home' || m.path.length > 0)) count++;
    }
    return count;
  }

  function setPath(member, points) {
    const clean = [];
    let prev = {x: member.x, y: member.y};
    for (const p of points) {
      if (Math.hypot(p.x - prev.x, p.y - prev.y) > 0.8) {
        clean.push({x: p.x, y: p.y});
        prev = p;
      }
    }
    if (clean.length && !member.path?.length) member.departAt = elapsed + webm.departureDelay(member);
    member.path = clean;
  }

  function exitPoints(member) {
    const desk = station(member.slot);
    if (Math.hypot(member.x - desk.x, member.y - desk.y) < 18) {
      return [...desk.exit];
    }
    if (member.x < AISLE_MAIN - 20) {
      return [{x: member.x, y: desk.corridorY}, {x: AISLE_MAIN, y: desk.corridorY}];
    }
    if (member.x > AISLE_MAIN + 8) {
      return [{x: AISLE_MAIN, y: member.y}];
    }
    return [];
  }

  function navigateTo(member, targetPoints, aisleY) {
    const start = exitPoints(member);
    const viaAisle = aisleY !== undefined ? [{x: AISLE_MAIN, y: aisleY}] : [];
    setPath(member, [...start, ...viaAisle, ...targetPoints]);
  }

  function returnHome(member) {
    member.reaction = null;
    if (member.activity === 'restroom' && (member.restroomPhase === 'entering' || member.restroomPhase === 'inside')) {
      member.restroomPhase = 'exiting';
      member.rest = 0;
      member.path = [];
      return;
    }
    const desk = station(member.slot);
    member.activity = 'home';
    member.restroomPhase = null;
    member.spotIndex = -1;
    member.rest = 0;
    member.restDelay = rollBreakDelay(false);
    if (Math.hypot(member.x - desk.x, member.y - desk.y) < 12) {
      setPath(member, [desk.seat]);
      return;
    }
    navigateTo(member, [...desk.enter, desk.seat], desk.corridorY);
  }

  function placeAtDesk(member) {
    const desk = station(member.slot);
    member.x = desk.seat.x;
    member.y = desk.seat.y;
    member.vx = 0;
    member.vy = 0;
    member.path = [];
    member.departAt = 0;
    member.activity = 'home';
    member.restroomPhase = null;
    member.spotIndex = -1;
    member.rest = 0;
    member.reaction = null;
  }

  function occupiedSpots(activityName, excludeMember) {
    const used = new Set();
    for (const m of members.values()) {
      if (m !== excludeMember && m.activity === activityName && m.spotIndex >= 0) used.add(m.spotIndex);
    }
    return used;
  }

  function freeSpot(spots, activityName, member) {
    const used = occupiedSpots(activityName, member);
    const free = [];
    for (let i = 0; i < spots.length; i++) {
      if (!used.has(i)) free.push(i);
    }
    if (!free.length) return -1;
    return free[Math.floor(Math.random() * free.length)];
  }

  function react(member, action) {
    const resolved = webm.hasAction && !webm.hasAction(member, action)
      ? (webm.hasAction(member, 'celebrate') ? 'celebrate' : 'idle')
      : action;
    // Give the player a short lead-in to load the clip before the next scene beat.
    const until = elapsed + Math.max(0.8, webm.duration(member, resolved)) + 0.3;
    member.reaction = {action: resolved, until};
    return until;
  }

  function startLeisure(member, availableOnly = false) {
    if (restingCount() >= MAX_RESTING || elapsed < nextDepartureAt) return;
    const z = scene.zones();
    const candidates = [
      {kind: 'coffee', idx: freeSpot(z.cafe.spots, 'coffee', member)},
      {kind: 'reading', idx: freeSpot(z.library.spots, 'reading', member)},
      {kind: 'noodles', idx: freeSpot(z.lounge.spots, 'noodles', member)},
    ];
    const restroomBusy = [...members.values()].some(m => m !== member && m.activity === 'restroom');
    if (!restroomBusy) candidates.push({kind: 'restroom', idx: 0});
    for (const kind of ['window-view', 'watering', 'cleaning', 'exercise', 'pet-cat']) {
      if (webm.hasAction?.(member, kind) && z[kind]?.spots?.length) {
        candidates.push({kind, idx: freeSpot(z[kind].spots, kind, member)});
      }
    }
    const eligible = availableOnly ? candidates.filter(c => c.idx >= 0) : candidates;
    if (!eligible.length) {
      member.rest = 0;
      member.restDelay = rollBreakDelay(false);
      return;
    }

    const varied = eligible.filter(c => c.kind !== member.lastLeisure);
    const pool = varied.length ? varied : eligible;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    member.lastLeisure = pick.kind;
    if (pick.idx < 0) {
      react(member, fullChoiceReaction);
      fullChoiceReaction = fullChoiceReaction === 'confused' ? 'sad' : 'confused';
      return;
    }
    member.rest = 0;
    member.stayDuration = 8 + Math.random() * 6;
    member.greeted = false;
    nextDepartureAt = elapsed + 3.5 + Math.random() * 4.5;

    if (pick.kind === 'coffee') {
      const spot = z.cafe.spots[pick.idx];
      member.activity = 'coffee';
      member.spotIndex = pick.idx;
      navigateTo(member, [spot], z.cafe.aisleY);
    } else if (pick.kind === 'reading') {
      const spot = z.library.spots[pick.idx];
      member.activity = 'reading';
      member.spotIndex = pick.idx;
      navigateTo(member, [spot], z.library.aisleY);
    } else if (pick.kind === 'noodles') {
      const spot = z.lounge.spots[pick.idx];
      member.activity = 'noodles';
      member.spotIndex = pick.idx;
      navigateTo(member, [{x: spot.x, y: spot.y}], z.lounge.aisleY);
    } else if (pick.kind === 'restroom') {
      member.activity = 'restroom';
      member.spotIndex = 0;
      member.restroomPhase = 'walking_to_door';
      navigateTo(member, [z.restroom.threshold], z.restroom.aisleY);
    } else {
      const zone = z[pick.kind];
      const spot = zone.spots[pick.idx];
      member.activity = pick.kind;
      member.spotIndex = pick.idx;
      navigateTo(member, [{x: spot.x, y: spot.y}], zone.aisleY);
    }
  }

  function stayingWithCompany(member) {
    return members.get(member.employee.id) === member && member.employee.status === 'idle'
      && !member.path.length && (member.activity === 'coffee' || member.activity === 'noodles');
  }

  function reactTogether(first, second, firstAction, secondAction = firstAction) {
    return Math.max(react(first, firstAction), react(second, secondAction));
  }

  function updateEncounter() {
    if (encounter) {
      const {arrived, peer, stage, until} = encounter;
      if (!stayingWithCompany(arrived) || !stayingWithCompany(peer) || arrived.activity !== peer.activity) {
        if (stayingWithCompany(arrived)) arrived.reaction = null;
        if (stayingWithCompany(peer)) peer.reaction = null;
        encounter = null;
      } else if (elapsed >= until) {
        if (stage === 'greeting') {
          encounter.stage = 'opening';
          encounter.until = reactTogether(arrived, peer, 'chat', 'nod');
        } else if (stage === 'opening') {
          encounter.stage = 'replying';
          encounter.until = reactTogether(arrived, peer, 'nod', 'chat');
        } else if (stage === 'replying') {
          encounter.stage = 'finishing';
          encounter.until = reactTogether(arrived, peer, 'happy');
        } else {
          encounter = null;
        }
      }
      return;
    }

    const available = [...members.values()].filter(m => stayingWithCompany(m) && !m.greeted && !m.reaction);
    for (const arrived of available) {
      if (arrived.rest > 1) continue;
      const peer = available.find(m => m !== arrived && m.activity === arrived.activity);
      if (!peer) continue;
      arrived.greeted = peer.greeted = true;
      encounter = {arrived, peer, stage: 'greeting', until: reactTogether(arrived, peer, 'wave', 'surprised')};
      return;
    }
  }

  function stepPath(member, dt, speed) {
    if (member.path.length && elapsed < (member.departAt || 0)) return;
    let remaining = 0;
    for (let i = 0; i < member.path.length; i++) {
      const prev = i === 0 ? member : member.path[i - 1];
      remaining += Math.hypot(member.path[i].x - prev.x, member.path[i].y - prev.y);
    }
    const easedSpeed = remaining < 16 ? speed * Math.max(0.45, remaining / 16) : speed;
    let distance = dt * easedSpeed;
    member.vx = 0;
    member.vy = 0;
    while (distance > 0 && member.path.length) {
      const target = member.path[0];
      const dx = target.x - member.x;
      const dy = target.y - member.y;
      const len = Math.hypot(dx, dy);
      if (len < 0.1) {
        member.path.shift();
        continue;
      }
      member.vx = dx / len;
      member.vy = dy / len;
      const travel = Math.min(distance, len);
      member.x += member.vx * travel;
      member.y += member.vy * travel;
      distance -= travel;
      if (travel >= len - 0.01) member.path.shift();
    }
  }

  function tryStartHandoff() {
    if (handoff || !handoffQueue.length || !animated()) return;
    const leader = [...members.values()].find(m => m.employee.role === 'leader');
    if (!leader) {
      handoffQueue.length = 0;
      return;
    }
    while (handoffQueue.length) {
      const specId = handoffQueue[0];
      const spec = members.get(specId);
      if (!spec || spec === leader || spec.employee.status !== 'idle') {
        handoffQueue.shift();
        continue;
      }
      if (spec.activity === 'restroom') {
        if (spec.restroomPhase === 'entering' || spec.restroomPhase === 'inside') spec.restroomPhase = 'exiting';
        return;
      }
      if (leader.activity === 'restroom') {
        if (leader.restroomPhase === 'entering' || leader.restroomPhase === 'inside') leader.restroomPhase = 'exiting';
        return;
      }
      handoffQueue.shift();
      const leaderDesk = station(leader.slot);
      const deskMode = leader.employee.status === 'running';
      spec.activity = 'handoff';
      spec.reaction = null;
      spec.restroomPhase = null;
      spec.spotIndex = -1;
      spec.rest = 0;
      if (deskMode) {
        navigateTo(spec, [{x: leaderDesk.x + 64, y: leaderDesk.y + 3}], leaderDesk.corridorY);
        handoff = {spec, leader, deskMode: true, stage: 'moving', at: elapsed};
      } else {
        const meetY = leaderDesk.corridorY;
        leader.activity = 'handoff';
        leader.reaction = null;
        leader.restroomPhase = null;
        leader.spotIndex = -1;
        leader.rest = 0;
        navigateTo(spec, [{x: AISLE_MAIN - 16, y: meetY}], meetY);
        navigateTo(leader, [{x: AISLE_MAIN + 16, y: meetY}], meetY);
        handoff = {spec, leader, deskMode: false, stage: 'moving', at: elapsed, meetX: AISLE_MAIN, meetY};
      }
      return;
    }
  }

  function updateHandoff() {
    if (!handoff) return;
    const {spec, leader, deskMode} = handoff;
    if (!members.has(spec.employee.id) || !members.has(leader.employee.id) || spec.employee.status !== 'idle') {
      if (members.has(spec.employee.id)) returnHome(spec);
      if (!deskMode && members.has(leader.employee.id)) returnHome(leader);
      handoff = null;
      return;
    }
    if (!deskMode && leader.employee.status === 'running') {
      returnHome(leader);
      returnHome(spec);
      handoff = null;
      return;
    }
    if (handoff.stage === 'moving') {
      const arrived = !spec.path.length && (deskMode || !leader.path.length);
      if (arrived) {
        handoff.stage = 'clapping';
        handoff.at = elapsed;
      }
      return;
    }
    if (handoff.stage === 'clapping' && elapsed - handoff.at >= 1.45) {
      handoff.stage = 'celebrating';
      handoff.until = !deskMode && leader.employee.status === 'idle'
        ? reactTogether(spec, leader, 'celebrate')
        : react(spec, 'celebrate');
    } else if (handoff.stage === 'celebrating' && elapsed >= handoff.until) {
      returnHome(spec);
      if (!deskMode) returnHome(leader);
      handoff = null;
    }
  }

  function update(member, dt) {
    const z = scene.zones();
    const speed = member.activity === 'handoff' || member.employee.status === 'running' ? 112 : 76;
    stepPath(member, dt, speed);

    if (member.path.length) return;

    if (member.activity === 'restroom') {
      if (member.restroomPhase === 'walking_to_door') {
        if (member.employee.status !== 'idle') {
          returnHome(member);
          return;
        }
        member.restroomPhase = 'entering';
        if (doorOpen > 0.72) setPath(member, [z.restroom.inside]);
        return;
      }
      if (member.restroomPhase === 'entering') {
        if (Math.hypot(member.x - z.restroom.inside.x, member.y - z.restroom.inside.y) < 2) {
          member.restroomPhase = 'inside';
          member.rest = 0;
          member.stayDuration = 4 + Math.random() * 2.5;
        } else if (doorOpen > 0.72) {
          setPath(member, [z.restroom.inside]);
        }
        return;
      }
      if (member.restroomPhase === 'inside') {
        member.rest += dt;
        if (member.rest >= member.stayDuration || member.employee.status !== 'idle') {
          member.restroomPhase = 'exiting';
          member.rest = 0;
        }
        return;
      }
      if (member.restroomPhase === 'exiting') {
        if (Math.hypot(member.x - z.restroom.threshold.x, member.y - z.restroom.threshold.y) < 2) {
          member.restroomPhase = null;
          returnHome(member);
        } else if (doorOpen > 0.72) {
          setPath(member, [z.restroom.threshold]);
        }
        return;
      }
    }

    if (member.activity === 'handoff') return;

    if (member.employee.status !== 'idle') {
      if (member.activity !== 'home') returnHome(member);
      return;
    }

    if (member.reaction) {
      if (elapsed < member.reaction.until) return;
      const {action} = member.reaction;
      member.reaction = null;
      if (action === 'confused' || action === 'sad') {
        startLeisure(member, true);
        return;
      }
    }
    member.rest += dt;
    if (member.activity === 'home') {
      if (member.rest >= member.restDelay) startLeisure(member);
    } else if (member.rest >= (member.stayDuration ?? 9)) {
      returnHome(member);
    }
  }

  function caption(member) {
    const {employee} = member;
    const step = employee.executionStep;
    if (employee.status === 'running') {
      if (step?.kind === 'phase' && Object.hasOwn(phases, step.phase)) return phases[step.phase];
      if (step?.kind === 'tool') {
        const name = toolLabels[step.name] ?? ['工具调用', '工具调用已完成'];
        return step.status === 'failed' ? name[0] + '失败' : name[1];
      }
      return '执行中，等待步骤更新';
    }
    return ({
      queued: '等待轮到我执行',
      waiting_children: '等队友完成后继续',
      cancelling: '正在停止本轮执行',
    })[employee.status] ?? labels[employee.status] ?? labels.unknown;
  }

  function stepTime(member) {
    if (member.employee.status !== 'running') return '';
    const key = member.employee.executionStep?.createdAt ?? '';
    if (member.clockKey !== key) {
      const date = new Date(key);
      member.clockKey = key;
      member.clockText = Number.isFinite(date.getTime())
        ? date.toLocaleTimeString([], {hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false})
        : '';
    }
    return member.clockText;
  }

  function description(member) {
    return [member.employee.name, member.employee.task, caption(member), stepTime(member)].filter(Boolean).join(' · ');
  }

  function clipText(value, width, size) {
    ctx.font = `${size}px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Segoe UI", sans-serif`;
    if (ctx.measureText(value).width <= width) return value;
    const chars = Array.from(value).slice(0, 100);
    while (chars.length && ctx.measureText(chars.join('') + '…').width > width) chars.pop();
    return chars.join('') + '…';
  }

  function drawDeskNameplate(member, highlighted) {
    const desk = station(member.slot);
    const name = clipText(member.employee.name, 126, 11.5);
    const w = Math.max(42, ctx.measureText(name).width + 16);
    const by = desk.y + 13;
    const away = member.activity !== 'home' || member.path.length > 0;
    box(ctx, desk.x - w / 2, by, w, 19, 6, highlighted ? '#1e2c3b' : 'rgba(14, 19, 28, 0.92)');
    strokeBox(ctx, desk.x - w / 2, by, w, 19, 6, highlighted ? '#34d399' : '#2a364a', 1);
    text(ctx, name, desk.x, by + 13.5, away ? '#94a3b8' : '#e2e8f0', 11.5);
  }

  function drawBubble(member, highlighted) {
    if (member.activity === 'restroom' && member.restroomPhase === 'inside') {
      member.bubble = null;
      return;
    }
    const {employee, color} = member;
    const status = employee.status;
    if (status === 'idle' && !highlighted) {
      member.bubble = null;
      return;
    }
    const {x: left, y: top, width} = member.bounds;
    const x = left + width / 2;
    const failed = status === 'running' && employee.executionStep?.kind === 'tool' && employee.executionStep.status === 'failed';
    const accent = failed ? '#fb7185' : waiting.has(status) ? '#fbbf24' : color;
    const w = 166;
    const h = 36;
    const bx = Math.round(Math.max(6, Math.min(WIDTH - w - 6, x - w / 2)));
    const by = Math.max(6, top - h - 4);
    member.bubble = {x: bx, y: by, width: w, height: h};

    box(ctx, bx, by + 2, w, h, 8, 'rgba(0, 0, 0, 0.45)');
    box(ctx, bx, by, w, h, 8, highlighted ? '#1b2636' : 'rgba(18, 25, 36, 0.96)');
    strokeBox(ctx, bx, by, w, h, 8, highlighted ? '#34d399' : '#2e3b50', 1);

    const tip = Math.max(bx + 12, Math.min(bx + w - 12, x));
    ctx.beginPath();
    ctx.moveTo(tip - 4, by + h);
    ctx.lineTo(tip, by + h + 5);
    ctx.lineTo(tip + 4, by + h);
    ctx.fillStyle = highlighted ? '#1b2636' : '#121924';
    ctx.fill();

    oval(ctx, bx + 10, by + 10.5, 2.4, 2.4, accent);
    const title = status === 'idle' ? employee.name : failed ? '步骤失败' : labels[status] ?? labels.unknown;
    text(ctx, clipText(title, 96, 10), bx + 17, by + 13.5, accent, 10, 'left');
    const clock = stepTime(member);
    if (clock) text(ctx, clock, bx + w - 9, by + 13.5, '#7f8ea3', 9.5, 'right');
    const sub = status === 'idle' ? (employee.core || employee.role || '空闲中') : caption(member);
    text(ctx, clipText(sub, w - 18, 11), bx + 9, by + 28.5, '#dce5f2', 11, 'left');
  }

  function within(rect, x, y) {
    return rect && x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height;
  }

  function deskRect(slot) {
    const desk = station(slot);
    return {x: desk.x - 76, y: desk.y - 54, width: 152, height: 88};
  }

  function hit(event) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const x = (event.clientX - rect.left) * WIDTH / rect.width;
    const y = (event.clientY - rect.top) * scene.height() / rect.height;
    return [...members.values()].sort((a, b) => b.y - a.y)
      .find(m => within(m.bounds, x, y) || within(m.bubble, x, y) || within(deskRect(m.slot), x, y)) ?? null;
  }

  function updateHover() {
    const member = pointer ? hit(pointer) : null;
    hoveredId = member?.employee.id ?? null;
    canvas.style.cursor = member ? 'pointer' : 'default';
    canvas.title = member ? description(member) : '点击工位、角色或气泡查看员工档案';
  }

  function paint() {
    if (!initialized || document.hidden) return;
    webm.begin();
    const z = scene.zones();
    const list = [...members.values()];

    const noodleSeats = list
      .filter(m => m.activity === 'noodles' && !m.path.length && m.spotIndex >= 0)
      .map(m => z.lounge.spots[m.spotIndex])
      .filter(Boolean);

    const restroomOccupied = list.some(
      m => m.activity === 'restroom' && ['entering', 'inside', 'exiting'].includes(m.restroomPhase)
    );

    scene.drawBase(elapsed, animated(), {noodleSeats});

    const door = z.restroom.door;
    for (const m of list) {
      if (m.activity === 'restroom' && ['entering', 'exiting', 'inside'].includes(m.restroomPhase)) {
        const highlighted = m.employee.id === (focusedId ?? hoveredId);
        const depthProgress = Math.max(0, Math.min(1, (m.y - z.restroom.inside.y) / (z.restroom.threshold.y - z.restroom.inside.y)));
        m.bounds = drawCharacter(ctx, m, elapsed, animated(), highlighted, {
          alpha: m.restroomPhase === 'inside' ? 0 : 0.35 + 0.65 * depthProgress,
          clipRect: {x: door.x - door.w / 2 - 4, y: door.y - door.h, w: door.w + 8, h: door.h + 22},
        });
      }
    }

    scene.drawRestroomDynamic(ctx, z.restroom, doorOpen, restroomOccupied);

    const rows = Math.max(4, Math.ceil(maxSlot() / COLUMNS));
    const totalSlots = rows * COLUMNS;
    const seatedBySlot = new Map();
    const memberBySlot = new Map();
    const drawItems = [];

    for (const m of list) {
      memberBySlot.set(m.slot, m);
      if (m.activity === 'restroom' && ['entering', 'inside', 'exiting'].includes(m.restroomPhase)) continue;
      if (m.activity === 'home' && !m.path.length) seatedBySlot.set(m.slot, m);
      drawItems.push({kind: 'member', y: m.y, member: m});
    }
    for (let slot = 0; slot < totalSlots; slot++) {
      const desk = station(slot);
      drawItems.push({kind: 'desk', y: desk.y + 0.5, slot, desk});
    }
    drawItems.sort((a, b) => a.y - b.y);

    let handoffPos = null;
    const clapping = handoff?.stage === 'clapping';
    const clapProgress = clapping ? Math.min(1, (elapsed - handoff.at) / 1.45) : 0;
    const clapLift = clapping ? Math.sin(clapProgress * Math.PI) * 12 : 0;

    for (const item of drawItems) {
      if (item.kind === 'desk') {
        const seated = seatedBySlot.get(item.slot);
        const running = seated?.employee.status === 'running';
        scene.drawDeskForeground(ctx, item.desk.x, item.desk.y, running, elapsed, animated());
        const owner = memberBySlot.get(item.slot);
        if (owner) drawDeskNameplate(owner, owner.employee.id === (focusedId ?? hoveredId));
      } else {
        const m = item.member;
        const highlighted = m.employee.id === (focusedId ?? hoveredId);
        const opts = {};
        if (clapping && (m === handoff.spec || m === handoff.leader)) {
          if (handoff.deskMode) {
            if (m === handoff.spec) opts.highFiveSide = -1;
            opts.highFiveLift = m === handoff.spec ? clapLift : 0;
            if (m === handoff.leader) {
              handoffPos = {x: (handoff.spec.x + handoff.leader.x) / 2, y: handoff.leader.y};
            }
          } else {
            opts.highFiveSide = m === handoff.spec ? 1 : -1;
            opts.highFiveLift = clapLift;
            handoffPos = {x: handoff.meetX, y: handoff.meetY};
          }
        }
        m.bounds = drawCharacter(ctx, m, elapsed, animated(), highlighted, opts);
      }
    }

    if (clapping && handoffPos) {
      drawHandoffEffect(ctx, handoffPos.x, handoffPos.y - clapLift, clapProgress);
    }

    webm.end();
    updateHover();
    const highlighted = members.get(focusedId ?? hoveredId);
    for (const m of list) if (m !== highlighted) drawBubble(m, false);
    if (highlighted) drawBubble(highlighted, true);

    for (const m of list) {
      const button = controls.get(m.employee.id);
      if (!button || !m.bounds) continue;
      const {x, y, width, height} = m.bounds;
      button.style.left = `${x / WIDTH * 100}%`;
      button.style.top = `${y / scene.height() * 100}%`;
      button.style.width = `${width / WIDTH * 100}%`;
      button.style.height = `${height / scene.height() * 100}%`;
    }
  }

  function loop(now) {
    frameId = 0;
    if (!active()) return;
    if (now - lastPaint >= 1000 / 30) {
      const dt = lastPaint ? Math.min((now - lastPaint) / 1000, 0.08) : 0;
      lastPaint = now;
      elapsed += dt;

      const doorNeedsOpen = [...members.values()].some(
        m => m.activity === 'restroom' && (m.restroomPhase === 'entering' || m.restroomPhase === 'exiting')
      );
      const targetDoor = doorNeedsOpen ? 1 : 0;
      if (doorOpen < targetDoor) doorOpen = Math.min(1, doorOpen + dt * 4.2);
      else if (doorOpen > targetDoor) doorOpen = Math.max(0, doorOpen - dt * 4.2);

      tryStartHandoff();
      updateHandoff();
      for (const member of members.values()) update(member, dt);
      updateEncounter();
      paint();
    }
    frameId = requestAnimationFrame(loop);
  }

  function syncAnimation() {
    if (frameId) cancelAnimationFrame(frameId);
    frameId = 0;
    lastPaint = 0;
    if (!animated() || document.hidden) webm.pause();
    animationButton.textContent = animated() ? '暂停动画' : '开启动画';
    animationButton.setAttribute('aria-pressed', String(animated()));
    paint();
    if (active()) frameId = requestAnimationFrame(loop);
  }

  function updateControl(member) {
    const id = member.employee.id;
    let button = controls.get(id);
    if (!button) {
      button = document.createElement('button');
      button.type = 'button';
      button.className = 'room-member';
      button.onclick = () => window.workbench.openEmployee(id);
      button.onfocus = () => {
        focusedId = id;
        paint();
        button.scrollIntoView({block: 'nearest', inline: 'nearest'});
      };
      button.onblur = () => {
        focusedId = null;
        paint();
      };
      controls.set(id, button);
    }
    button.setAttribute('aria-label', description(member));
    return button;
  }

  function syncEmployees(data) {
    const employees = data.employees ?? [];
    const next = JSON.stringify(employees);
    if (next === signature) return;
    signature = next;

    const ids = new Set(employees.map(e => e.id));
    for (const id of members.keys()) {
      if (!ids.has(id)) {
        members.delete(id);
        webm.remove(id);
        controls.get(id)?.remove();
        controls.delete(id);
        if (focusedId === id) focusedId = null;
      }
    }

    const occupied = new Set([...members.values()].map(m => m.slot));
    for (const employee of employees) {
      let member = members.get(employee.id);
      if (!member) {
        let slot = 0;
        while (occupied.has(slot)) slot++;
        occupied.add(slot);
        const appearance = slot % palette.length;
        member = {
          employee,
          slot,
          appearance,
          color: palette[appearance],
          seed: hash(employee.id),
          restDelay: rollBreakDelay(true),
          lastLeisure: null,
          vx: 0,
          vy: 0,
        };
        placeAtDesk(member);
        members.set(employee.id, member);
        continue;
      }

      const previous = member.employee;
      member.employee = employee;

      if (
        initialized &&
        employee.role !== 'leader' &&
        activeWorking.has(previous.status) &&
        employee.status === 'idle' &&
        !handoffQueue.includes(employee.id)
      ) {
        handoffQueue.push(employee.id);
      }

      if (previous.status !== employee.status && employee.status !== 'idle') {
        returnHome(member);
      }
    }

    if (scene.resize(maxSlot())) {
      for (const member of members.values()) placeAtDesk(member);
      handoff = null;
      encounter = null;
      doorOpen = 0;
    }

    const running = employees.filter(e => e.status === 'running').length;
    document.getElementById('team-caption').textContent = `${employees.length} 位员工`;
    document.getElementById('running-count').textContent = `${running} 执行中`;
    document.getElementById('waiting-count').textContent = `${employees.filter(e => waiting.has(e.status)).length} 等待`;
    document.getElementById('empty-room').hidden = employees.length > 0;
    canvas.setAttribute(
      'aria-label',
      `像素工作室，${employees.length} 位员工，${running} 位执行中。点击工位、角色或气泡查看员工档案，也可按 Tab 选择。`
    );
    world.style.aspectRatio = `${WIDTH} / ${scene.height()}`;
    fitRoom();

    employees.forEach((employee, index) => {
      const button = updateControl(members.get(employee.id));
      if (memberLayer.children[index] !== button) {
        memberLayer.insertBefore(button, memberLayer.children[index] ?? null);
      }
    });

    initialized = true;
    paint();
    if (active() && !frameId) frameId = requestAnimationFrame(loop);
  }

  function fitRoom() {
    if (!roomScroll) return;
    const rect = roomScroll.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const h = scene.height() || 756;
    const fitW = Math.floor(Math.min(rect.width - 4, (rect.height - 4) * (WIDTH / h)));
    if (fitW > 120) world.style.setProperty('--fit-w', `${fitW}px`);
  }

  function setZoom(value) {
    zoom = Math.max(0.75, Math.min(2, value));
    world.style.setProperty('--zoom', String(zoom));
    document.getElementById('zoom-reset').textContent = `${Math.round(zoom * 100)}%`;
  }

  document.getElementById('zoom-out').onclick = () => setZoom(zoom - 0.25);
  document.getElementById('zoom-in').onclick = () => setZoom(zoom + 0.25);
  document.getElementById('zoom-reset').onclick = () => setZoom(1);
  animationButton.onclick = () => {
    animationOverride = !animated();
    syncAnimation();
  };
  canvas.addEventListener('click', event => {
    const member = hit(event);
    if (member) window.workbench.openEmployee(member.employee.id);
  });
  canvas.addEventListener('mousemove', event => {
    pointer = {clientX: event.clientX, clientY: event.clientY};
    if (!active()) paint();
  });
  canvas.addEventListener('mouseleave', () => {
    pointer = null;
    if (!active()) paint();
  });
  document.addEventListener('visibilitychange', syncAnimation);
  reducedMotion.addEventListener('change', syncAnimation);
  window.addEventListener('resize', () => {
    fitRoom();
    if (initialized) {
      scene.resize(maxSlot());
      paint();
    }
  });
  if (typeof ResizeObserver === 'function' && roomScroll) {
    new ResizeObserver(fitRoom).observe(roomScroll);
  }
  window.addEventListener('pagehide', () => {
    webm.stop();
    if (frameId) cancelAnimationFrame(frameId);
    frameId = 0;
  });
  window.addEventListener('pageshow', syncAnimation);

  scene.onArtReady?.(() => { if (initialized && !active()) paint(); });
  webm.load(() => { if (!active() && !document.hidden) paint(); });
  syncAnimation();
  window.workbench.onData(syncEmployees);
})();
