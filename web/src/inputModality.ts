import { useEffect, useState } from "react";

/**
 * Whether Enter should send (desktop) or insert a newline (mobile).
 *
 * The deciding factor is the primary pointer, not the viewport width: a
 * narrow desktop window still has a physical keyboard, while a phone or
 * tablet has a virtual return key that should behave like every other
 * mobile text field. `(pointer: coarse)` tracks the primary input, so
 * touch laptops (fine primary pointer) stay desktop-style.
 */
export function useEnterSends(): boolean {
  const [coarse, setCoarse] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches,
  );
  useEffect(() => {
    const mq = window.matchMedia("(pointer: coarse)");
    const on = () => setCoarse(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return !coarse;
}