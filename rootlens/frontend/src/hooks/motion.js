import { useEffect, useRef, useState } from "react";

const query = "(prefers-reduced-motion: reduce)";

export function useReducedMotion() {
  const [reduced, setReduced] = useState(() => typeof matchMedia === "function" && matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query);
    const update = () => setReduced(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return reduced;
}

/** False on the first frame, then true: lets CSS transitions draw a mark in once on mount. */
export function useDrawn() {
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    let second;
    const first = requestAnimationFrame(() => { second = requestAnimationFrame(() => setDrawn(true)); });
    return () => { cancelAnimationFrame(first); cancelAnimationFrame(second); };
  }, []);
  return drawn;
}

/**
 * Counts from the previous value (0 on mount) to the target. Re-runs only when the target
 * itself changes, so the 4-second polling never replays it.
 */
export function useCountUp(target, duration = 600) {
  const reduced = useReducedMotion();
  const previous = useRef(0);
  const [value, setValue] = useState(target == null || reduced ? target : 0);
  useEffect(() => {
    if (target == null || reduced) {
      setValue(target);
      if (target != null) previous.current = target;
      return undefined;
    }
    const from = previous.current;
    const started = performance.now();
    let frame;
    const step = (now) => {
      const k = Math.min(1, (now - started) / duration);
      const eased = 1 - Math.pow(1 - k, 3);
      setValue(from + (target - from) * eased);
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(frame); previous.current = target; };
  }, [target, duration, reduced]);
  return value;
}
