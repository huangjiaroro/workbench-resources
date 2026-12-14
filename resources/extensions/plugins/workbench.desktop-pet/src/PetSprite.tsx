import { useEffect, useRef, useState } from "react";
import {
  petClips,
  petFrameMs,
  petFrameSize,
  petPoster,
  type PetSequence,
} from "./pet-animations";

function loadAtlas(id: string) {
  const clip = petClips.get(id);
  if (!clip?.url) return Promise.resolve(null);
  const image = new Image();
  image.src = clip.url;
  return image.decode().then(
    () => ({ image, clip }),
    () => null,
  );
}

export function PetSprite({
  steps,
  reduceMotion,
  onComplete,
}: {
  steps: PetSequence;
  reduceMotion: boolean;
  onComplete?: () => void;
}) {
  const surface = useRef<HTMLCanvasElement>(null);
  const complete = useRef(onComplete);
  const [hasFrame, setHasFrame] = useState(false);
  useEffect(() => {
    complete.current = onComplete;
  }, [onComplete]);
  useEffect(() => {
    const context = surface.current?.getContext("2d");
    if (!context || !steps.length) return;
    let stopped = false;
    let delay: ReturnType<typeof setTimeout>;
    let preparation: Promise<Awaited<ReturnType<typeof loadAtlas>>> | undefined;

    async function playStep(index: number) {
      const step = steps[index];
      const [id, plays, reverse] =
        typeof step === "string" ? ([step, 1] as const) : step;
      const atlas = await (preparation ?? loadAtlas(id));
      if (stopped) return;
      if (!atlas) {
        setHasFrame(false);
        complete.current?.();
        return;
      }
      const { image, clip } = atlas;
      const next = index + 1 < steps.length ? index + 1 : null;
      if (next !== null) {
        const step = steps[next];
        const nextId = typeof step === "string" ? step : step[0];
        preparation =
          nextId === id ? Promise.resolve(atlas) : loadAtlas(nextId);
      } else preparation = undefined;
      const finish = () => {
        if (next === null) complete.current?.();
        else void playStep(next);
      };
      let drawn = -1;
      function draw(position: number) {
        const frame = reverse ? clip.frames - 1 - position : position;
        if (frame === drawn || !context) return;
        drawn = frame;
        const x = (frame % clip.columns) * petFrameSize;
        const y = Math.floor(frame / clip.columns) * petFrameSize;
        context.clearRect(0, 0, petFrameSize, petFrameSize);
        context.drawImage(
          image,
          x,
          y,
          petFrameSize,
          petFrameSize,
          0,
          0,
          petFrameSize,
          petFrameSize,
        );
      }
      const frameCount = clip.frames * plays;
      draw(reduceMotion ? clip.frames - 1 : 0);
      setHasFrame(true);
      if (reduceMotion) {
        if (
          Number.isFinite(frameCount) &&
          (next !== null || complete.current)
        ) {
          const poseMs = Math.min(
            6_000,
            Math.max(1_500, frameCount * petFrameMs),
          );
          delay = setTimeout(finish, poseMs);
        }
        return;
      }
      const start = performance.now();
      function tick() {
        const frame = Math.floor((performance.now() - start) / petFrameMs);
        if (frame >= frameCount) {
          draw(clip.frames - 1);
          finish();
        } else {
          draw(frame % clip.frames);
          const nextFrame = start + (frame + 1) * petFrameMs;
          delay = setTimeout(
            tick,
            Math.max(1, Math.ceil(nextFrame - performance.now())),
          );
        }
      }
      // A visible desktop overlay may not receive animation-frame callbacks from its WebView.
      delay = setTimeout(tick, petFrameMs);
    }

    void playStep(0);
    return () => {
      stopped = true;
      clearTimeout(delay);
    };
  }, [steps, reduceMotion]);
  return (
    <span className="pet-sprite" aria-hidden="true">
      {!hasFrame && <img src={petPoster} alt="" />}
      <canvas ref={surface} width={petFrameSize} height={petFrameSize} />
    </span>
  );
}
