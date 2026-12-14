import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { desktop, shared, buildModule, parentBridge } from "./module.mjs";

const { act, createElement } = desktop("react");
const { createRoot } = desktop("react-dom/client");
const { JSDOM } = shared("jsdom");

test("the desktop pet can be moved after a long press with early pointer movement", async (t) => {
  const dom = new JSDOM('<div id="root"></div>');
  const { window } = dom;
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const globals = {
    window,
    document: window.document,
    isTauri: true,
    IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: (callback) => setTimeout(callback, 16),
    cancelAnimationFrame: clearTimeout,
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

  const anchor = { x: 35, y: 47 };
  const moves = [];
  let clicks = 0;
  let landings = 0;
  window.desktopFixture = {
    async invoke(command, { offset }) {
      assert.equal(command, "window.drag");
      if (offset) moves.push(offset);
      return anchor;
    },
  };
  window.HTMLButtonElement.prototype.setPointerCapture = () => {};

  const module = { exports: {} };
  runInNewContext(await buildModule("use-pet-drag.ts"), {
    module,
    exports: module.exports,
    require: desktop,
    window,
    parent: parentBridge(window),
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
    setTimeout,
    clearTimeout,
  });
  const { usePetDrag } = module.exports;

  function Pet() {
    const drag = usePetDrag(
      () => {
        landings++;
      },
      () => assert.fail("native drag failed"),
    );
    return createElement("button", {
      ...drag.handlers,
      "data-dragging": String(drag.dragging),
      onClick: () => {
        if (!drag.consumeClick()) clicks++;
      },
    });
  }

  const root = createRoot(window.document.getElementById("root"));
  try {
    await act(() => root.render(createElement(Pet)));
    const button = window.document.querySelector("button");
    const pointer = (type, clientX) =>
      button.dispatchEvent(
        new window.PointerEvent(type, {
          bubbles: true,
          isPrimary: true,
          pointerId: 1,
          clientX,
        }),
      );

    await act(() => {
      pointer("pointerdown", 35);
      pointer("pointermove", 50);
      t.mock.timers.tick(419);
    });
    assert.equal(button.dataset.dragging, "false");
    assert.deepEqual(moves, []);

    await act(() => t.mock.timers.tick(1));
    assert.equal(button.dataset.dragging, "true");
    await act(() => t.mock.timers.tick(16));
    assert.deepEqual(moves, [anchor]);

    await act(() => {
      pointer("pointerup", 50);
      button.click();
    });
    assert.equal(button.dataset.dragging, "false");
    assert.equal(landings, 1);
    assert.equal(clicks, 0);

    await act(() => {
      pointer("pointerdown", 35);
      pointer("pointerup", 35);
      button.click();
      t.mock.timers.tick(420);
    });
    assert.equal(clicks, 1);
    assert.deepEqual(moves, [anchor]);
  } finally {
    await act(() => root.unmount());
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
    window.close();
  }
});
