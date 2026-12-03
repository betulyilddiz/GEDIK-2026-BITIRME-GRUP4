import { useCallback, useEffect, useState } from "react";

// Routes look like #/sonuc/<id>/ayrinti. The browser's back button works because each navigation is a hash change.
function parse() {
  const path = decodeURIComponent(location.hash.replace(/^#\/?/, "")).split("?")[0];
  return path.split("/").filter(Boolean);
}

export function navigate(path) {
  const target = "#/" + path.replace(/^\/+/, "");
  if (location.hash === target) return;
  location.hash = target;
}

export function useHashRoute() {
  const [parts, setParts] = useState(parse);
  useEffect(() => {
    const update = () => {
      setParts(parse());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  const go = useCallback((path) => navigate(path), []);
  return { parts, page: parts[0] || "", go };
}
