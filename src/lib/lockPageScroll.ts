/**
 * Hold the page still behind an open dialog. Returns the undo.
 *
 * `overflow: hidden` on <body> alone does not do it: our <html> has its own
 * overflow rule, so the body's never reaches the viewport, and iPhones ignore
 * it for touch anyway. So this locks <html> as well and cancels any drag that
 * would not scroll something inside the dialog.
 */
export function lockPageScroll(panel: HTMLElement | null): () => void {
  const { documentElement: html, body } = document;
  const prev = { html: html.style.overflow, body: body.style.overflow };
  html.style.overflow = "hidden";
  body.style.overflow = "hidden";

  let x = 0;
  let y = 0;
  const onStart = (e: TouchEvent) => {
    x = e.touches[0].clientX;
    y = e.touches[0].clientY;
  };
  const onMove = (e: TouchEvent) => {
    if (e.touches.length > 1 || !e.cancelable) return; // pinch zoom, or already scrolling
    const target = e.target as HTMLElement;
    if (target instanceof HTMLInputElement && target.type === "range") return;
    const dx = x - e.touches[0].clientX;
    const dy = y - e.touches[0].clientY;
    const vertical = Math.abs(dy) >= Math.abs(dx);
    for (let el: HTMLElement | null = target; el && panel?.contains(el); el = el.parentElement) {
      const style = getComputedStyle(el);
      const scrolls = /auto|scroll/.test(vertical ? style.overflowY : style.overflowX);
      if (!scrolls && el.tagName !== "TEXTAREA") continue;
      const at = vertical ? el.scrollTop : el.scrollLeft;
      const max = vertical ? el.scrollHeight - el.clientHeight : el.scrollWidth - el.clientWidth;
      const d = vertical ? dy : dx;
      if (d > 0 ? at < max - 1 : at > 0) return; // room to scroll, let it
    }
    e.preventDefault();
  };
  // Every dialog is topmost while open, but one can open from another: only
  // drags inside this panel or on its own backdrop are this lock's business.
  const root = panel?.parentElement;
  root?.addEventListener("touchstart", onStart, { passive: true });
  root?.addEventListener("touchmove", onMove, { passive: false });
  return () => {
    html.style.overflow = prev.html;
    body.style.overflow = prev.body;
    root?.removeEventListener("touchstart", onStart);
    root?.removeEventListener("touchmove", onMove);
  };
}
