import type { DesktopPetSnapshot, PetNotice } from "./types";

export const activityTopic = "workbench.activity.changed";
type Query = { roundId: string | null; conversationId: string | null };
type Options = {
  listen(callback: (message: Record<string, unknown>) => void): () => void;
  subscribe(): Promise<unknown>;
  query(): Query;
  read(query: Query & { after: number | null }): Promise<DesktopPetSnapshot>;
  render(snapshot: DesktopPetSnapshot, requested: string, fresh: PetNotice[]): void;
  clear(issue: string): void;
};

/** Only subscribes to a host-owned view lease. The shell owns transport and recovery;
 * snapshots determine pet behavior. Nothing in a notification is treated as a task result. */
export function followPetActivity(options: Options) {
  let live = true, epoch = 0, ready = false, reading = false, dirty = false;
  let after: number | null = null;
  const seen = new Set<string>();
  const forget = (issue: string, discard = true) => {
    epoch++;
    ready = reading = dirty = false;
    if (discard) { after = null; seen.clear(); }
    options.clear(issue);
  };
  const refresh = () => {
    if (!live || !ready) return;
    dirty = true;
    if (reading) return;
    reading = true;
    const turn = epoch;
    void (async () => {
      try {
        while (live && ready && epoch === turn && dirty) {
          dirty = false;
          const query = options.query();
          const next = await options.read({ ...query, after });
          if (!live || turn !== epoch) return;
          const selection = options.query();
          if (query.roundId !== selection.roundId || query.conversationId !== selection.conversationId) {
            dirty = true;
            continue;
          }
          after = next.cursor;
          const fresh = next.notices.filter(notice => {
            if (seen.has(notice.id)) return false;
            seen.add(notice.id);
            return true;
          });
          while (seen.size > 1024) seen.delete(seen.values().next().value!);
          options.render(next, query.roundId || "", fresh);
          if (next.more) dirty = true;
        }
      } catch {
        if (live && epoch === turn) options.clear("暂时无法读取任务活动");
      } finally {
        if (turn === epoch) {
          reading = false;
          if (dirty && ready && live) refresh();
        }
      }
    })();
  };
  const start = () => { ready = true; refresh(); };
  // Register before the host acknowledges the lease or sends a snapshot/reset.
  const off = options.listen(message => {
    if (!live) return;
    if (message.type === "context.changed") { refresh(); return; }
    if (message.type !== "extension.event" || message.topic !== activityTopic) return;
    const frame = message.frame as { type?: string; resume?: boolean } | undefined;
    switch (frame?.type) {
      case "changed": refresh(); break;
      case "unavailable":
        forget("任务活动不可用，请检查扩展是否启用或连接", frame.resume !== true);
        break;
      case "snapshot":
      case "reset":
        forget("", frame.resume !== true);
        start();
        break;
    }
  });
  const opening = epoch;
  void options.subscribe().then(() => {
    if (live && epoch === opening && !ready) start();
  }, () => {
    if (live && epoch === opening) forget("任务活动不可用，请检查扩展是否启用或连接");
  });
  return { refresh, stop: () => { live = ready = false; epoch++; off(); } };
}
