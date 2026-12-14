import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

import { desktop, shared, buildModule, parentBridge } from "./module.mjs";
const { createElement, act } = desktop("react"),
  { createRoot } = desktop("react-dom/client"),
  { JSDOM } = shared("jsdom");

let component;
async function fixture(t, reduceMotion, run) {
  component ??= await buildModule("DesktopPet.tsx");

  const dom = new JSDOM('<div id="root"></div>', {
    url: "http://fixture.local",
  });
  const { window } = dom;
  const globals = {
    window,
    document: window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const saved = Object.keys(globals).map((key) => [
    key,
    Object.getOwnPropertyDescriptor(globalThis, key),
  ]);
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, {
      value,
      configurable: true,
      writable: true,
    });
  }

  window.matchMedia = () => ({
    matches: reduceMotion,
    addEventListener() {},
    removeEventListener() {},
  });
  window.desktopFixture = {
    async invoke(command) {
      if (command === "extension.call")
        return { cursor: 0, more: false, working: false, notices: [] };
      if (command === "window.metrics") return { width: 1280, height: 900 };
      if (command === "window.layout") return;
    },
  };
  const frames = [];
  window.HTMLCanvasElement.prototype.getContext = () => ({
    clearRect() {},
    drawImage(image, x, y) {
      frames.push({ atlas: image.src, x, y });
    },
  });

  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 0 });
  const module = { exports: {} };
  runInNewContext(component, {
    module,
    exports: module.exports,
    require: desktop,
    window,
    parent: parentBridge(window),
    document: window.document,
    performance: { now: () => Date.now() },
    setTimeout,
    clearTimeout,
    Image: class {
      async decode() {}
    },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame() {},
  });
  const root = createRoot(window.document.getElementById("root"));
  try {
    await act(() => root.render(createElement(module.exports)));
    await run(frames, (ms) => act(() => t.mock.timers.tick(ms)));
  } finally {
    await act(() => root.unmount());
    window.close();
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
}

test("an idle pet advances without a window redraw callback or pointer input", async (t) => {
  await fixture(t, false, async (frames, advance) => {
    assert.match(frames.at(-1).atlas, /idle_blink/);
    const initial = frames.at(-1);
    await advance(80);
    assert.notDeepEqual(frames.at(-1), initial);
    await advance(9_000);
    assert.match(frames.at(-1).atlas, /idle_drowsy/);
  });
});

test("reduced motion rotates through static idle poses without frame animation", async (t) => {
  await fixture(t, true, async (frames, advance) => {
    const initial = frames.at(-1);
    assert.match(initial.atlas, /idle_blink/);
    await advance(2_000);
    assert.deepEqual(frames, [initial]);
    await advance(4_000);
    assert.match(frames.at(-1).atlas, /idle_drowsy/);
    await advance(4_000);
    assert.match(frames.at(-1).atlas, /idle_blink/);
    await advance(6_000);
    assert.match(frames.at(-1).atlas, /book_close_hug/);
    await advance(2_000);
    assert.match(frames.at(-1).atlas, /idle_blink/);
  });
});
