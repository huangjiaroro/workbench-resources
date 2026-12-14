// A wake has no task authority: the host revalidates the exact approved
// workspace, recipient, prompt, schedule revision and package on each occurrence.
export function activate(ctx) {
  const clock = ctx.use('host.plans.occurrences');
  const tick = () => {
    if (!ctx.signal.aborted) {
      try { clock.wake(); } catch (e) { console.error('Workspace plan wake failed:', e?.code ?? 'unavailable'); }
    }
  };
  const timer = setInterval(tick, 15000);
  timer.unref();
  ctx.onDispose(() => clearInterval(timer));
}
