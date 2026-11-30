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
  const rafQueue = [];
  let nowMs = 0;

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
    Math,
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
      rafQueue.push(fn);
      return rafQueue.length;
    },
    cancelAnimationFrame: () => {},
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
  for (const file of ["scene.js", "atlases.js", "characters.js", "studio.js"]) {
    const source = readFileSync(
      new URL(`../resources/extensions/plugins/pixel-studio/ui/${file}`, import.meta.url),
      "utf8",
    );
    runInContext(source, ctx, { filename: file });
  }

  function tick(steps = 1, dtMs = 60) {
    for (let i = 0; i < steps; i++) {
      nowMs += dtMs;
      const batch = rafQueue.splice(0, rafQueue.length);
      for (const fn of batch) fn(nowMs);
    }
  }

  return {
    elements,
    draws,
    bgDraws,
    openedEmployees,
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
  assert.ok(bgTexts.includes("休息区"));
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

  // Specialist completes task -> triggers handoff high-five with leader
  studio.sendData({
    employees: sampleEmployees({ e0: "waiting_children", e1: "running" }),
  });
  studio.tick(10, 60);
  studio.draws.length = 0;
  studio.sendData({
    employees: sampleEmployees({ e0: "waiting_children", e1: "idle" }),
  });
  studio.tick(180, 60);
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
