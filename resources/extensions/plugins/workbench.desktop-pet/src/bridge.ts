type DesktopEvent = {
  type: "context" | "message";
  value: Record<string, unknown>;
};
let sequence = 0,
  context: Record<string, unknown> = {};
const pending = new Map<
  number,
  { resolve: (value: unknown) => void; reject: (error: Error) => void }
>();
const listeners = new Set<(message: Record<string, unknown>) => void>();
export function invoke<T = unknown>(
  method: string,
  input: unknown = {},
): Promise<T> {
  const id = ++sequence;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: (value) => resolve(value as T), reject });
    parent.postMessage(
      { type: "workbench.desktop.request", id, method, input },
      "*",
    );
  });
}
export const desktopContext = () => context;
export function onMessage(
  listener: (message: Record<string, unknown>) => void,
) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
window.addEventListener("message", (event) => {
  if (event.source !== parent) return;
  const value = event.data;
  if (value?.type === "workbench.desktop.result") {
    const call = pending.get(value.id);
    if (!call) return;
    pending.delete(value.id);
    if (value.error) call.reject(Error(value.error));
    else call.resolve(value.result);
  } else if (value?.type === "workbench.desktop.event") {
    const update = value.event as DesktopEvent;
    if (update.type === "context") {
      const previous = context.conversationId;
      context = update.value;
      if (previous !== context.conversationId)
        for (const listener of listeners) listener({ type: "context.changed" });
    }
    else for (const listener of listeners) listener(update.value);
  }
});
parent.postMessage({ type: "workbench.desktop.ready" }, "*");
