"use client";

import { useLayoutEffect, useRef, type TouchEvent } from "react";

type Gesture = {
  x: number;
  y: number;
  started: number;
  locked: boolean;
  offset: number;
};

export function useSwipeTabs(
  index: number,
  size: number,
  select: (index: number) => void,
  track = false,
) {
  const ref = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const previous = useRef(index);
  const released = useRef(0);
  const animation = useRef<Animation | null>(null);
  function settle(from: number) {
    const el = ref.current;
    animation.current?.cancel();
    if (!el) return;
    el.style.translate = "";
    if (!from || window.matchMedia("(prefers-reduced-motion: reduce)").matches)
      return;
    animation.current = el.animate(
      [{ translate: from + "px 0" }, { translate: "0px 0" }],
      { duration: track ? 180 : 135, easing: "cubic-bezier(.2,.75,.25,1)" },
    );
  }
  useLayoutEffect(() => {
    const delta = index - previous.current;
    previous.current = index;
    gesture.current = null;
    const distance = track
      ? delta * (ref.current?.clientWidth ?? 0) + released.current
      : Math.sign(delta) * 36;
    released.current = 0;
    settle(size > 1 ? distance : 0);
  }, [index, size]);
  function cancel() {
    const g = gesture.current;
    gesture.current = null;
    if (g?.locked) settle(g.offset);
  }
  function onTouchStart(e: TouchEvent<HTMLDivElement>) {
    cancel();
    const target = e.target as Element;
    if (
      size < 2 ||
      e.touches.length !== 1 ||
      !e.currentTarget.contains(target) ||
      target.closest(
        "input,textarea,select,video,audio,[contenteditable=true],[role=slider],[role=dialog],[data-slot=popover-content],[data-message-reply]",
      )
    )
      return;
    const { clientX: x, clientY: y } = e.touches[0];
    gesture.current = { x, y, started: e.timeStamp, locked: false, offset: 0 };
  }
  function onTouchMove(e: TouchEvent<HTMLDivElement>) {
    const g = gesture.current;
    if (!g || !ref.current) return;
    if (e.touches.length !== 1) return cancel();
    const dx = e.touches[0].clientX - g.x,
      dy = e.touches[0].clientY - g.y;
    if (!g.locked) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 6) return;
      if (Math.abs(dx) < Math.abs(dy) * 1.3) return cancel();
      animation.current?.cancel();
      g.locked = true;
    }
    const edge = (dx > 0 && index === 0) || (dx < 0 && index === size - 1);
    g.offset = edge
      ? dx * 0.12
      : track
        ? dx
        : Math.sign(dx) * Math.min(76, Math.abs(dx) * 0.55);
    ref.current.style.translate = g.offset + "px 0";
  }
  function onTouchEnd(e: TouchEvent<HTMLDivElement>) {
    const g = gesture.current;
    if (!g || !g.locked || e.touches.length) return cancel();
    const dx = e.changedTouches[0].clientX - g.x;
    const next = index + (dx < 0 ? 1 : -1);
    const quick = Math.abs(dx) / Math.max(1, e.timeStamp - g.started) > 0.42;
    if (next < 0 || next >= size || Math.abs(dx) < (quick ? 24 : 52))
      return cancel();
    gesture.current = null;
    released.current = g.offset;
    select(next);
  }
  return { ref, onTouchStart, onTouchMove, onTouchEnd, onTouchCancel: cancel };
}
