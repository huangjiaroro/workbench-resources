import catalog from "./assets/catalog.json";

const atlasFiles = import.meta.glob<string>("./assets/*.webp", {
  eager: true,
  query: "?url",
  import: "default",
});
export const petClips = new Map(
  catalog.clips.map((clip) => [
    clip.id,
    { ...clip, url: atlasFiles[`./assets/${clip.id}.webp`] },
  ]),
);
export const petFrameSize = catalog.size;
export const petFrameMs = 1_000 / catalog.fps;
export const petPoster = atlasFiles["./assets/poster.webp"];

type PetStep = string | readonly [id: string, plays: number, reverse?: boolean];
export type PetSequence = readonly PetStep[];
export type AmbientMode = "idle" | "work" | "waiting";

const clipIds = [...petClips.keys()];
const select = (pattern: RegExp) => clipIds.filter((id) => pattern.test(id));
const waiting =
  /^work_(?:chin_wait|stir_tea|signal_search|exhausted|book_pose|glasses_read|read_book|pen_thinking)/;
const finished =
  /^(?:work_(?:success|confetti|art_reveal)|react_(?:cheer|joy|jump_pose|happy|raise_both_hands|seated_a_cheer)|report_)/;
const issue = /^(?:work_error|react_(?:angry|surprise))/;
const idleClips = select(/^(idle_|react_)/).filter(
  (id) => id !== "idle_blink" && !finished.test(id) && !issue.test(id),
);
const leisureClips = select(/^(book|play|violin|talent|life)_/);
const sleepClips = select(/^sleep_/);
const workClips = select(/^work_/).filter(
  (id) => !waiting.test(id) && !finished.test(id) && !issue.test(id),
);
const waitingClips = select(waiting);
const finishClips = select(finished);
const issueClips = select(issue);
const hoverClips = select(/^interact_/).filter(
  (id) => !id.startsWith("interact_drag_"),
);
const boardClips = ["report_white_raise", "report_wood_pickup"];

function rotate(ids: string[], turn: number): PetStep {
  const id = ids[turn % ids.length];
  return petClips.get(id)?.loop ? [id, 2] : id;
}

export function ambientAnimation(mode: AmbientMode, turn: number): PetSequence {
  if (mode === "work")
    return [["work_typing_loop", 4], rotate(workClips, turn)];
  if (mode === "waiting")
    return [["work_chin_wait_loop", 4], rotate(waitingClips, turn)];
  const idle: PetSequence = [["idle_blink", 3], rotate(idleClips, turn)];
  if (turn % 3 === 2) {
    return [
      ...idle,
      rotate(sleepClips, Math.floor(turn / 3)),
      "sleep_blanket_enter",
      ["sleep_blanket_breathe_loop", 10],
      ["sleep_blanket_enter", 1, true],
    ];
  }
  return [
    ...idle,
    ["idle_blink", 2],
    rotate(leisureClips, turn - Math.floor(turn / 3)),
  ];
}

export function noticeAnimation(
  kind: "finished" | "issue",
  noticeId: string,
): PetSequence {
  const turn = Array.from(noticeId).reduce(
    (hash, char) => (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0,
    0,
  );
  return [rotate(kind === "finished" ? finishClips : issueClips, turn)];
}

export function progressAnimation(turn: number, fromClick: boolean) {
  const clip = boardClips[turn % boardClips.length];
  const enter: PetSequence = fromClick ? ["click_hop_demo", clip] : [clip];
  const leave: PetSequence = [[clip, 1, true]];
  return { enter, leave };
}

export function hoverAnimation(turn: number): PetSequence {
  return [rotate(hoverClips, turn)];
}

export const readingAnimation: PetSequence = [
  ["work_read_book_loop", Infinity],
];
export const dragAnimation: PetSequence = [
  ["interact_drag_suspended_loop", Infinity],
];
export const dragLanding: PetSequence = ["interact_drag_land_settle"];
