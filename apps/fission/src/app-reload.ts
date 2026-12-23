// Reload into the version the site serves now (kernel-lost.ts, chunk-lost.ts). A plain reload is not enough for a
// browser that keeps the app for offline use: its service worker answers with the kept version until a newer one takes
// over, so "Reload to get the new version" used to give the old one again, and only its next notice the new one.

type Workers = Pick<ServiceWorkerContainer, "controller" | "getRegistration" | "addEventListener">;
/** How long the newer version gets to be kept and to take over; then the page reloads as it is. */
export const TAKE_OVER_MS = 20_000;

const settled = (worker: ServiceWorker) =>
  new Promise<void>((done) => {
    const look = () => (worker.state === "installing" ? undefined : done());
    worker.addEventListener("statechange", look);
    look();
  });

/** Reloads, letting a newer kept version take over first. */
export async function reloadToLatest(
  reload: () => void = () => location.reload(),
  workers: Workers | undefined = typeof navigator === "undefined" ? undefined : navigator.serviceWorker,
  wait = TAKE_OVER_MS,
): Promise<void> {
  if (!workers?.controller) return reload();
  const takeOver = async () => {
    const reg = await workers.getRegistration();
    if (!reg) return;
    if (!reg.waiting) await reg.update();
    if (reg.installing) await settled(reg.installing);
    const next = reg.waiting;
    if (!next) return;
    const changed = new Promise<void>((done) => workers.addEventListener("controllerchange", () => done(), { once: true }));
    next.postMessage({ type: "skip-waiting" });
    await changed;
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([takeOver().catch(() => {}), new Promise<void>((done) => (timer = setTimeout(done, wait)))]);
  clearTimeout(timer);
  reload();
}
