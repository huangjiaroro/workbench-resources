import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

const minimumSize = 60;

export type PetSize = { percent: number; maxPercent: number };

export function usePetSize() {
  const [open, setOpen] = useState(false);
  const [resizing, setResizing] = useState(false);
  const [requested, setRequested] = useState(100);
  const [applied, setApplied] = useState<PetSize>({
    percent: 100,
    maxPercent: 100,
  });
  const press = useRef<{ id: number; x: number; y: number; percent: number }>(
    undefined,
  );

  function close() {
    press.current = undefined;
    setResizing(false);
    setOpen(false);
  }

  function fit(percent: number) {
    return Math.min(applied.maxPercent, Math.max(minimumSize, percent));
  }

  function end(event: PointerEvent<HTMLButtonElement>) {
    if (press.current?.id === event.pointerId) close();
  }

  return {
    open,
    resizing,
    requested,
    applied,
    setApplied,
    close,
    show: () => setOpen(true),
    choose(percent: number) {
      setRequested(percent);
      close();
    },
    handle: {
      onPointerDown(event: PointerEvent<HTMLButtonElement>) {
        if (event.button !== 0 || !event.isPrimary || press.current) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        press.current = {
          id: event.pointerId,
          x: event.screenX,
          y: event.screenY,
          percent: applied.percent,
        };
        setResizing(true);
      },
      onPointerMove(event: PointerEvent<HTMLButtonElement>) {
        const start = press.current;
        if (start?.id !== event.pointerId) return;
        // The top-right corner travels half as far horizontally as it does vertically.
        const delta =
          (event.screenX - start.x - 2 * (event.screenY - start.y)) / 3.5;
        setRequested(fit(Math.round(start.percent + delta)));
      },
      onPointerUp: end,
      onPointerCancel: end,
      onLostPointerCapture: end,
      onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
        if (event.key === "ArrowUp" || event.key === "ArrowRight") {
          event.preventDefault();
          setRequested(fit(applied.percent + 10));
        } else if (event.key === "ArrowDown" || event.key === "ArrowLeft") {
          event.preventDefault();
          setRequested(fit(applied.percent - 10));
        }
      },
    },
  };
}
