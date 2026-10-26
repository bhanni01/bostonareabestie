"use client";

// On touch devices, focusing the email input dims the page and slides the form
// above the on-screen keyboard using the visualViewport API.

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
  type FocusEvent,
  type RefObject,
} from "react";

const TOUCH_QUERY = "(hover: none) and (pointer: coarse)";
const GAP_PX = 12;
// iOS animates the keyboard in; re-measure after it settles.
const SETTLE_DELAYS_MS = [50, 300, 600];

type Options = {
  wrapperRef: RefObject<HTMLElement | null>;
  inputRef: RefObject<HTMLInputElement | null>;
};

export function useKeyboardLift({ wrapperRef, inputRef }: Options) {
  const [lifted, setLifted] = useState(false);

  const onFocus = useCallback(() => {
    if (typeof window.matchMedia !== "function") return;
    if (window.matchMedia(TOUCH_QUERY).matches) setLifted(true);
  }, []);

  const onBlur = useCallback(
    (e: FocusEvent<HTMLElement>) => {
      // Focus moving to the submit button (Android focuses buttons on tap) is not a dismissal.
      const next = e.relatedTarget;
      if (next instanceof Node && wrapperRef.current?.contains(next)) return;
      setLifted(false);
    },
    [wrapperRef],
  );

  const dismiss = useCallback(() => {
    inputRef.current?.blur();
    setLifted(false);
  }, [inputRef]);

  // Next keeps visited routes mounted in a hidden <Activity>. Layout-effect cleanup runs
  // when the route is hidden, so a page we come back to never shows a stale overlay.
  useLayoutEffect(() => () => setLifted(false), []);

  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!lifted || !wrapper) return;

    const vv = window.visualViewport;
    let offset = 0;
    let frame = 0;

    const apply = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!vv) return;
        const rect = wrapper.getBoundingClientRect();
        // Position without our own transform applied.
        const baseTop = rect.top - offset;
        const baseBottom = rect.bottom - offset;
        const visibleTop = vv.offsetTop + GAP_PX;
        const visibleBottom = vv.offsetTop + vv.height - GAP_PX;

        let next = 0;
        if (baseBottom > visibleBottom) next = visibleBottom - baseBottom;
        // Never push the top of the form off the visible area.
        if (baseTop + next < visibleTop) next = visibleTop - baseTop;

        offset = Math.min(0, next);
        wrapper.style.transform = offset ? `translateY(${offset}px)` : "";
      });
    };

    const timeouts = SETTLE_DELAYS_MS.map((ms) => window.setTimeout(apply, ms));
    vv?.addEventListener("resize", apply);
    vv?.addEventListener("scroll", apply);
    apply();

    return () => {
      timeouts.forEach((t) => window.clearTimeout(t));
      cancelAnimationFrame(frame);
      vv?.removeEventListener("resize", apply);
      vv?.removeEventListener("scroll", apply);
      wrapper.style.transform = "";
    };
  }, [lifted, wrapperRef]);

  return { lifted, onFocus, onBlur, dismiss };
}
