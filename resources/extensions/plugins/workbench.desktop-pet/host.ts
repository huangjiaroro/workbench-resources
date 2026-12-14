import type { WorkbenchActivity } from "@workbench/protocol/home";
import type { DesktopPetSnapshot, PetNotice } from "./src/types.ts";

const inProgress = [
  "queued",
  "running",
  "waiting_children",
  "retry_wait",
  "cancelling",
];
const issues = ["failed", "blocked", "recovery_required"];
export function desktopPetSnapshot(
  activity: WorkbenchActivity,
): DesktopPetSnapshot {
  const { activeRootIds, changes, ...snapshot } = activity;
  const notices: PetNotice[] = [];
  for (const { root, tasks, activeRunCount, completedEventId } of changes) {
    for (const task of tasks.filter(
      (task) => task.changed && issues.includes(task.status),
    ))
      notices.push({
        id: `${task.id}:${task.status}:${task.updatedAt}`,
        roundId: root.id,
        kind: "issue",
        title: task.title,
        status: task.status,
        ...(task.errorText ? { reason: task.errorText } : {}),
      });
    if (
      completedEventId &&
      root.status === "completed" &&
      !activeRunCount &&
      !tasks.some((task) => inProgress.includes(task.status))
    )
      notices.push({
        id: completedEventId,
        roundId: root.id,
        kind: "finished",
        title: root.title,
        status: root.status,
      });
  }
  return { ...snapshot, working: activeRootIds.length > 0, notices };
}

export function activate(ctx: {desktop:{activity(query:unknown):WorkbenchActivity};provide(service:string,methods:Record<string,(input:unknown)=>unknown>):void}) {
  ctx.provide('workbench.desktop-pet.window',{
    snapshot: (input) => desktopPetSnapshot(ctx.desktop.activity(input ?? {})),
  });
}
