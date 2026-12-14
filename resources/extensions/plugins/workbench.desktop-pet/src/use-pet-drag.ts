import { invoke } from "./bridge";
import { useEffect, useRef, useState, type PointerEvent } from "react";

type Offset = { x: number; y: number };
type Press = {
  id: number;
  x: number;
  y: number;
  timer?: ReturnType<typeof setTimeout>;
  frame?: number;
  offset?: Offset;
  moving?: boolean;
  pending?: boolean;
  active?: boolean;
};

export function usePetDrag(onLand: () => void, onError: () => void) {
  const [dragging, setDragging] = useState(false);
  const press = useRef<Press>(undefined);
  const skipClick = useRef(false);

  useEffect(
    () => () => {
      clearTimeout(press.current?.timer);
      if (press.current?.frame !== undefined)
        cancelAnimationFrame(press.current.frame);
      press.current = undefined;
    },
    [],
  );

  function finish(current: Press, land: boolean) {
    if (press.current !== current) return;
    clearTimeout(current.timer);
    if (current.frame !== undefined) cancelAnimationFrame(current.frame);
    press.current = undefined;
    if (!current.active) return;
    setDragging(false);
    if (land) onLand();
  }

  function move(current: Press) {
    if (
      press.current !== current ||
      !current.offset ||
      current.moving ||
      current.frame !== undefined
    )
      return;
    current.frame = requestAnimationFrame(() => {
      current.frame = undefined;
      if (press.current !== current) return;
      current.pending = false;
      current.moving = true;
      void invoke("window.drag", { offset: current.offset })
        .then(() => {
          current.moving = false;
          if (current.pending) move(current);
        })
        .catch(() => {
          if (press.current !== current) return;
          finish(current, false);
          onError();
        });
    });
  }

  function pointerEnd(event: PointerEvent<HTMLButtonElement>) {
    const current = press.current;
    if (current?.id === event.pointerId) finish(current, true);
  }

  return {
    dragging,
    consumeClick: () => {
      const suppress = skipClick.current;
      skipClick.current = false;
      return suppress;
    },
    handlers: {
      onPointerDown(event: PointerEvent<HTMLButtonElement>) {
        if (event.button !== 0 || !event.isPrimary || press.current) return;
        skipClick.current = false;
        event.currentTarget.setPointerCapture(event.pointerId);
        const current: Press = {
          id: event.pointerId,
          x: event.clientX,
          y: event.clientY,
        };
        const anchor = invoke<Offset>("window.drag", { offset: null }).catch(
          () => undefined,
        );
        press.current = current;
        current.timer = setTimeout(() => {
          if (press.current !== current) return;
          current.active = true;
          skipClick.current = true;
          setDragging(true);
          void anchor.then((offset) => {
            if (press.current !== current) return;
            if (!offset) {
              finish(current, false);
              onError();
              return;
            }
            current.offset = offset;
            if (current.pending) move(current);
          });
        }, 420);
      },
      onPointerMove(event: PointerEvent<HTMLButtonElement>) {
        const current = press.current;
        if (current?.id !== event.pointerId) return;
        current.pending = true;
        if (current.active) {
          move(current);
        } else if (
          Math.hypot(event.clientX - current.x, event.clientY - current.y) > 8
        ) {
          skipClick.current = true;
        }
      },
      onPointerUp: pointerEnd,
      onPointerCancel: pointerEnd,
      onLostPointerCapture: pointerEnd,
    },
  };
}
