import { useEffect, useRef, useState } from "react";
import { Stage } from "../three/engine";
import { getQuality, webglAvailable, type Quality } from "../lib/prefs";

export function useQuality(): Quality {
  const [q, setQ] = useState<Quality>(getQuality);
  useEffect(() => { const l = () => setQ(getQuality()); window.addEventListener("venushq:quality", l); return () => window.removeEventListener("venushq:quality", l); }, []);
  return q;
}

/**
 * Creates a Stage inside the returned ref's element and runs `setup` once it exists. `setup` may
 * return a cleanup function. The stage is rebuilt when the quality level or `deps` change.
 */
export function useStage(
  setup: (stage: Stage) => void | (() => void) | Promise<void | (() => void)>,
  deps: unknown[] = [],
  options: { quality?: Quality } = {},
) {
  const ref = useRef<HTMLDivElement>(null);
  const storedQuality = useQuality();
  const quality = options.quality ?? storedQuality;
  const [error, setError] = useState<string | null>(() => (webglAvailable() ? null : "WebGL is not available on this device or browser."));
  const stageRef = useRef<Stage | null>(null);
  useEffect(() => {
    if (!ref.current || error) return;
    let stage: Stage;
    try { stage = new Stage(ref.current, quality); } catch { setError("3D graphics could not start on this device."); return; }
    stageRef.current = stage;
    stage.onContextLost = () => setError("The 3D view stopped because this device ran low on graphics memory. Choose a lower graphics quality or reload the 3D view.");
    let cleanup: void | (() => void);
    let disposed = false;
    Promise.resolve(setup(stage)).then((c) => { if (disposed) c?.(); else cleanup = c; }).catch((e) => { console.error(e); if (!disposed) setError(e instanceof Error ? e.message : "The 3D scene failed to load."); });
    return () => { disposed = true; cleanup?.(); stage.dispose(); stageRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quality, error, ...deps]);
  return { ref, error, stageRef, quality };
}
