/**
 * Calls back when someone comes back to the page (from another tab or app), at
 * most once every 5 minutes. Nothing runs while the page just sits there.
 * Returns a function that stops it.
 */
export function onReturn(callback: () => void, everyMs = 5 * 60_000) {
  if (typeof window === "undefined") return () => undefined;
  let last = Date.now();
  const check = () => {
    if (document.visibilityState !== "visible" || Date.now() - last < everyMs) return;
    last = Date.now();
    callback();
  };
  window.addEventListener("focus", check);
  document.addEventListener("visibilitychange", check);
  return () => {
    window.removeEventListener("focus", check);
    document.removeEventListener("visibilitychange", check);
  };
}
