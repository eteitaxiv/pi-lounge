/**
 * Bottom occlusion caused by a virtual keyboard.
 *
 * Chrome Android honours `interactive-widget=resizes-content`, so its layout
 * viewport shrinks and this returns zero. iOS currently resizes only the
 * visual viewport; there the difference becomes padding below the app, which
 * keeps the composer and its actions above the keyboard. Small differences
 * from browser chrome are deliberately ignored.
 */
export function keyboardInset(
  innerHeight: number,
  visualHeight: number,
  offsetTop: number,
  editing: boolean,
): number {
  if (!editing) return 0;
  const inset = Math.max(0, Math.round(innerHeight - visualHeight - offsetTop));
  return inset >= 80 ? inset : 0;
}

function isEditing(el: Element | null): boolean {
  return (
    el instanceof HTMLElement &&
    (el.matches("input, textarea, select") || el.isContentEditable)
  );
}

/** Keep `--keyboard-inset` current while a phone keyboard opens, moves or closes. */
export function initMobileViewport(): () => void {
  const root = document.documentElement;
  const visual = window.visualViewport;
  const update = () => {
    const inset = visual
      ? keyboardInset(window.innerHeight, visual.height, visual.offsetTop, isEditing(document.activeElement))
      : 0;
    root.style.setProperty("--keyboard-inset", `${inset}px`);
  };

  update();
  visual?.addEventListener("resize", update);
  visual?.addEventListener("scroll", update);
  window.addEventListener("resize", update);
  document.addEventListener("focusin", update);
  document.addEventListener("focusout", update);
  return () => {
    visual?.removeEventListener("resize", update);
    visual?.removeEventListener("scroll", update);
    window.removeEventListener("resize", update);
    document.removeEventListener("focusin", update);
    document.removeEventListener("focusout", update);
    root.style.removeProperty("--keyboard-inset");
  };
}
