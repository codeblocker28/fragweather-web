/**
 * Service worker auto-update wiring.
 *
 * With `skipWaiting` + `clientsClaim` a new deployment activates its
 * worker immediately, but an already-open tab keeps running the old
 * bundle until it reloads. Listening for `controllerchange` and
 * reloading once (guarded) makes open tabs pick up fresh Cloudflare
 * Pages deployments automatically. `registration.update()` is also
 * nudged on tab focus / visibility return so the check happens even
 * if the tab sat idle through a deploy.
 */

/** Reload at most once per page lifetime (guards controllerchange storms). */
export function createControllerReloadGuard(reload: () => void): () => void {
  let refreshing = false;
  return () => {
    if (refreshing) return;
    refreshing = true;
    reload();
  };
}

export function wireSwAutoUpdate(opts?: { onReload?: () => void }): boolean {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return false;
  const reload = opts?.onReload ?? (() => window.location.reload());
  navigator.serviceWorker.addEventListener('controllerchange', createControllerReloadGuard(reload));

  const tryUpdate = () => {
    void navigator.serviceWorker
      .getRegistration()
      .then((r) => r?.update())
      .catch(() => undefined);
  };
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') tryUpdate();
    });
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('focus', tryUpdate);
  }
  return true;
}
