import { invoke } from "./bridge";
import type { PetSize } from "./use-pet-size";
export async function applyPetLayout({
  layout,
  boardHeight,
  percent,
}: {
  layout: string;
  boardHeight: number | null;
  percent: number;
}): Promise<PetSize> {
  const area = await invoke<{ width: number; height: number }>(
    "window.metrics",
  );
  const panel =
    layout === "size_menu"
      ? [212, 86]
      : layout === "board"
        ? [338, Math.min(300, Math.max(48, boardHeight ?? 173)) + 6]
        : layout === "bubble"
          ? [292, 100]
          : [0, 0];
  const maximum = Math.max(
    1,
    Math.floor(
      (Math.min(area.width - 8, area.height - 14 - Math.max(panel[1], 86)) *
        100) /
        140,
    ),
  );
  const applied = Math.min(maximum, Math.max(Math.min(60, maximum), percent)),
    sprite = (140 * applied) / 100;
  const width = Math.max(sprite + 8, panel[0]),
    height = sprite + 14 + panel[1];
  await invoke("window.layout", {
    width,
    height,
    anchorX: width - sprite / 2,
    anchorY: height,
  });
  return { percent: applied, maxPercent: maximum };
}
