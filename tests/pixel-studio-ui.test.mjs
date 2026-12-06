import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";

function makeCanvasContext(draws) {
  return {
    font: "",
    textAlign: "center",
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "butt",
    globalAlpha: 1,
    imageSmoothingQuality: "low",
    setTransform() {},
    createLinearGradient() {
      return { addColorStop() {} };
    },
    createRadialGradient() {
      return { addColorStop() {} };
    },
    fillRect(...args) {
      draws.push({ op: "fillRect", args });
    },
    drawImage(...args) {
      draws.push({ op: "drawImage", args });
    },
    beginPath() {},
    roundRect(...args) {
      draws.push({ op: "roundRect", args });
    },
    rect(...args) {
      draws.push({ op: "rect", args });
    },
    ellipse(...args) {
      draws.push({ op: "ellipse", args });
    },
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    fill() {},
    stroke() {},
    clip() {},
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    scale() {},
    fillText(value, x, y) {
      draws.push({ op: "fillText", value, x, y });
    },
    measureText(value) {
      return { width: String(value).length * 7 };
    },
  };
}

class MockElement {
  constructor(id) {
    this.id = id;
    this.children = [];
    this.styleProps = {};
    this.style = {
      setProperty: (k, v) => {
        this.styleProps[k] = v;
      },
    };
    this.attributes = {};
    this.listeners = {};
    this.textContent = "";
    this.hidden = false;
    this.width = 820;
    this.height = 756;
  }
  setAttribute(k, v) {
    this.attributes[k] = String(v);
  }
  getAttribute(k) {
    return this.attributes[k];
  }
  addEventListener(name, fn) {
    (this.listeners[name] ??= []).push(fn);
  }
  insertBefore(node, ref) {
    const idx = this.children.indexOf(node);
    if (idx >= 0) this.children.splice(idx, 1);
    const refIdx = ref ? this.children.indexOf(ref) : -1;
    if (refIdx >= 0) this.children.splice(refIdx, 0, node);
    else this.children.push(node);
  }
  remove() {}
  scrollIntoView() {}
  getBoundingClientRect() {
    return { left: 0, top: 0, width: 820, height: this.height };
  }
}

const { actions: clips } = JSON.parse(readFileSync(
  new URL("../resources/plugin-sources/pixel-studio/assets/characters/character-01/manifest.json", import.meta.url),
  "utf8",
));

function mountStudio() {
  const draws = [];
  const bgDraws = [];
  const elements = new Map();
  for (const id of [
    "room",
    "members",
    "room-world",
    "animation-toggle",
    "team-caption",
    "running-count",
    "waiting-count",
    "empty-room",
    "zoom-out",
    "zoom-in",
    "zoom-reset",
  ]) {
    const el = new MockElement(id);
    if (id === "room") {
      el.getContext = () => makeCanvasContext(draws);
    }
    elements.set(id, el);
  }

  let onDataCb = null;
  const openedEmployees = [];
  const rafQueue = new Map();
  const reactions = new Map();
  const seen = new Set();
  let nextFrame = 0;
  let nowMs = 0;
  let seed = 8128;
  let pauseCount = 0;

  class MockImage {
    constructor() {
      this.naturalWidth = 1024;
      this.naturalHeight = 1024;
      this.listeners = {};
    }
    addEventListener(name, fn) {
      (this.listeners[name] ??= []).push(fn);
    }
    set src(val) {
      this._src = val;
    }
  }

  const roomScroll = new MockElement("room-scroll");
  roomScroll.getBoundingClientRect = () => ({ left: 0, top: 0, width: 760, height: 820 });
  const sandbox = {
    Math: Object.create(Math, {
      random: { value: () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296 },
    }),
    Date,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    JSON,
    Infinity,
    Image: MockImage,
    ResizeObserver: class {
      observe() {}
    },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    requestAnimationFrame: (fn) => {
      rafQueue.set(++nextFrame, fn);
      return nextFrame;
    },
    cancelAnimationFrame: (id) => rafQueue.delete(id),
    document: {
      hidden: false,
      getElementById: (id) => elements.get(id) ?? null,
      querySelector: (sel) => (sel === ".room-scroll" ? roomScroll : null),
      createElement: (tag) => {
        const el = new MockElement(tag);
        if (tag === "canvas") {
          el.getContext = () => makeCanvasContext(bgDraws);
        }
        return el;
      },
      addEventListener() {},
    },
    window: null,
    PixelStudioWebM: {
      load() {},
      begin() { reactions.clear(); },
      end() {},
      departureDelay() { return 0; },
      duration(_member, action) { return clips[action].durationSeconds; },
      draw(_ctx, member, _x, _y, _height, _animated, options) {
        if (member.reaction) {
          reactions.set(member.employee.id, member.reaction.action);
          seen.add(member.reaction.action);
        }
        if (options.highFiveSide) seen.add("highfive");
        return true;
      },
      pause() { pauseCount++; },
      remove() {},
      stop() {},
    },
  };
  sandbox.window = sandbox;
  sandbox.window.addEventListener = () => {};
  sandbox.window.devicePixelRatio = 1;
  sandbox.window.workbench = {
    onData(cb) {
      onDataCb = cb;
    },
    openEmployee(id) {
      openedEmployees.push(id);
    },
  };

  const ctx = createContext(sandbox);
  for (const file of ["scene.js", "characters.js", "studio.js"]) {
    const source = readFileSync(
      new URL(`../resources/extensions/plugins/pixel-studio/ui/${file}`, import.meta.url),
      "utf8",
    );
    runInContext(source, ctx, { filename: file });
  }

  function tick(steps = 1, dtMs = 60) {
    for (let i = 0; i < steps; i++) {
      nowMs += dtMs;
      const batch = [...rafQueue.values()];
      rafQueue.clear();
      if (batch.length) draws.length = 0;
      for (const fn of batch) fn(nowMs);
    }
  }

  return {
    elements,
    draws,
    bgDraws,
    openedEmployees,
    reactions,
    seen,
    pauseCount: () => pauseCount,
    sendData: (data) => onDataCb(data),
    tick,
    aspectRatio: () => elements.get("room-world").style.aspectRatio,
  };
}

const sampleEmployees = (overrides = {}) => [
  { id: "e0", name: "主创", role: "leader", status: overrides.e0 ?? "idle" },
  { id: "e1", name: "编剧", role: "writer", status: overrides.e1 ?? "idle" },
  { id: "e2", name: "创作研究员", role: "researcher", status: overrides.e2 ?? "idle" },
  { id: "e3", name: "视觉设计师", role: "visual", status: overrides.e3 ?? "idle" },
  { id: "e4", name: "分镜导演", role: "director", status: overrides.e4 ?? "idle" },
  { id: "e5", name: "AI 视频制作人", role: "video", status: overrides.e5 ?? "idle" },
  { id: "e6", name: "音乐制作人", role: "music", status: overrides.e6 ?? "idle" },
  { id: "e7", name: "后期制作人", role: "post", status: overrides.e7 ?? "idle" },
];

test("pixel-studio uses dark theme and portrait 2-column layout without light-dark fallback", () => {
  const css = readFileSync(
    new URL("../resources/extensions/plugins/pixel-studio/ui/studio.css", import.meta.url),
    "utf8",
  );
  assert.equal(css.includes("light-dark("), false);
  assert.match(css, /color-scheme:\s*dark;/);

  const studio = mountStudio();
  studio.sendData({ employees: sampleEmployees({ e0: "running", e1: "running" }) });
  assert.equal(studio.aspectRatio(), "820 / 756");
  assert.equal(studio.elements.get("room-world").styleProps["--fit-w"], "756px");
  assert.equal(studio.elements.get("running-count").textContent, "2 执行中");
  assert.equal(studio.elements.get("members").children.length, 8);

  // Clicking an employee button opens that employee profile
  studio.elements.get("members").children[2].onclick();
  assert.deepEqual(studio.openedEmployees, ["e2"]);
});

test("pixel-studio caps concurrent resting at 3, keeps desk nameplates anchored, and triggers handoff", () => {
  const studio = mountStudio();
  studio.sendData({
    employees: sampleEmployees(),
  });

  // Background draws all 4 right-side zones
  const bgTexts = studio.bgDraws.filter((d) => d.op === "fillText").map((d) => d.value);
  assert.ok(bgTexts.includes("图书角"));
  assert.ok(bgTexts.includes("共享休闲区"));
  assert.ok(bgTexts.includes("茶歇区"));
  assert.ok(bgTexts.includes("洗手间"));
  assert.ok(bgTexts.includes("咖啡角"));

  // Advance ~90s and check that at every painted frame, at most 3 employees are away from desks (x > 460)
  // while all 8 workstation nameplates remain anchored at desk x coordinates (142 or 396)
  for (let step = 0; step < 30; step++) {
    studio.tick(49, 60);
    studio.draws.length = 0;
    studio.tick(1, 60);
    const awayCount = studio.elements
      .get("members")
      .children.filter((btn) => parseFloat(btn.style.left) > 54).length;
    assert.ok(awayCount <= 3, `expected at most 3 resting employees, got ${awayCount}`);
    const deskNames = studio.draws.filter(
      (d) => d.op === "fillText" && (d.x === 142 || d.x === 396),
    );
    assert.equal(deskNames.length, 8);
  }

  // A specialist returns from active work and plays the existing handoff with the leader.
  studio.sendData({
    employees: sampleEmployees({ e0: "waiting_children", e1: "running" }),
  });
  studio.tick(10, 60);
  studio.draws.length = 0;
  studio.sendData({
    employees: sampleEmployees({ e0: "waiting_children", e1: "idle" }),
  });
  studio.tick(180, 60);
  assert.ok(studio.seen.has("highfive"));
  assert.ok(studio.seen.has("celebrate"));
  const btn0Left = parseFloat(studio.elements.get("members").children[0].style.left);
  const btn1Left = parseFloat(studio.elements.get("members").children[1].style.left);
  assert.ok(Number.isFinite(btn0Left) && Number.isFinite(btn1Left));

  // Interrupting running state returns cleanly to desk
  studio.sendData({
    employees: sampleEmployees({ e0: "running", e1: "running", e2: "running" }),
  });
  studio.tick(200, 60);
  assert.equal(studio.elements.get("running-count").textContent, "3 执行中");
});

test("pixel-studio reacts to workroom encounters and available seats; task updates interrupt reactions", () => {
  const studio = mountStudio();
  studio.sendData({ employees: sampleEmployees() });
  const expected = ["wave", "surprised", "chat", "nod", "happy", "confused", "sad"];
  for (let step = 0; step < 320 && !expected.every(action => studio.seen.has(action)); step++) {
    studio.tick(60, 80);
  }
  assert.deepEqual(expected.filter(action => !studio.seen.has(action)), []);

  for (let step = 0; step < 320 && !studio.reactions.size; step++) studio.tick(1, 80);
  assert.ok(studio.reactions.size, "expected a scene reaction in progress");
  const [id] = studio.reactions.keys();
  const positions = studio.elements.get("members").children.map(button => button.style.left);
  studio.elements.get("animation-toggle").onclick();
  studio.tick(30);
  assert.ok(studio.pauseCount() > 0);
  assert.deepEqual(studio.elements.get("members").children.map(button => button.style.left), positions);
  studio.sendData({ employees: sampleEmployees({ [id]: "running" }) });
  assert.equal(studio.reactions.has(id), false);
  assert.equal(studio.elements.get("running-count").textContent, "1 执行中");
});

function mountPlayer({ failingAction, nativeAlpha = false, holdAction } = {}) {
  const opened = [];
  const released = [];
  const held = [];
  let videoWidth = nativeAlpha ? 192 : 384;
  let outputPixels;

  class Video extends EventTarget {
    paused = true;
    ended = false;
    currentTime = 0;
    readyState = 2;
    videoHeight = 272;
    get videoWidth() { return videoWidth; }
    set src(value) {
      assert.ok(value.startsWith('data:video/webm;base64,'));
      this.action = Buffer.from(value.split(',')[1], 'base64').toString().split('@')[0];
      opened.push(this);
      const load = () => this.dispatchEvent(new Event(this.action === failingAction ? "error" : "loadeddata"));
      if (this.action === holdAction) held.push(load);
      else queueMicrotask(load);
    }
    pause() { this.paused = true; }
    play() {
      this.paused = false;
      return Promise.resolve();
    }
    removeAttribute(name) {
      assert.equal(name, "src");
      released.push(this.action);
    }
    load() {}
  }

  const compositor = {
    canvas: {},
    clearRect() {},
    drawImage(video) { this.video = video; },
    getImageData(x) {
      const rgba = x ? [0, 0, 0, 255, 123, 123, 123, 255] : [15, 45, 90, 255, 28, 64, 42, 255];
      return { data: new Uint8ClampedArray(rgba) };
    },
    putImageData(image) { outputPixels = [...image.data]; },
  };
  const assets = {
    "character-01": {
      format: nativeAlpha ? 2 : 1,
      canvas: [192, 272],
      anchor: [96, 250],
      characterHeight: 230,
      actions: Object.fromEntries(["seated-idle", "stand-up", "walk", "wave", "typing", "think", "idle"].map(name => {
        const src = value => "data:video/webm;base64," + Buffer.from(value).toString("base64");
        const entry = { ...clips[name], src: src(name) };
        return [name, name === holdAction ? [entry, { ...entry, id: "alternate", src: src(`${name}@alternate`) }] : entry];
      })),
    },
  };
  const context = createContext({
    window: { PixelStudioWebMAssets: assets },
    document: {
      hidden: false,
      createElement(tag) {
        return tag === "video" ? new Video() : { getContext: () => compositor };
      },
    },
  });
  runInContext(readFileSync(
    new URL("../resources/extensions/plugins/pixel-studio/ui/webm-player.js", import.meta.url), "utf8",
  ), context);
  const player = context.window.PixelStudioWebM;
  const member = { employee: { id: "e0", status: "idle" }, appearance: 0, activity: "home", seed: 0, path: [] };
  const draws = [];
  const canvas = makeCanvasContext(draws);
  async function frame(animated = true, members = [member]) {
    draws.length = 0;
    player.begin();
    for (const actor of members) player.draw(canvas, actor, 100, 100, 78, animated, {}, 0);
    player.end();
    await new Promise(resolve => setImmediate(resolve));
    return draws.at(-1)?.args[0] === compositor.canvas ? compositor.video : undefined;
  }

  return { player, member, frame, opened, released, finishLoading: () => held.splice(0).forEach(load => load()),
    setWidth: value => { videoWidth = value; }, pixels: () => outputPixels };
}

test("pixel-studio player composes packed WebM alpha, holds its paused frame, and unloads clips", async () => {
  const { player, member, frame, opened, released, setWidth, pixels } = mountPlayer();
  await frame(false);
  const pausedImage = await frame(false);
  assert.equal(opened.length, 1);
  assert.equal(opened[0].action, "seated-idle");
  assert.deepEqual(pixels(), [15, 45, 90, 0, 28, 64, 42, 123]);
  assert.ok(pausedImage.paused);
  assert.equal(await frame(false), pausedImage);

  member.reaction = { action: "wave" };
  await frame();
  await frame();
  const wave = await frame();
  assert.equal(wave.action, "wave");

  member.employee.status = "running";
  await frame();
  await frame();
  const typing = await frame();
  assert.equal(typing.action, "typing");
  player.stop();
  assert.deepEqual(released.sort(), opened.map(clip => clip.action).sort());

  setWidth(192);
  await frame(false);
  assert.equal(await frame(false), undefined);
  player.stop();
  assert.deepEqual(released.sort(), opened.map(clip => clip.action).sort());
});

test("pixel-studio opens only the actions in use for eight employees and releases the superseded clips", async () => {
  const { player, member, frame, opened, released } = mountPlayer({ nativeAlpha: true });
  const team = Array.from({ length: 8 }, (_, index) => ({
    ...member, employee: { id: `e${index}`, status: "idle" }, appearance: index,
  }));
  await frame(true, team);
  await frame(true, team);
  await frame(true, team);
  assert.deepEqual(opened.map(clip => clip.action), Array(8).fill("seated-idle"));
  assert.equal(released.length, 0);

  team.forEach(actor => { actor.employee.status = "running"; });
  await frame(true, team);
  assert.deepEqual(opened.slice(8).map(clip => clip.action), Array(8).fill("typing"));
  await frame(true, team);
  await frame(true, team);
  assert.deepEqual(released, Array(8).fill("seated-idle"));
  assert.equal(opened.length - released.length, 8);
  assert.equal(opened.filter(clip => !clip.paused).length, 8);
  player.stop();
  assert.equal(opened.length, released.length);
});

test("pixel-studio keeps the chosen action variant while its video is loading", async () => {
  const { member, frame, opened, released, finishLoading } = mountPlayer({ holdAction: "typing" });
  await frame();
  await frame();
  await frame();
  member.employee.status = "running";
  for (let i = 0; i < 5; i++) assert.equal((await frame()).action, "seated-idle");
  assert.deepEqual(opened.map(video => video.action), ["seated-idle", "typing"]);
  finishLoading();
  await frame();
  assert.equal((await frame()).action, "typing");
  assert.deepEqual(released, ["seated-idle"]);
});

test("pixel-studio resumes a paused transition from its current time before switching actions", async () => {
  const { player, member, frame, opened } = mountPlayer();
  await frame(false);
  await frame(false);

  member.activity = "coffee";
  member.path = [{ x: 200, y: 100 }];
  await frame();
  await frame();
  const transition = await frame();
  assert.equal(transition.action, "stand-up");
  transition.currentTime = 0.25;
  player.pause();
  assert.equal(await frame(false), transition);
  assert.equal(transition.paused, true);

  assert.equal(await frame(), transition);
  assert.equal(transition.paused, false);
  assert.equal(transition.currentTime, 0.25);

  transition.ended = true;
  transition.pause();
  await frame();
  const walking = await frame();
  assert.equal(walking.action, "walk");
});

test("pixel-studio plays the target action when its transition fails to load", async () => {
  const { member, frame, opened } = mountPlayer({ failingAction: "stand-up" });
  await frame(false);
  const seated = await frame(false);

  member.activity = "coffee";
  member.path = [{ x: 200, y: 100 }];
  assert.equal(await frame(), seated);
  await frame();
  const walking = await frame();
  assert.equal(walking.action, "walk");
  assert.equal(walking.paused, false);
  assert.deepEqual(opened.map(clip => clip.action), ["seated-idle", "stand-up", "walk"]);
});
